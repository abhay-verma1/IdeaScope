import { redditJobId, sliceJobId } from '@ideascope/ingest';
import {
  JOB_NAMES,
  QUEUE_NAMES,
  type GithubSearchSlice,
  type RedditSearchJob,
} from '@ideascope/shared';
import { Queue, type DefaultJobOptions } from 'bullmq';
import type { Redis } from 'ioredis';

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const INGEST_JOB_DEFAULTS: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: { age: THIRTY_DAYS_SECONDS },
  removeOnFail: { age: THIRTY_DAYS_SECONDS },
};

export function createIngestQueue(connection: Redis): Queue {
  return new Queue(QUEUE_NAMES.ingest, { connection, defaultJobOptions: INGEST_JOB_DEFAULTS });
}

export async function enqueueSlices(queue: Queue, slices: GithubSearchSlice[]): Promise<void> {
  if (slices.length === 0) return;
  await queue.addBulk(
    slices.map((slice) => ({
      name: JOB_NAMES.githubSearchSlice,
      data: slice,
      opts: { jobId: sliceJobId(slice) },
    })),
  );
}

export async function enqueueRedditSearches(queue: Queue, jobs: RedditSearchJob[]): Promise<void> {
  if (jobs.length === 0) return;
  await queue.addBulk(
    jobs.map((job) => ({
      name: JOB_NAMES.redditSearch,
      data: job,
      opts: { jobId: redditJobId(job) },
    })),
  );
}

export async function scheduleRedditRefresh(queue: Queue): Promise<void> {
  await queue.upsertJobScheduler(
    'reddit-refresh-daily',
    { every: ONE_DAY_MS },
    { name: JOB_NAMES.redditRefresh, data: {} },
  );
}

export async function scheduleRecentCrawl(queue: Queue): Promise<void> {
  await queue.upsertJobScheduler(
    'github-recent-crawl-daily',
    { every: ONE_DAY_MS },
    { name: JOB_NAMES.crawlRecent, data: {} },
  );
}

export const EMBED_SCHEDULE_MS = 60_000;

export function createEmbedQueue(connection: Redis): Queue {
  return new Queue(QUEUE_NAMES.embed, {
    connection,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: { age: THIRTY_DAYS_SECONDS },
    },
  });
}

export const NEIGHBOUR_STATS_SCHEDULE_MS = 5 * 60_000;

export const CLUSTER_SCHEDULE_MS = 6 * 60 * 60_000;

export async function scheduleEmbedding(queue: Queue, models: readonly string[]): Promise<void> {
  for (const model of models) {
    await queue.upsertJobScheduler(
      `embed|${model}`,
      { every: EMBED_SCHEDULE_MS },
      { name: JOB_NAMES.embedBatch, data: { model } },
    );
    await queue.upsertJobScheduler(
      `stats|${model}`,
      { every: NEIGHBOUR_STATS_SCHEDULE_MS },
      { name: JOB_NAMES.neighbourStats, data: { model } },
    );
    await queue.upsertJobScheduler(
      `cluster|${model}`,
      { every: CLUSTER_SCHEDULE_MS },
      { name: JOB_NAMES.cluster, data: { model } },
    );
    await enqueueFollowUp(queue, JOB_NAMES.cluster, model);
  }
}

export async function enqueueFollowUp(queue: Queue, jobName: string, model: string): Promise<void> {
  await queue.add(jobName, { model }, { jobId: `next|${jobName}|${model}` });
}
