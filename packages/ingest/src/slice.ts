import type { GithubSearchSlice, NormalizedGithubRepo } from '@ideascope/shared';
import { prepareRepo, type RejectReason } from './filter';
import type { GithubSearchClient } from './github/client';
import { splitDateRange } from './github/date-range';
import { GITHUB_SEARCH_RESULT_CAP, type RateLimit } from './github/graphql';
import { buildSearchQuery } from './github/query';

/**
 * Repos per GraphQL page. GitHub allows 100, but each repo pulls its README text, topics,
 * releases and commit count. Large pages hit GitHub's response-time limit and fail
 * with 502s (25 did in live runs), so pages are kept small.
 */
export const PAGE_SIZE = 20;

/**
 * Pause before the hourly GraphQL budget (5,000 points) is used up, leaving headroom for
 * the api and anything else sharing the token.
 */
export const RATE_LIMIT_FLOOR = 150;

export interface SliceDeps {
  github: GithubSearchClient;
  upsertRepo: (repo: NormalizedGithubRepo) => Promise<{ inserted: boolean }>;
  recomputeDuplicates: () => Promise<void>;
  enqueueSlices: (slices: GithubSearchSlice[]) => Promise<void>;
  /** Persists the pagination cursor so a retried or resumed job continues from there. */
  saveCursor: (cursor: string | null) => Promise<void>;
  log: (message: string) => void;
}

export type SliceOutcome =
  | { kind: 'split'; totalCount: number; children: number }
  | { kind: 'paused'; resumeAt: Date; cursor: string | null }
  | {
      kind: 'completed';
      totalCount: number;
      /** true when a single-day slice still had more than 1,000 results; the rest are unreachable. */
      truncated: boolean;
      inserted: number;
      updated: number;
      rejected: Partial<Record<RejectReason, number>>;
    };

function needsPause(rateLimit: RateLimit): boolean {
  return rateLimit.remaining < RATE_LIMIT_FLOOR;
}

export async function runSearchSlice(
  slice: GithubSearchSlice,
  deps: SliceDeps,
): Promise<SliceOutcome> {
  const query = buildSearchQuery(slice);
  let truncated = false;

  // Fresh slice: count first, and split instead of fetching if it won't fit under the cap.
  if (slice.cursor === null) {
    const { totalCount, rateLimit } = await deps.github.countRepositories(query);

    if (totalCount > GITHUB_SEARCH_RESULT_CAP) {
      const halves = splitDateRange(slice.createdFrom, slice.createdTo);
      if (halves) {
        await deps.enqueueSlices(
          halves.map(([createdFrom, createdTo]) => ({
            ...slice,
            createdFrom,
            createdTo,
            cursor: null,
          })),
        );
        deps.log(`split "${query}" (${totalCount} results) into 2 slices`);
        return { kind: 'split', totalCount, children: 2 };
      }
      truncated = true;
      deps.log(
        `"${query}" has ${totalCount} results in one day; only the first 1,000 are reachable`,
      );
    }

    if (needsPause(rateLimit)) {
      return { kind: 'paused', resumeAt: rateLimit.resetAt, cursor: null };
    }
  }

  let cursor = slice.cursor;
  let totalCount: number; // set by the first page; the loop always runs at least once
  let inserted = 0;
  let updated = 0;
  const rejected: Partial<Record<RejectReason, number>> = {};

  for (;;) {
    const page = await deps.github.searchRepositories(query, cursor, PAGE_SIZE);
    totalCount = page.totalCount;
    if (page.totalCount > GITHUB_SEARCH_RESULT_CAP) truncated = true;

    for (const raw of page.nodes) {
      const result = prepareRepo(raw);
      if (!result.ok) {
        rejected[result.reason] = (rejected[result.reason] ?? 0) + 1;
        continue;
      }
      const { inserted: isNew } = await deps.upsertRepo(result.repo);
      if (isNew) inserted++;
      else updated++;
    }

    cursor = page.endCursor;
    await deps.saveCursor(cursor);

    if (!page.hasNextPage) break;
    if (needsPause(page.rateLimit)) {
      return { kind: 'paused', resumeAt: page.rateLimit.resetAt, cursor };
    }
  }

  await deps.recomputeDuplicates();
  deps.log(
    `done "${query}": +${inserted} new, ${updated} updated, rejected ${JSON.stringify(rejected)}`,
  );
  return { kind: 'completed', totalCount, truncated, inserted, updated, rejected };
}
