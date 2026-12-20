import type { NormalizedGithubRepo } from '@ideascope/shared';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import { getCorpusStats, recomputeDuplicates, upsertGithubRepo } from './corpus';
import {
  countEmbeddedByQuarter,
  findSimilarDocuments,
  listDocumentsToEmbed,
  touchEmbeddings,
  upsertEmbeddings,
  getRepoEmbeddings,
} from './embeddings';
import { documents } from './schema';
import { useTestDb } from './test-hooks';

const MODEL = 'bge-small-en-v1.5';
const DIMS = 384;

function vec(i: number, j = i, nudge = 0): number[] {
  const v = new Array<number>(DIMS).fill(0);
  v[i] = 1;
  v[j] = (v[j] ?? 0) + nudge;
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
}

function repo(id: string, overrides: Partial<NormalizedGithubRepo> = {}): NormalizedGithubRepo {
  return {
    externalId: id,
    fullName: `user/repo-${id}`,
    url: `https://github.com/user/repo-${id}`,
    description: `Repo ${id}`,
    readmeText: `Readme for repo ${id}`,
    contentHash: id.padStart(64, '0'),
    topics: ['demo'],
    primaryLanguage: 'TypeScript',
    licenseSpdx: null,
    stars: Number(id) * 10,
    forks: 0,
    isArchived: false,
    diskUsageKb: null,
    defaultBranch: 'main',
    commitCount: 10,
    releaseCount: 0,
    firstReleaseAt: null,
    createdAt: new Date(`202${id}-01-01T00:00:00Z`),
    pushedAt: null,
    ...overrides,
  };
}

const testDb = useTestDb();
let db: AnyDb;
beforeEach(() => {
  db = testDb();
});

describe('listDocumentsToEmbed / upsertEmbeddings / touchEmbeddings', () => {
  it('lists canonical documents without a vector, then not after embedding', async () => {
    const a = await upsertGithubRepo(db, repo('1'));
    await upsertGithubRepo(db, repo('2', { contentHash: '1'.padStart(64, '0') }));
    await recomputeDuplicates(db);

    const todo = await listDocumentsToEmbed(db, { model: MODEL, limit: 10 });
    expect(todo.map((d) => d.id)).toEqual([a.documentId]);
    expect(todo[0]).toMatchObject({ source: 'github', topics: ['demo'], currentTextHash: null });

    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: vec(0), textHash: 'h1' },
    ]);
    expect(await listDocumentsToEmbed(db, { model: MODEL, limit: 10 })).toEqual([]);
    expect(await listDocumentsToEmbed(db, { model: 'nomic-embed-text', limit: 10 })).toHaveLength(
      1,
    );
  });

  it('re-lists a document after re-ingestion, with the old text hash, until touched', async () => {
    const a = await upsertGithubRepo(db, repo('1'));
    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: vec(0), textHash: 'h1' },
    ]);
    await db
      .update(documents)
      .set({ lastSeenAt: sql`now() + interval '1 minute'` })
      .where(eq(documents.id, a.documentId));

    const todo = await listDocumentsToEmbed(db, { model: MODEL, limit: 10 });
    expect(todo).toHaveLength(1);
    expect(todo[0]!.currentTextHash).toBe('h1');

    await db
      .update(documents)
      .set({ lastSeenAt: sql`now() - interval '1 minute'` })
      .where(eq(documents.id, a.documentId));
    await touchEmbeddings(db, MODEL, [a.documentId]);
    expect(await listDocumentsToEmbed(db, { model: MODEL, limit: 10 })).toEqual([]);
  });

  it('rejects a vector whose length does not match its declared dimensions', async () => {
    const a = await upsertGithubRepo(db, repo('1'));
    await expect(
      db.execute(
        sql`insert into embeddings (document_id, model, dimensions, embedding, text_hash)
            values (${a.documentId}, ${MODEL}, 3, '[1,2]', 'h')`,
      ),
    ).rejects.toThrow();
  });
});

