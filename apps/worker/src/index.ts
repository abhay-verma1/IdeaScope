import {
  createDb,
  findSimilarDocuments,
  listDocumentsForNeighbourStats,
  loadClusteringInput,
  replaceClusters,
  deleteDocuments,
  listDocumentsToEmbed,
  listRedditPostsToRefresh,
  markRedditPostsChecked,
  recomputeDuplicates,
  touchEmbeddings,
  upsertGithubRepo,
  upsertEmbeddings,
  upsertNeighbourStats,
  upsertRedditPost,
} from '@ideascope/db';
import {
  buildRedditUserAgent,
  createGithubClient,
  createRedditClient,
  DEFAULT_MIN_STARS,
  DEFAULT_SEED_TERMS,
  planRecentSlices,
  RECENT_CRAWL_DAYS,
} from '@ideascope/ingest';
import { createEmbeddingProvider } from '@ideascope/embeddings';
import {
  analyzeProjectJobSchema,
  JOB_NAMES,
  modelJobSchema,
  QUEUE_NAMES,
  type EmbeddingModelName,
} from '@ideascope/shared';
import { UnrecoverableError, Worker } from 'bullmq';
import { kmeans } from 'ml-kmeans';
import { Redis } from 'ioredis';
import { loadEnv, redditCredentials } from './env';
import { handleGithubSlice, type SliceServices } from './github-slice';
import { handlePing } from './jobs';
import {
  createEmbedQueue,
  createIngestQueue,
  enqueueFollowUp,
  enqueueSlices,
  scheduleEmbedding,
  scheduleRecentCrawl,
  scheduleRedditRefresh,
} from './queue';
import { runClustering } from './cluster-job';
import { runEmbedBatch } from './embed-job';
import { runNeighbourStats } from './neighbour-stats-job';
import { createAnalysisRunner, isPermanentAnalysisError } from '@ideascope/jobs';
import {
  handleRedditRefresh,
  handleRedditSearch,
  type RedditRefreshServices,
  type RedditSearchServices,
} from './reddit-jobs';

const env = loadEnv(process.env);
const log = (message: string) => console.log(`[worker] ${message}`);

const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
connection.on('error', (err: Error) => console.error(`[worker] redis error: ${err.message}`));

const { db, sql } = createDb(env.DATABASE_URL);
const queue = createIngestQueue(connection);

if (!env.GITHUB_TOKEN) log('GITHUB_TOKEN not set: GitHub ingestion jobs will fail until it is');

const sliceServices: SliceServices = {
  github: env.GITHUB_TOKEN ? createGithubClient(env.GITHUB_TOKEN, log) : null,
  upsertRepo: (repo) => upsertGithubRepo(db, repo),
  recomputeDuplicates: () => recomputeDuplicates(db),
  enqueueSlices: (slices) => enqueueSlices(queue, slices),
};

const reddit = redditCredentials(env);
if (!reddit) log('Reddit credentials not set: running GitHub-only');
const redditClient = reddit
  ? createRedditClient({
      clientId: reddit.clientId,
      clientSecret: reddit.clientSecret,
      userAgent: buildRedditUserAgent(reddit.username),
    })
  : null;

const redditSearchServices: RedditSearchServices = {
  reddit: redditClient,
  upsertPost: (post) => upsertRedditPost(db, post),
  recomputeDuplicates: () => recomputeDuplicates(db),
};

const redditRefreshServices: RedditRefreshServices = {
  reddit: redditClient,
  listToRefresh: (options) => listRedditPostsToRefresh(db, options),
  markChecked: (ids) => markRedditPostsChecked(db, ids),
  deleteDocuments: (ids) => deleteDocuments(db, 'reddit', ids),
  now: () => new Date(),
};

if (redditClient) await scheduleRedditRefresh(queue);
if (env.GITHUB_TOKEN) await scheduleRecentCrawl(queue);

const worker = new Worker(
  QUEUE_NAMES.ingest,
  async (job, token) => {
    switch (job.name) {
      case JOB_NAMES.ping:
        return handlePing(job.data);
      case JOB_NAMES.githubSearchSlice:
        return handleGithubSlice(job, token, sliceServices, log);
      case JOB_NAMES.redditSearch:
        return handleRedditSearch(job, token, redditSearchServices, log);
      case JOB_NAMES.redditRefresh:
        return handleRedditRefresh(redditRefreshServices, log);
      case JOB_NAMES.crawlRecent: {
        const slices = planRecentSlices({
          terms: DEFAULT_SEED_TERMS,
          kinds: ['topic', 'keyword'],
          minStars: DEFAULT_MIN_STARS,
          today: new Date().toISOString().slice(0, 10),
          days: RECENT_CRAWL_DAYS,
        });
        await enqueueSlices(queue, slices);
        log(`recent crawl: queued ${slices.length} slices`);
        return { queued: slices.length };
      }
      default:
        throw new UnrecoverableError(`Unknown job type: ${job.name}`);
    }
  },
  {
    connection,
    concurrency: 2,
    lockDuration: 5 * 60_000,
  },
);

