import type { GithubSearchSlice, NormalizedGithubRepo } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import type { GithubSearchClient, SearchPage } from './github/client';
import { RATE_LIMIT_FLOOR, runSearchSlice, type SliceDeps } from './slice';
import { repoNode } from './testing/fixtures';

const RESET_AT = new Date('2026-10-27T15:00:00Z');
const plenty = { cost: 1, remaining: 4000, resetAt: RESET_AT };
const low = { cost: 1, remaining: RATE_LIMIT_FLOOR - 1, resetAt: RESET_AT };

const slice: GithubSearchSlice = {
  kind: 'topic',
  term: 'expense-tracker',
  minStars: 5,
  createdFrom: '2024-01-01',
  createdTo: '2024-12-31',
  cursor: null,
};

function page(overrides: Partial<SearchPage> = {}): SearchPage {
  return {
    totalCount: 2,
    nodes: [repoNode({ databaseId: 1 }), repoNode({ databaseId: 2, isFork: true })],
    hasNextPage: false,
    endCursor: 'c1',
    rateLimit: plenty,
    ...overrides,
  };
}

/** Fake dependencies that record every call. */
function fakeDeps(opts: { count?: number; countRate?: typeof plenty; pages?: SearchPage[] } = {}) {
  const pages = [...(opts.pages ?? [page()])];
  const calls = {
    searchAfter: [] as (string | null)[],
    upserted: [] as NormalizedGithubRepo[],
    enqueued: [] as GithubSearchSlice[],
    cursors: [] as (string | null)[],
    dedupeRuns: 0,
  };
  const seen = new Set<string>();
  const github: GithubSearchClient = {
    countRepositories: () =>
      Promise.resolve({ totalCount: opts.count ?? 2, rateLimit: opts.countRate ?? plenty }),
    searchRepositories: (_q, after) => {
      calls.searchAfter.push(after);
      const next = pages.shift();
      if (!next) throw new Error('no more fake pages');
      return Promise.resolve(next);
    },
  };
  const deps: SliceDeps = {
    github,
    upsertRepo: (repo) => {
      calls.upserted.push(repo);
      const inserted = !seen.has(repo.externalId);
      seen.add(repo.externalId);
      return Promise.resolve({ inserted });
    },
    recomputeDuplicates: () => {
      calls.dedupeRuns++;
      return Promise.resolve();
    },
    enqueueSlices: (s) => {
      calls.enqueued.push(...s);
      return Promise.resolve();
    },
    saveCursor: (c) => {
      calls.cursors.push(c);
      return Promise.resolve();
    },
    log: () => {},
  };
  return { deps, calls };
}

describe('runSearchSlice', () => {
  it('fetches, filters and stores a small slice, then dedupes once', async () => {
    const { deps, calls } = fakeDeps();
    const outcome = await runSearchSlice(slice, deps);

    expect(outcome).toEqual({
      kind: 'completed',
      totalCount: 2,
      truncated: false,
      inserted: 1,
      updated: 0,
      rejected: { fork: 1 },
    });
    expect(calls.upserted.map((r) => r.externalId)).toEqual(['1']);
    expect(calls.dedupeRuns).toBe(1);
  });

  it('splits instead of fetching when the slice exceeds the 1,000 result cap', async () => {
    const { deps, calls } = fakeDeps({ count: 2500 });
    const outcome = await runSearchSlice(slice, deps);

    expect(outcome).toEqual({ kind: 'split', totalCount: 2500, children: 2 });
    expect(calls.searchAfter).toEqual([]);
    expect(calls.enqueued.map((s) => [s.createdFrom, s.createdTo])).toEqual([
      ['2024-01-01', '2024-07-01'],
      ['2024-07-02', '2024-12-31'],
    ]);
    expect(calls.enqueued.every((s) => s.cursor === null && s.term === slice.term)).toBe(true);
  });

  it('fetches what it can and flags truncation when a single day is over the cap', async () => {
    const oneDay = { ...slice, createdFrom: '2024-03-03', createdTo: '2024-03-03' };
    const { deps } = fakeDeps({ count: 1500, pages: [page({ totalCount: 1500 })] });
    const outcome = await runSearchSlice(oneDay, deps);
    expect(outcome).toMatchObject({ kind: 'completed', truncated: true });
  });

  it('follows pagination cursors and saves each one', async () => {
    const { deps, calls } = fakeDeps({
      pages: [
        page({ nodes: [repoNode({ databaseId: 1 })], hasNextPage: true, endCursor: 'c1' }),
        page({ nodes: [repoNode({ databaseId: 2 })], hasNextPage: false, endCursor: 'c2' }),
      ],
    });
    const outcome = await runSearchSlice(slice, deps);

    expect(calls.searchAfter).toEqual([null, 'c1']);
    expect(calls.cursors).toEqual(['c1', 'c2']);
    expect(outcome).toMatchObject({ kind: 'completed', inserted: 2 });
  });

  it('resumes from a saved cursor without re-counting', async () => {
    const { deps, calls } = fakeDeps();
    deps.github.countRepositories = () => Promise.reject(new Error('should not count on resume'));
    await runSearchSlice({ ...slice, cursor: 'saved' }, deps);
    expect(calls.searchAfter).toEqual(['saved']);
  });

  it('pauses mid-slice when the rate-limit budget runs low, keeping the cursor', async () => {
    const { deps, calls } = fakeDeps({
      pages: [page({ hasNextPage: true, endCursor: 'c1', rateLimit: low })],
    });
    const outcome = await runSearchSlice(slice, deps);

    expect(outcome).toEqual({ kind: 'paused', resumeAt: RESET_AT, cursor: 'c1' });
    expect(calls.cursors).toEqual(['c1']);
    expect(calls.dedupeRuns).toBe(0);
  });

  it('pauses before fetching when the count call shows a low budget', async () => {
    const { deps, calls } = fakeDeps({ countRate: low });
    const outcome = await runSearchSlice(slice, deps);
    expect(outcome).toEqual({ kind: 'paused', resumeAt: RESET_AT, cursor: null });
    expect(calls.searchAfter).toEqual([]);
  });

  it('counts re-ingested repos as updates, not inserts', async () => {
    const { deps } = fakeDeps({
      pages: [page({ nodes: [repoNode({ databaseId: 7 }), repoNode({ databaseId: 7 })] })],
    });
    expect(await runSearchSlice(slice, deps)).toMatchObject({ inserted: 1, updated: 1 });
  });
});
