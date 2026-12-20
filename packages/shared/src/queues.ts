import { z } from 'zod';

/** Queue names shared by the producer (api / seed CLI) and consumer (worker). */
export const QUEUE_NAMES = {
  ingest: 'ingest',
  /** Separate queue with concurrency 1: embedding is CPU-heavy and must not starve ingestion. */
  embed: 'embed',
  /** Own queue so a user's analysis never waits behind hundreds of crawl jobs. */
  projects: 'projects',
} as const;
export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const JOB_NAMES = {
  ping: 'ping',
  githubSearchSlice: 'github-search-slice',
  redditSearch: 'reddit-search',
  redditRefresh: 'reddit-refresh',
  embedBatch: 'embed-batch',
  neighbourStats: 'neighbour-stats',
  cluster: 'cluster',
  analyzeProject: 'analyze-project',
  /** Daily: queue search slices for repos created in the last RECENT_CRAWL_DAYS days. */
  crawlRecent: 'crawl-recent',
} as const;

/**
 * One Reddit search: a term within one subreddit, newest first. Reddit search has no date
 * filter and stops after roughly 1,000 results, so unlike GitHub there is nothing to split;
 * the job just pages until Reddit runs out or the page cap is hit.
 */
export const redditSearchJobSchema = z.object({
  subreddit: z.string().regex(/^[A-Za-z0-9_]{2,21}$/),
  term: z.string().min(1).max(100),
  /** Listing cursor ("t3_abc"), saved so a retried or paused job resumes on the next page. */
  after: z.string().nullable().default(null),
  pagesFetched: z.number().int().nonnegative().default(0),
});
export type RedditSearchJob = z.infer<typeof redditSearchJobSchema>;

/** A no-op job used to prove the api -> redis -> worker path works end to end. */
export const pingJobSchema = z.object({
  requestedAt: z.iso.datetime(),
});
export type PingJob = z.infer<typeof pingJobSchema>;

const isoDate = z.iso.date(); // YYYY-MM-DD

/**
 * One GitHub search "slice": a search term restricted to a creation-date range.
 * GitHub search returns at most 1,000 results per query, so big slices are split
 * into smaller date ranges until each one fits.
 */
export const githubSearchSliceSchema = z
  .object({
    /** `topic` searches `topic:<term>`; `keyword` searches `<term> in:name,description`. */
    kind: z.enum(['topic', 'keyword']),
    term: z.string().min(1).max(100),
    minStars: z.number().int().nonnegative(),
    createdFrom: isoDate,
    createdTo: isoDate,
    /** Pagination cursor, saved so a retried or paused job resumes where it stopped. */
    cursor: z.string().nullable().default(null),
  })
  .refine((s) => s.createdFrom <= s.createdTo, { message: 'createdFrom must be <= createdTo' });
export type GithubSearchSlice = z.infer<typeof githubSearchSliceSchema>;

/** Data for per-model jobs on the embed queue (embed-batch, neighbour-stats). */
export const modelJobSchema = z.object({
  model: z.string().min(1),
});
export type ModelJob = z.infer<typeof modelJobSchema>;