worker.on('ready', () => log(`listening on queue "${QUEUE_NAMES.ingest}"`));
worker.on('stalled', (jobId) =>
  console.warn(`[worker] job ${jobId} stalled (lock lapsed); it will be re-run`),
);
worker.on('failed', (job, err) =>
  console.error(`[worker] failed ${job?.name ?? '?'} (${job?.id ?? '?'}): ${err.message}`),
);

const embedQueue = createEmbedQueue(connection);
const embeddingConfig = {
  ollamaUrl: env.OLLAMA_URL,
  ...(env.TRANSFORMERS_CACHE_DIR ? { transformersCacheDir: env.TRANSFORMERS_CACHE_DIR } : {}),
};
const providers = new Map(
  env.EMBEDDING_MODELS.map((model) => [model, createEmbeddingProvider(model, embeddingConfig)]),
);
await scheduleEmbedding(embedQueue, env.EMBEDDING_MODELS);
log(`embedding with: ${env.EMBEDDING_MODELS.join(', ')}`);

const embedWorker = new Worker(
  QUEUE_NAMES.embed,
  async (job) => {
    const { model } = modelJobSchema.parse(job.data);
    const provider = providers.get(model as EmbeddingModelName);
    if (!provider) throw new UnrecoverableError(`model ${model} is not in EMBEDDING_MODELS`);

    if (job.name === JOB_NAMES.neighbourStats) {
      const stats = await runNeighbourStats({
        model,
        maxInputChars: provider.maxInputChars,
        embed: (texts) => provider.embedDocuments(texts),
        listDocuments: (options) => listDocumentsForNeighbourStats(db, { ...options, model }),
        nearest: (vector, limit) =>
          findSimilarDocuments(db, { model, dimensions: provider.dimensions, vector, limit }),
        upsert: (rows) => upsertNeighbourStats(db, rows),
        now: () => Date.now(),
        log,
      });
      if (stats.computed > 0) log(`${model}: neighbour stats for ${stats.computed} documents`);
      if (stats.remaining) await enqueueFollowUp(embedQueue, JOB_NAMES.neighbourStats, model);
      return stats;
    }

    if (job.name === JOB_NAMES.cluster) {
      const result = await runClustering({
        model,
        load: () => loadClusteringInput(db, model),
        kmeans: (data, k, seed) => {
          const fit = kmeans(data, k, { seed, initialization: 'kmeans++', maxIterations: 50 });
          return { clusters: fit.clusters, centroids: fit.centroids };
        },
        save: (rows, assignments) => replaceClusters(db, model, rows, assignments),
        log,
      });
      log(
        result.kind === 'clustered'
          ? `${model}: ${result.k} clusters over ${result.documents} documents (silhouette ${result.silhouette.toFixed(3)})`
          : `${model}: clustering skipped, ${result.reason}`,
      );
      return result;
    }

    const outcome = await runEmbedBatch({
      provider,
      listToEmbed: (limit) => listDocumentsToEmbed(db, { model, limit }),
      upsert: (rows) => upsertEmbeddings(db, rows),
      touch: (ids) => touchEmbeddings(db, model, ids),
      now: () => Date.now(),
      log,
    });
    if (outcome.embedded > 0) log(`${model}: embedded ${outcome.embedded} documents`);
    if (outcome.remaining) await enqueueFollowUp(embedQueue, JOB_NAMES.embedBatch, model);
    return outcome;
  },
  { connection, concurrency: 1, lockDuration: 5 * 60_000 },
);
embedWorker.on('failed', (job, err) =>
  console.error(
    `[worker] embed failed (${job?.data ? JSON.stringify(job.data) : '?'}): ${err.message}`,
  ),
);

const analysisProvider =
  providers.get(env.EMBEDDING_MODEL) ??
  createEmbeddingProvider(env.EMBEDDING_MODEL, embeddingConfig);
const runAnalysis = createAnalysisRunner({
  db,
  provider: analysisProvider,
  githubToken: env.GITHUB_TOKEN ?? null,
  log,
});

const ANALYSIS_ATTEMPTS = 2;

const projectWorker = new Worker(
  QUEUE_NAMES.projects,
  async (job) => {
    const { analysisId } = analyzeProjectJobSchema.parse(job.data);
    try {
      const outcome = await runAnalysis(analysisId, {
        finalAttempt: job.attemptsMade + 1 >= ANALYSIS_ATTEMPTS,
      });
      return outcome === 'skipped' ? { skipped: true } : { done: true };
    } catch (error: unknown) {
      if (isPermanentAnalysisError(error)) {
        throw new UnrecoverableError(error instanceof Error ? error.message : String(error));
      }
      throw error;
    }
  },
  { connection, concurrency: 2, lockDuration: 5 * 60_000 },
);
projectWorker.on('failed', (job, err) =>
  console.error(`[worker] project analysis failed (${job?.id ?? '?'}): ${err.message}`),
);

async function shutdown(signal: string) {
  log(`${signal} received, finishing active jobs`);
  await Promise.all([worker.close(), embedWorker.close(), projectWorker.close()]);
  await Promise.all([queue.close(), embedQueue.close()]);
  await Promise.allSettled([connection.quit(), sql.end({ timeout: 5 })]);
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
