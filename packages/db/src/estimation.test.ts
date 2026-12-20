import type { NormalizedGithubRepo } from '@ideascope/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import { recomputeDuplicates, upsertGithubRepo } from './corpus';
import {
  getCachedLanguages,
  getCorpusEarlyStopRate,
  getEstimationStats,
  saveLanguages,
} from './estimation';
import { useTestDb } from './test-hooks';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-10-28T00:00:00Z');

function repo(
  id: string,
  ageDays: number,
  over: Partial<NormalizedGithubRepo> = {},
): NormalizedGithubRepo {
  const createdAt = new Date(NOW.getTime() - ageDays * DAY);
  return {
    externalId: id,
    fullName: `user/repo-${id}`,
    url: `https://github.com/user/repo-${id}`,
    description: `Repo ${id}`,
    readmeText: `Readme for repo ${id}`,
    contentHash: id.padStart(64, '0'),
    topics: [],
    primaryLanguage: 'TypeScript',
    licenseSpdx: null,
    stars: 10,
    forks: 0,
    isArchived: false,
    diskUsageKb: null,
    defaultBranch: 'main',
    commitCount: 50,
    releaseCount: 0,
    firstReleaseAt: null,
    createdAt,
    pushedAt: new Date(createdAt.getTime() + 200 * DAY),
    ...over,
  };
}

const testDb = useTestDb();
let db: AnyDb;
beforeEach(() => {
  db = testDb();
});

describe('getEstimationStats', () => {
  it('returns dates and counts by document id', async () => {
    const release = new Date('2025-06-01T00:00:00Z');
    const { documentId } = await upsertGithubRepo(
      db,
      repo('1', 500, { releaseCount: 2, firstReleaseAt: release }),
    );
    const stats = await getEstimationStats(db, [documentId, 999]);
    expect(stats.size).toBe(1);
    expect(stats.get(documentId)).toMatchObject({
      fullName: 'user/repo-1',
      releaseCount: 2,
      commitCount: 50,
      firstReleaseAt: release,
    });
    expect(await getEstimationStats(db, [])).toEqual(new Map());
  });
});

describe('getCorpusEarlyStopRate', () => {
  it('matches the core rule: old enough, few commits, no late push', async () => {
    const quiet = (id: string) => {
      const r = repo(id, 400, { commitCount: 3 });
      return { ...r, pushedAt: new Date(r.createdAt.getTime() + 5 * DAY) };
    };
    await upsertGithubRepo(db, quiet('1'));
    await upsertGithubRepo(db, quiet('2'));
    await upsertGithubRepo(db, repo('3', 400));
    await upsertGithubRepo(db, repo('4', 400, { commitCount: 3 })); 
    await upsertGithubRepo(db, repo('5', 10, { commitCount: 1 }));
    await upsertGithubRepo(db, repo('6', 400, { commitCount: null }));
    await upsertGithubRepo(db, { ...quiet('7'), contentHash: '1'.padStart(64, '0') });
    await recomputeDuplicates(db);

    expect(await getCorpusEarlyStopRate(db, NOW)).toEqual({ judged: 4, quiet: 2 });
  });

  it('an empty corpus is zero, not an error', async () => {
    expect(await getCorpusEarlyStopRate(db, NOW)).toEqual({ judged: 0, quiet: 0 });
  });
});

describe('language cache', () => {
  it('saves, refreshes and filters by age, keyed case-insensitively', async () => {
    await saveLanguages(db, 'Alice/App', { TypeScript: 100 });
    await saveLanguages(db, 'alice/app', { TypeScript: 200, CSS: 5 });
    const fresh = await getCachedLanguages(db, ['ALICE/app', 'bob/x'], new Date(0));
    expect(fresh).toEqual(new Map([['alice/app', { TypeScript: 200, CSS: 5 }]]));
    expect((await getCachedLanguages(db, ['alice/app'], new Date(Date.now() + DAY))).size).toBe(0);
  });
});