describe('findSimilarDocuments', () => {
  async function seed() {
    const ids: number[] = [];
    for (const id of ['1', '2', '3', '4'])
      ids.push((await upsertGithubRepo(db, repo(id))).documentId);
    await upsertEmbeddings(db, [
      { documentId: ids[0]!, model: MODEL, embedding: vec(0), textHash: 'a' },
      { documentId: ids[1]!, model: MODEL, embedding: vec(0, 1, 0.5), textHash: 'b' },
      { documentId: ids[2]!, model: MODEL, embedding: vec(1), textHash: 'c' },
      { documentId: ids[3]!, model: MODEL, embedding: vec(2), textHash: 'd' },
    ]);
    return ids;
  }

  it('returns nearest neighbours in order with cosine similarity', async () => {
    const ids = await seed();
    const results = await findSimilarDocuments(db, {
      model: MODEL,
      dimensions: DIMS,
      vector: vec(0, 1, 0.1),
      limit: 3,
    });

    expect(results.map((r) => r.documentId)).toEqual([ids[0], ids[1], ids[2]]);
    expect(results[0]!.similarity).toBeGreaterThan(results[1]!.similarity);
    expect(results[0]!.similarity).toBeLessThanOrEqual(1);
    expect(results[0]).toMatchObject({ source: 'github', stars: 10, subreddit: null });
    expect(results[0]!.createdAt).toBeInstanceOf(Date);
  });

  it('excludes duplicates and filters by source', async () => {
    const ids = await seed();
    await db.update(documents).set({ duplicateOfId: ids[1]! }).where(eq(documents.id, ids[0]!));

    const results = await findSimilarDocuments(db, {
      model: MODEL,
      dimensions: DIMS,
      vector: vec(0),
      limit: 10,
    });
    expect(results.map((r) => r.documentId)).not.toContain(ids[0]);
    expect(
      await findSimilarDocuments(db, {
        model: MODEL,
        dimensions: DIMS,
        vector: vec(0),
        limit: 10,
        sources: ['reddit'],
      }),
    ).toEqual([]);
  });

  it('never mixes models', async () => {
    await seed();
    const results = await findSimilarDocuments(db, {
      model: 'nomic-embed-text',
      dimensions: 768,
      vector: new Array<number>(768).fill(1 / Math.sqrt(768)),
      limit: 5,
    });
    expect(results).toEqual([]);
  });

  it('rejects a query vector of the wrong size', async () => {
    await expect(
      findSimilarDocuments(db, { model: MODEL, dimensions: DIMS, vector: [1, 0], limit: 1 }),
    ).rejects.toThrow(RangeError);
  });

  it('rejects model names that are not plain identifiers', async () => {
    await expect(
      findSimilarDocuments(db, {
        model: "x' or '1'='1",
        dimensions: DIMS,
        vector: vec(0),
        limit: 1,
      }),
    ).rejects.toThrow(RangeError);
  });

  it('uses the per-model HNSW index for the exact query shape', async () => {
    await seed();
    const q = `[${vec(0).join(',')}]`;
    const plan = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      await tx.execute(sql`set local enable_bitmapscan = off`);
      const res = await tx.execute(
        sql.raw(`explain select document_id from embeddings
                 where model = '${MODEL}'
                 order by embedding::vector(${DIMS}) <=> '${q}'::vector(${DIMS}) limit 5`),
      );
      const rows = (Array.isArray(res) ? res : (res as { rows: unknown[] }).rows) as Record<
        string,
        string
      >[];
      return rows.map((r) => Object.values(r)[0]).join('\n');
    });
    expect(plan).toContain('embeddings_bge_small_en_v1_5_hnsw');
  });
});

describe('corpus stats', () => {
  it('counts vectors per model', async () => {
    const a = await upsertGithubRepo(db, repo('1'));
    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: vec(0), textHash: 'h' },
    ]);
    expect((await getCorpusStats(db)).embeddings).toEqual([{ model: MODEL, count: 1 }]);
  });
});

describe('countEmbeddedByQuarter', () => {
  it('counts canonical embedded documents per creation quarter', async () => {
    const a = await upsertGithubRepo(db, repo('1', { createdAt: new Date('2024-02-10Z') }));
    const b = await upsertGithubRepo(db, repo('2', { createdAt: new Date('2024-03-30Z') }));
    const c = await upsertGithubRepo(db, repo('3', { createdAt: new Date('2024-11-01Z') }));
    await upsertGithubRepo(db, repo('4', { createdAt: new Date('2024-11-02Z') })); // not embedded
    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: vec(0), textHash: 'a' },
      { documentId: b.documentId, model: MODEL, embedding: vec(1), textHash: 'b' },
      { documentId: c.documentId, model: MODEL, embedding: vec(2), textHash: 'c' },
    ]);
    expect(await countEmbeddedByQuarter(db, MODEL)).toEqual(
      new Map([
        ['2024-Q1', 2],
        ['2024-Q4', 1],
      ]),
    );
  });
});

describe('findSimilarDocuments limit', () => {
  it('rejects silly limits', async () => {
    await expect(
      findSimilarDocuments(db, { model: MODEL, dimensions: DIMS, vector: vec(0), limit: 0 }),
    ).rejects.toThrow(RangeError);
  });
});

describe('getRepoEmbeddings', () => {
  it('returns vectors by lower-case owner/name for one model', async () => {
    const a = await upsertGithubRepo(db, repo('1', { fullName: 'User/Repo-1' }));
    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: vec(0), textHash: 'h' },
    ]);
    await upsertEmbeddings(db, [
      {
        documentId: a.documentId,
        model: 'nomic-embed-text',
        embedding: [1, ...new Array<number>(767).fill(0)],
        textHash: 'h',
      },
    ]);
    const found = await getRepoEmbeddings(db, MODEL, ['user/REPO-1', 'nobody/x']);
    expect([...found.keys()]).toEqual(['user/repo-1']);
    expect(found.get('user/repo-1')).toHaveLength(DIMS);
    expect(await getRepoEmbeddings(db, MODEL, [])).toEqual(new Map());
  });
});
