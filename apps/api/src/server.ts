import {
  checkDatabase,
  createDb,
  findSimilarDocuments,
  getCachedLanguages,
  getCorpusEarlyStopRate,
  getEstimationStats,
  saveLanguages,
  getCorpusStats,
  countEmbeddedByQuarter,
  claimNextQueuedAnalysis,
  createProject,
  requeueRunningAnalyses,
  connectRepo,
  deleteUser,
  getAnalysisForUser,
  getProjectForUser,
  listProjects,
  requestAnalysis,
  upsertUser,
  loadClusters,
  loadNeighbourStats,
} from '@ideascope/db';
import { createEmbeddingProvider, withQueryCache } from '@ideascope/embeddings';
import { createOctokit, fetchRepoLanguages, loadKlocSamples } from '@ideascope/ingest';
import { JOB_NAMES, QUEUE_NAMES } from '@ideascope/shared';
import { Queue } from 'bullmq';
import { createAnalysisRunner, startInProcessQueue } from '@ideascope/jobs';
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { loadEnv } from './env';
import type { ProjectsDeps } from './projects';
import { interviewForIdea } from './interview';
import { riskForIdea, type RiskDeps } from './risk';
import { findSimilar, type SimilarDeps } from './similar';
import { trendForIdea } from './trend';
import { CALIBRATION_TTL_MS, createReferenceCache, scoreIdea } from './uniqueness';

const env = loadEnv(process.env);
const { sql, db } = createDb(env.DATABASE_URL);
const provider = withQueryCache(
  createEmbeddingProvider(env.EMBEDDING_MODEL, {
    ollamaUrl: env.OLLAMA_URL,
    ...(env.TRANSFORMERS_CACHE_DIR ? { transformersCacheDir: env.TRANSFORMERS_CACHE_DIR } : {}),
  }),
);

const searchDeps: SimilarDeps = {
  provider,
  search: (q) =>
    findSimilarDocuments(db, { ...q, model: provider.model, dimensions: provider.dimensions }),
};
const getReference = createReferenceCache({
  loadStats: () => loadNeighbourStats(db, provider.model),
  loadClusters: () => loadClusters(db, provider.model),
  now: () => Date.now(),
});

let corpusPerQuarter: { at: number; counts: Promise<Map<string, number>> } | null = null;
function getCorpusPerQuarter() {
  if (!corpusPerQuarter || Date.now() - corpusPerQuarter.at > CALIBRATION_TTL_MS) {
    const counts = countEmbeddedByQuarter(db, provider.model);
    counts.catch(() => (corpusPerQuarter = null));
    corpusPerQuarter = { at: Date.now(), counts };
  }
  return corpusPerQuarter.counts;
}

let earlyStop: { at: number; rate: ReturnType<typeof getCorpusEarlyStopRate> } | null = null;
function getEarlyStop() {
  if (!earlyStop || Date.now() - earlyStop.at > CALIBRATION_TTL_MS) {
    const rate = getCorpusEarlyStopRate(db, new Date());
    rate.catch(() => (earlyStop = null));
    earlyStop = { at: Date.now(), rate };
  }
  return earlyStop.rate;
}

const octokit = env.GITHUB_TOKEN
  ? createOctokit(env.GITHUB_TOKEN, (msg) => console.warn(msg))
  : null;
const kloc = octokit
  ? async (fullNames: string[]) =>
      (
        await loadKlocSamples(fullNames, {
          cached: (names, freshAfter) => getCachedLanguages(db, names, freshAfter),
          fetch: (name) => fetchRepoLanguages(octokit, name),
          save: (name, bytes) => saveLanguages(db, name, bytes),
          now: () => Date.now(),
        })
      ).kloc
  : null;

const riskDeps: RiskDeps = {
  ...searchDeps,
  getReference,
  stats: (ids) => getEstimationStats(db, ids),
  corpusEarlyStop: getEarlyStop,
  kloc,
  now: () => new Date(),
};

interface AnalysisQueue {
  enqueue: (analysisId: number) => Promise<void>;
  check: (() => Promise<void>) | null;
  close: () => Promise<void>;
}

function redisQueue(url: string): AnalysisQueue {
  const redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', (err: Error) => console.warn(`[api] redis connection error: ${err.message}`));
  const queueConnection = new Redis(url, { maxRetriesPerRequest: null });
  const projectsQueue = new Queue(QUEUE_NAMES.projects, {
    connection: queueConnection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    },
  });
  return {
    enqueue: async (analysisId) => {
      await projectsQueue.add(
        JOB_NAMES.analyzeProject,
        { analysisId },
        { jobId: `analysis|${analysisId}` },
      );
    },
    check: async () => {
      await redis.ping();
    },
    close: async () => {
      await projectsQueue.close();
      await Promise.allSettled([redis.quit(), queueConnection.quit()]);
    },
  };
}

function inProcessQueue(): AnalysisQueue {
  const log = (message: string) => console.log(`[api] ${message}`);
  const queue = startInProcessQueue({
    claimNext: () => claimNextQueuedAnalysis(db),
    run: createAnalysisRunner({ db, provider, githubToken: env.GITHUB_TOKEN ?? null, log }),
    requeueInterrupted: () => requeueRunningAnalyses(db),
    log,
  });
  return {
    enqueue: () => {
      queue.kick();
      return Promise.resolve();
    },
    check: null,
    close: () => queue.stop(),
  };
}

const analysisQueue = env.REDIS_URL ? redisQueue(env.REDIS_URL) : inProcessQueue();

const projects: ProjectsDeps = {
  upsertUser: (input) => upsertUser(db, input),
  listProjects: (userId) => listProjects(db, userId),
  getProject: (userId, projectId) => getProjectForUser(db, userId, projectId),
  createProject: (input) => createProject(db, input),
  connectRepo: (input) => connectRepo(db, input),
  deleteUser: (userId) => deleteUser(db, userId),
  requestAnalysis: async (projectId) => {
    const analysis = await requestAnalysis(db, projectId);
    await analysisQueue.enqueue(analysis.id);
    return analysis;
  },
  getAnalysis: (userId, analysisId) => getAnalysisForUser(db, userId, analysisId),
};

const app = buildApp({
  projects,
  internalSecret: env.INTERNAL_API_SECRET ?? null,
  corsOrigin: env.CORS_ORIGIN,
  logger: true,
  corpusStats: () => getCorpusStats(db),
  similar: (request) => findSimilar(request, searchDeps),
  uniqueness: (request) => scoreIdea(request, searchDeps, getReference),
  trend: (request) =>
    trendForIdea(request, {
      ...searchDeps,
      getReference,
      getCorpusPerQuarter,
      now: () => new Date(),
    }),
  risk: (request) => riskForIdea(request, riskDeps),
  interview: (request) =>
    interviewForIdea(request, {
      uniqueness: (r) => scoreIdea(r, searchDeps, getReference),
      risk: (r) => riskForIdea(r, riskDeps),
    }),
  checks: {
    database: () => checkDatabase(sql),
    redis: analysisQueue.check,
  },
});

async function shutdown(signal: string) {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await analysisQueue.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: env.API_HOST, port: env.API_PORT });
