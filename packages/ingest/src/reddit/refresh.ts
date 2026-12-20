import type { RedditClient } from './client';
import { isRemovedPost } from './filter';
import { REDDIT_RATE_LIMIT_FLOOR } from './search';
import { redditPostSchema } from './schema';

/** /api/info accepts at most 100 ids per request. */
export const REFRESH_BATCH_SIZE = 100;
/** Each stored post is re-checked at least this often. */
export const REFRESH_MAX_AGE_DAYS = 7;
/** Cap per run (5,000 posts, 50 requests); the daily schedule covers the rest. */
export const REFRESH_MAX_BATCHES = 50;

export interface RedditRefreshDeps {
  reddit: RedditClient;
  listToRefresh: (options: { checkedBefore: Date; limit: number }) => Promise<string[]>;
  markChecked: (externalIds: string[]) => Promise<void>;
  deleteDocuments: (externalIds: string[]) => Promise<number>;
  now: () => Date;
  log: (message: string) => void;
}

export interface RedditRefreshOutcome {
  checked: number;
  deleted: number;
  /** true if the run ended early to stay under the rate limit. */
  stoppedForRateLimit: boolean;
}

/**
 * Honors deletions: re-fetches stored posts and hard-deletes any that were removed on
 * Reddit (by the author, moderators or Reddit) or no longer come back at all. We keep
 * no copy of content that was taken down.
 */
export async function runRedditRefresh(deps: RedditRefreshDeps): Promise<RedditRefreshOutcome> {
  const checkedBefore = new Date(deps.now().getTime() - REFRESH_MAX_AGE_DAYS * 86_400_000);
  let checked = 0;
  let deleted = 0;

  for (let batch = 0; batch < REFRESH_MAX_BATCHES; batch++) {
    const ids = await deps.listToRefresh({ checkedBefore, limit: REFRESH_BATCH_SIZE });
    if (ids.length === 0) break;

    const page = await deps.reddit.fetchPosts(ids);
    const alive = new Set<string>();
    for (const raw of page.posts) {
      const parsed = redditPostSchema.safeParse(raw);
      if (parsed.success && !isRemovedPost(parsed.data)) alive.add(parsed.data.name);
    }

    const gone = ids.filter((id) => !alive.has(id));
    deleted += await deps.deleteDocuments(gone);
    await deps.markChecked(ids.filter((id) => alive.has(id)));
    checked += ids.length;

    if (page.rateLimit && page.rateLimit.remaining < REDDIT_RATE_LIMIT_FLOOR) {
      deps.log(`refresh stopped early for rate limit after ${checked} posts`);
      return { checked, deleted, stoppedForRateLimit: true };
    }
  }

  deps.log(`refresh checked ${checked} posts, deleted ${deleted}`);
  return { checked, deleted, stoppedForRateLimit: false };
}
