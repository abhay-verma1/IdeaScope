import type { NormalizedGithubRepo } from '@ideascope/shared';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import { getCorpusStats, recomputeDuplicates, upsertGithubRepo } from './corpus';
import { documents, githubRepos } from './schema';
import { useTestDb } from './test-hooks';

function repo(overrides: Partial<NormalizedGithubRepo> = {}): NormalizedGithubRepo {
  return {
    externalId: '1',
    fullName: 'alice/rag-bot',
    url: 'https://github.com/alice/rag-bot',
    description: 'A RAG chatbot',
    readmeText: 'A chatbot that answers questions over your PDFs.',
    contentHash: 'a'.repeat(64),
    topics: ['rag', 'chatbot'],
    primaryLanguage: 'TypeScript',
    licenseSpdx: 'MIT',
    stars: 10,
    forks: 2,
    isArchived: false,
    diskUsageKb: 120,
    defaultBranch: 'main',
    commitCount: 42,
    releaseCount: 1,
    firstReleaseAt: new Date('2024-03-01T00:00:00Z'),
    createdAt: new Date('2024-01-15T00:00:00Z'),
    pushedAt: new Date('2024-05-01T00:00:00Z'),
    ...overrides,
  };
}

const testDb = useTestDb();
let db: AnyDb;
beforeEach(() => {
  db = testDb();
});

describe('upsertGithubRepo', () => {
  it('inserts a new repo into both tables', async () => {
    const result = await upsertGithubRepo(db, repo());
    expect(result.inserted).toBe(true);

    const [row] = await db
      .select()
      .from(githubRepos)
      .where(eq(githubRepos.documentId, result.documentId));
    expect(row).toMatchObject({ fullName: 'alice/rag-bot', stars: 10, topics: ['rag', 'chatbot'] });
  });

  it('updates in place when the same repo is ingested again', async () => {
    const first = await upsertGithubRepo(db, repo());
    const second = await upsertGithubRepo(db, repo({ stars: 99, fullName: 'alice/renamed' }));

    expect(second).toEqual({ documentId: first.documentId, inserted: false });
    const rows = await db.select().from(githubRepos);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stars: 99, fullName: 'alice/renamed' });
  });
});

describe('recomputeDuplicates', () => {
  it('points later copies at the earliest document with the same content', async () => {
    const original = await upsertGithubRepo(
      db,
      repo({ externalId: '1', createdAt: new Date('2022-01-01T00:00:00Z') }),
    );
    const copy = await upsertGithubRepo(
      db,
      repo({ externalId: '2', fullName: 'bob/copy', createdAt: new Date('2023-01-01T00:00:00Z') }),
    );
    const unrelated = await upsertGithubRepo(
      db,
      repo({ externalId: '3', fullName: 'carol/other', contentHash: 'b'.repeat(64) }),
    );

    await recomputeDuplicates(db);
    await recomputeDuplicates(db); // idempotent

    const rows = await db
      .select({ id: documents.id, dup: documents.duplicateOfId })
      .from(documents);
    const dupOf = new Map(rows.map((r) => [r.id, r.dup]));
    expect(dupOf.get(original.documentId)).toBeNull();
    expect(dupOf.get(copy.documentId)).toBe(original.documentId);
    expect(dupOf.get(unrelated.documentId)).toBeNull();
  });

  it('promotes the next document when content changes and it is no longer a duplicate', async () => {
    await upsertGithubRepo(db, repo({ externalId: '1', createdAt: new Date('2022-01-01Z') }));
    const copy = await upsertGithubRepo(
      db,
      repo({ externalId: '2', createdAt: new Date('2023-01-01Z') }),
    );
    await recomputeDuplicates(db);

    await upsertGithubRepo(
      db,
      repo({ externalId: '2', createdAt: new Date('2023-01-01Z'), contentHash: 'c'.repeat(64) }),
    );
    await recomputeDuplicates(db);

    const [row] = await db
      .select({ dup: documents.duplicateOfId })
      .from(documents)
      .where(eq(documents.id, copy.documentId));
    expect(row?.dup).toBeNull();
  });
});

describe('getCorpusStats', () => {
  it('reports zeros on an empty corpus', async () => {
    expect(await getCorpusStats(db)).toEqual({
      totalDocuments: 0,
      canonicalDocuments: 0,
      bySource: [],
      byYear: [],
      lastIngestedAt: null,
      embeddings: [],
    });
  });

  it('counts canonical documents per year and excludes duplicates from the yearly series', async () => {
    await upsertGithubRepo(db, repo({ externalId: '1', createdAt: new Date('2022-06-01Z') }));
    await upsertGithubRepo(db, repo({ externalId: '2', createdAt: new Date('2023-06-01Z') }));
    await upsertGithubRepo(
      db,
      repo({ externalId: '3', createdAt: new Date('2023-07-01Z'), contentHash: 'd'.repeat(64) }),
    );
    await recomputeDuplicates(db);

    const stats = await getCorpusStats(db);
    expect(stats.totalDocuments).toBe(3);
    expect(stats.canonicalDocuments).toBe(2);
    expect(stats.bySource).toEqual([{ source: 'github', count: 3 }]);
    expect(stats.byYear).toEqual([
      { year: 2022, count: 1 },
      { year: 2023, count: 1 },
    ]);
    expect(stats.lastIngestedAt).not.toBeNull();
  });
});
