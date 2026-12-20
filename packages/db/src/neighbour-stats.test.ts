import type { NormalizedGithubRepo } from '@ideascope/shared';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import { upsertGithubRepo } from './corpus';
import { upsertEmbeddings } from './embeddings';
import {
  listDocumentsForNeighbourStats,
  loadNeighbourStats,
  upsertNeighbourStats,
} from './neighbour-stats';
import { documents, neighbourStats } from './schema';
import { useTestDb } from './test-hooks';

const MODEL = 'bge-small-en-v1.5';
const unit = (i: number) => {
  const v = new Array<number>(384).fill(0);
  v[i] = 1;
  return v;
};

function repo(id: string): NormalizedGithubRepo {
  return {
    externalId: id,
    fullName: `u/r${id}`,
    url: `https://github.com/u/r${id}`,
    description: null,
    readmeText: `readme ${id}`,
    contentHash: id.padStart(64, '0'),
    topics: [],
    primaryLanguage: null,
    licenseSpdx: null,
    stars: 5,
    forks: 0,
    isArchived: false,
    diskUsageKb: null,
    defaultBranch: null,
    commitCount: null,
    releaseCount: 0,
    firstReleaseAt: null,
    createdAt: new Date('2025-01-01Z'),
    pushedAt: null,
  };
}

const testDb = useTestDb();
let db: AnyDb;
beforeEach(() => {
  db = testDb();
});

async function seedTwo() {
  const a = await upsertGithubRepo(db, repo('1'));
  const b = await upsertGithubRepo(db, repo('2'));
  await upsertEmbeddings(db, [
    { documentId: a.documentId, model: MODEL, embedding: unit(0), textHash: 'a' },
    { documentId: b.documentId, model: MODEL, embedding: unit(1), textHash: 'b' },
  ]);
  return [a.documentId, b.documentId] as const;
}

describe('neighbour stats', () => {
  it('lists embedded documents without stats, with the fields for a short description', async () => {
    const [a, b] = await seedTwo();
    const todo = await listDocumentsForNeighbourStats(db, {
      model: MODEL,
      staleBefore: new Date(0),
      limit: 10,
    });
    expect(todo.map((t) => t.documentId)).toEqual([a, b]);
    expect(todo[0]).toMatchObject({ source: 'github', title: 'u/r1', summary: null, topics: [] });
  });

  it('stops listing a document once stats are fresh, and re-lists when stale', async () => {
    const [a, b] = await seedTwo();
    await upsertNeighbourStats(db, [
      { documentId: a, model: MODEL, k: 10, top1: 0.5, meanTopK: 0.4 },
      { documentId: b, model: MODEL, k: 10, top1: 0.6, meanTopK: 0.5 },
    ]);
    expect(
      await listDocumentsForNeighbourStats(db, {
        model: MODEL,
        staleBefore: new Date(0),
        limit: 10,
      }),
    ).toEqual([]);

    const future = new Date(Date.now() + 60_000);
    expect(
      await listDocumentsForNeighbourStats(db, { model: MODEL, staleBefore: future, limit: 10 }),
    ).toHaveLength(2);
  });

  it('re-lists a document whose vector is newer than its stats', async () => {
    const [a] = await seedTwo();
    await upsertNeighbourStats(db, [
      { documentId: a, model: MODEL, k: 10, top1: 0.5, meanTopK: 0.4 },
    ]);
    await db
      .update(neighbourStats)
      .set({ computedAt: sql`now() - interval '1 hour'` })
      .where(eq(neighbourStats.documentId, a));
    const ids = (
      await listDocumentsForNeighbourStats(db, {
        model: MODEL,
        staleBefore: new Date(0),
        limit: 10,
      })
    ).map((t) => t.documentId);
    expect(ids).toContain(a);
  });

  it('loads the calibration sample for canonical documents only', async () => {
    const [a, b] = await seedTwo();
    await upsertNeighbourStats(db, [
      { documentId: a, model: MODEL, k: 10, top1: 0.5, meanTopK: 0.4 },
      { documentId: b, model: MODEL, k: 10, top1: 0.6, meanTopK: 0.5 },
    ]);
    await db.update(documents).set({ duplicateOfId: a }).where(eq(documents.id, b));
    expect(await loadNeighbourStats(db, MODEL)).toEqual([{ top1: 0.5, meanTopK: 0.4 }]);
    expect(await loadNeighbourStats(db, 'nomic-embed-text')).toEqual([]);
  });
});
