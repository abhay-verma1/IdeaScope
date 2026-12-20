import type { NormalizedGithubRepo } from '@ideascope/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import { loadClusteringInput, loadClusters, replaceClusters } from './clusters';
import { upsertGithubRepo } from './corpus';
import { upsertEmbeddings } from './embeddings';
import { documentClusters, documents } from './schema';
import { useTestDb } from './test-hooks';

const MODEL = 'bge-small-en-v1.5';
const unit = (i: number) => {
  const v = new Array<number>(384).fill(0);
  v[i] = 1;
  return v;
};

function repo(id: string, topics: string[]): NormalizedGithubRepo {
  return {
    externalId: id,
    fullName: `u/r${id}`,
    url: `https://github.com/u/r${id}`,
    description: null,
    readmeText: `readme ${id}`,
    contentHash: id.padStart(64, '0'),
    topics,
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

describe('clusters', () => {
  it('loads canonical embedded documents with topics as clustering input', async () => {
    const a = await upsertGithubRepo(db, repo('1', ['rag']));
    const b = await upsertGithubRepo(db, repo('2', []));
    await upsertEmbeddings(db, [
      { documentId: a.documentId, model: MODEL, embedding: unit(0), textHash: 'a' },
      { documentId: b.documentId, model: MODEL, embedding: unit(1), textHash: 'b' },
    ]);
    await db
      .update(documents)
      .set({ duplicateOfId: a.documentId })
      .where(eq(documents.id, b.documentId));

    const input = await loadClusteringInput(db, MODEL);
    expect(input).toHaveLength(1);
    expect(input[0]).toMatchObject({ documentId: a.documentId, title: 'u/r1', topics: ['rag'] });
    expect(input[0]!.embedding).toHaveLength(384);
  });

  it('replaces a model run atomically and leaves other models alone', async () => {
    const a = await upsertGithubRepo(db, repo('1', []));
    await replaceClusters(
      db,
      MODEL,
      [{ clusterId: 0, size: 1, labelTerms: ['rag'], centroid: unit(0) }],
      [{ documentId: a.documentId, clusterId: 0 }],
    );
    await replaceClusters(
      db,
      'nomic-embed-text',
      [{ clusterId: 0, size: 1, labelTerms: ['x'], centroid: [1, 0] }],
      [{ documentId: a.documentId, clusterId: 0 }],
    );
    await replaceClusters(
      db,
      MODEL,
      [
        { clusterId: 0, size: 0, labelTerms: [], centroid: unit(1) },
        { clusterId: 1, size: 1, labelTerms: ['kanban'], centroid: unit(2) },
      ],
      [{ documentId: a.documentId, clusterId: 1 }],
    );

    const loaded = await loadClusters(db, MODEL);
    expect(loaded.map((c) => c.clusterId)).toEqual([0, 1]);
    expect(loaded[1]).toMatchObject({ size: 1, labelTerms: ['kanban'] });
    expect(loaded[1]!.centroid[2]).toBe(1);
    expect(await loadClusters(db, 'nomic-embed-text')).toHaveLength(1);
    expect(
      await db.select().from(documentClusters).where(eq(documentClusters.model, MODEL)),
    ).toEqual([{ documentId: a.documentId, model: MODEL, clusterId: 1 }]);
  });
});
