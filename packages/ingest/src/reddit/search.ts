import type { NormalizedRedditPost, RedditSearchJob } from '@ideascope/shared';
import type { RedditClient } from './client';
import { prepareRedditPost, type RedditRejectReason } from './filter';
import { RedditRateLimitedError } from './rate-limit';

/** Reddit's maximum page size. */
export const REDDIT_PAGE_SIZE = 100;
/** Reddit stops paginating around 1,000 results; 10 pages of 100 reaches that. */
export const REDDIT_MAX_PAGES = 10;
/**
 * Pause when fewer requests than this remain in Reddit's window (100/min averaged over
 * 10 minutes). Leaves room for the deletion-refresh job sharing the same client id.
 */
export const REDDIT_RATE_LIMIT_FLOOR = 10;

/**
 * Words that signal a post is about a project, not just mentioning the term. Without
 * them, "blog" or "compiler" match thousands of unrelated career and homework posts.
 */
export const PROJECT_CONTEXT_WORDS = [
  'project',
  'projects',
  'built',
  'building',
  'portfolio',
  'resume',
  'idea',
] as const;

export function buildRedditQuery(term: string): string {
  const phrase = term.replaceAll('"', '').replaceAll('-', ' ').trim();
  if (phrase === '') throw new RangeError('search term is empty');
  return `"${phrase}" (${PROJECT_CONTEXT_WORDS.join(' OR ')})`;
}

export interface RedditSearchDeps {
  reddit: RedditClient;
  upsertPost: (post: NormalizedRedditPost) => Promise<{ inserted: boolean }>;
  recomputeDuplicates: () => Promise<void>;
  /** Persists the cursor so a retried or paused job resumes on the next page. */
  saveProgress: (after: string | null, pagesFetched: number) => Promise<void>;
  log: (message: string) => void;
}

export type RedditSearchOutcome =
  | { kind: 'paused'; resumeAt: Date }
  | {
      kind: 'completed';
      pages: number;
      inserted: number;
      updated: number;
      rejected: Partial<Record<RedditRejectReason, number>>;
    };

export async function runRedditSearch(
  job: RedditSearchJob,
  deps: RedditSearchDeps,
): Promise<RedditSearchOutcome> {
  const query = buildRedditQuery(job.term);
  let after = job.after;
  let pages = job.pagesFetched;
  let inserted = 0;
  let updated = 0;
  const rejected: Partial<Record<RedditRejectReason, number>> = {};

  while (pages < REDDIT_MAX_PAGES) {
    let page;
    try {
      page = await deps.reddit.searchSubreddit(job.subreddit, query, after, REDDIT_PAGE_SIZE);
    } catch (error: unknown) {
      if (error instanceof RedditRateLimitedError) {
        return { kind: 'paused', resumeAt: error.resetAt };
      }
      throw error;
    }

    for (const raw of page.posts) {
      const result = prepareRedditPost(raw);
      if (!result.ok) {
        rejected[result.reason] = (rejected[result.reason] ?? 0) + 1;
        continue;
      }
      const { inserted: isNew } = await deps.upsertPost(result.post);
      if (isNew) inserted++;
      else updated++;
    }

    pages++;
    after = page.after;
    await deps.saveProgress(after, pages);

    if (after === null) break;
    if (page.rateLimit && page.rateLimit.remaining < REDDIT_RATE_LIMIT_FLOOR) {
      return { kind: 'paused', resumeAt: page.rateLimit.resetAt };
    }
  }

  await deps.recomputeDuplicates();
  deps.log(
    `done r/${job.subreddit} "${job.term}": ${pages} pages, +${inserted} new, ${updated} updated, rejected ${JSON.stringify(rejected)}`,
  );
  return { kind: 'completed', pages, inserted, updated, rejected };
}
