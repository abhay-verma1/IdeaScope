import type { SimilarDocumentRow } from '@ideascope/db';
import { wrapEmbedder } from '@ideascope/embeddings';
import { similarResponseSchema, type SimilarRequest } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { findSimilar, searchForIdea, type SimilarDeps } from './similar';

const row: SimilarDocumentRow = {
  documentId: 7,
  source: 'github',
  title: 'alice/kanban',
  url: 'https://github.com/alice/kanban',
  summary: 'Kanban board',
  similarity: 0.83,
  createdAt: new Date('2025-02-01T00:00:00Z'),
  stars: 40,
  subreddit: null,
};

const idea = {
  title: 'Realtime kanban',
  description: 'A kanban board with live multi-user sync and offline support.',
  features: ['drag and drop'],
  techStack: ['react'],
};

function deps(overrides: Partial<SimilarDeps> = {}) {
  const seen: { texts: string[]; search: unknown[] } = { texts: [], search: [] };
  const d: SimilarDeps = {
    provider: wrapEmbedder('bge-small-en-v1.5', (texts) => {
      seen.texts.push(...texts);
      return Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)]));
    }),
    search: (q) => {
      seen.search.push(q);
      return Promise.resolve([row]);
    },
    ...overrides,
  };
  return { d, seen };
}

describe('searchForIdea', () => {
  const other = { ...row, documentId: 8, url: 'https://github.com/bob/board', title: 'bob/board' };

  it("leaves out the user's own repo and still returns `limit` results", async () => {
    const own = { ...row, url: 'https://github.com/Alice/Kanban' };
    const calls: number[] = [];
    const { d } = deps({
      search: (q) => {
        calls.push(q.limit);
        return Promise.resolve([own, other]);
      },
    });
    const rows = await searchForIdea(
      d,
      { ...idea, githubUrl: 'github.com/alice/kanban/' },
      { vector: [1], limit: 1 },
    );
    expect(rows).toEqual([other]);
    expect(calls).toEqual([2]);
  });

  it('passes the query through unchanged without a GitHub link', async () => {
    const { d, seen } = deps();
    await searchForIdea(d, idea, { vector: [1], limit: 3 });
    expect(seen.search).toEqual([{ vector: [1], limit: 3 }]);
  });
});

describe('findSimilar', () => {
  it('embeds the idea like a document and returns serialisable results', async () => {
    const { d, seen } = deps();
    const request: SimilarRequest = { idea: { ...idea }, limit: 5, sources: ['github'] };
    const res = await findSimilar(request, d);

    expect(seen.texts[0]).toMatch(/^Realtime kanban\nA kanban board/);
    expect(res).toEqual({
      model: 'bge-small-en-v1.5',
      results: [{ ...row, createdAt: '2025-02-01T00:00:00.000Z' }],
    });
    expect(similarResponseSchema.safeParse(res).success).toBe(true);
  });
});

describe('POST /similar', () => {
  function appWith(d: SimilarDeps) {
    return buildApp({
      corsOrigin: '*',
      checks: {
        database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
        redis: () => Promise.resolve(),
      },
      corpusStats: () => Promise.reject(new Error('unused')),
      similar: (request) => findSimilar(request, d),
      uniqueness: () => Promise.reject(new Error('not used in this test')),
      trend: () => Promise.reject(new Error('not used in this test')),
      risk: () => Promise.reject(new Error('not used in this test')),
      interview: () => Promise.reject(new Error('unused')),
    });
  }

  it('returns neighbours for a valid idea, applying the default limit', async () => {
    const { d, seen } = deps();
    const res = await appWith(d).inject({ method: 'POST', url: '/similar', payload: { idea } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ model: 'bge-small-en-v1.5', results: [{ documentId: 7 }] });
    expect(seen.search[0]).toMatchObject({ limit: 10 });
  });

  it('rejects an invalid idea with 400', async () => {
    const { d } = deps();
    const res = await appWith(d).inject({
      method: 'POST',
      url: '/similar',
      payload: { idea: { title: 'x', description: 'too short' } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('answers 503 when the embedding model is unreachable', async () => {
    const { d } = deps({
      provider: wrapEmbedder('bge-small-en-v1.5', () =>
        Promise.reject(new Error('connect ECONNREFUSED')),
      ),
    });
    const res = await appWith(d).inject({ method: 'POST', url: '/similar', payload: { idea } });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: 'embedding_unavailable' });
  });
});
