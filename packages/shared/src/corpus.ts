import { z } from 'zod';

/**
 * A GitHub repo after normalisation and README cleaning, ready to store.
 * This is the contract between packages/ingest (producer) and packages/db (storage).
 */
export const normalizedGithubRepoSchema = z.object({
  /** GitHub's numeric databaseId as a string. Stable across renames and transfers. */
  externalId: z.string().min(1),
  fullName: z.string().min(1),
  url: z.url(),
  description: z.string().nullable(),
  /** README with markdown, HTML, badges and code blocks removed. Used for embeddings (M2). */
  readmeText: z.string(),
  /** sha256 of the normalised README text. Exact-duplicate detection. */
  contentHash: z.string().length(64),
  topics: z.array(z.string()),
  primaryLanguage: z.string().nullable(),
  licenseSpdx: z.string().nullable(),
  stars: z.number().int().nonnegative(),
  forks: z.number().int().nonnegative(),
  isArchived: z.boolean(),
  diskUsageKb: z.number().int().nonnegative().nullable(),
  defaultBranch: z.string().nullable(),
  /** Commits on the default branch; feeds time estimates (M7). Null if GitHub didn't return it. */
  commitCount: z.number().int().nonnegative().nullable(),
  releaseCount: z.number().int().nonnegative(),
  firstReleaseAt: z.date().nullable(),
  createdAt: z.date(),
  pushedAt: z.date().nullable(),
});
export type NormalizedGithubRepo = z.infer<typeof normalizedGithubRepoSchema>;

/**
 * A Reddit post after filtering. Deliberately minimal (Reddit's terms ask for that):
 * no author, no comments, and the body is a capped excerpt.
 */
export const normalizedRedditPostSchema = z.object({
  /** Reddit "fullname", e.g. t3_1abcde. */
  externalId: z.string().regex(/^t3_[a-z0-9]+$/),
  subreddit: z.string().min(1),
  title: z.string().min(1),
  /** Title plus cleaned self-text excerpt. Used for embeddings (M2). */
  bodyText: z.string(),
  contentHash: z.string().length(64),
  /** https://www.reddit.com/r/.../comments/... */
  url: z.url(),
  /** For link posts, where the post points (often a GitHub repo). Null for text posts. */
  linkUrl: z.url().nullable(),
  score: z.number().int(),
  numComments: z.number().int().nonnegative(),
  createdAt: z.date(),
});
export type NormalizedRedditPost = z.infer<typeof normalizedRedditPostSchema>;

export const corpusStatsSchema = z.object({
  totalDocuments: z.number().int().nonnegative(),
  /** Documents that are not exact duplicates of an earlier one. */
  canonicalDocuments: z.number().int().nonnegative(),
  bySource: z.array(z.object({ source: z.string(), count: z.number().int().nonnegative() })),
  byYear: z.array(z.object({ year: z.number().int(), count: z.number().int().nonnegative() })),
  lastIngestedAt: z.iso.datetime().nullable(),
  /** How many canonical documents have a vector, per embedding model. */
  embeddings: z.array(z.object({ model: z.string(), count: z.number().int().nonnegative() })),
});
export type CorpusStats = z.infer<typeof corpusStatsSchema>;
