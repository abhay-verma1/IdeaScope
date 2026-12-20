import type { NeighbourStats } from '@ideascope/core';
import type { SimilarDocumentRow } from '@ideascope/db';
import { wrapEmbedder } from '@ideascope/embeddings';
import { uniquenessResponseSchema } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { SimilarDeps } from './similar';
import {
  CALIBRATION_TTL_MS,
  countWords,
  createReferenceCache,
  ideaSpace,
  scoreIdea,
} from './uniqueness';

const idea = {
  title: 'Realtime kanban',
  description:
    'A kanban board with live multi-user sync, offline support, and per-card history so teams can see who moved what and when. Built for small student teams who want a lightweight alternative to heavier tools, with simple self-hosting.',
  features: ['drag and drop', 'offline mode', 'activity history'],
  techStack: ['react', 'websockets', 'postgres'],
};

const corpus: NeighbourStats[] = Array.from({ length: 100 }, (_, i) => ({
  top1: 0.4 + Math.floor(i / 2) / 100,
  meanTopK: 0.3 + Math.floor(i / 2) / 100,
}));

function row(i: number, similarity: number): SimilarDocumentRow {
  return {
    documentId: i,
    source: 'github',
    title: `u/r${i}`,
    url: `https://github.com/u/r${i}`,
    summary: null,
    similarity,
    createdAt: new Date('2025-01-01T00:00:00Z'),
    stars: 5,
    subreddit: null,
  };
}

function deps(similarities: number[]): SimilarDeps {
  return {
    provider: wrapEmbedder('bge-small-en-v1.5', (texts) =>
      Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)])),
    ),
    search: () => Promise.resolve(similarities.map((s, i) => row(i + 1, s))),
  };
}

const noClusters = () => Promise.resolve([]);
const calibrated = createReferenceCache({
  loadClusters: () => Promise.resolve([]),
  loadStats: () => Promise.resolve(corpus),
  now: () => 0,
});

describe('scoreIdea', () => {
  it('returns a score, its breakdown and the evidence', async () => {
    const res = await scoreIdea({ idea }, deps(new Array<number>(10).fill(0.65)), calibrated);
    expect(uniquenessResponseSchema.safeParse(res).success).toBe(true);
    expect(res.uniqueness?.score).toBeGreaterThan(0);
    expect(res.uniqueness?.flags).toEqual([]);
    expect(res.neighbours).toHaveLength(10);
    expect(res.calibratedOn).toBe(100);
    expect(res.unavailableReason).toBeNull();
  });

  it('refuses to invent a score before the corpus is calibrated', async () => {
    const empty = createReferenceCache({
      loadStats: () => Promise.resolve([]),
      loadClusters: noClusters,
      now: () => 0,
    });
    const res = await scoreIdea({ idea }, deps([0.6]), empty);
    expect(res.uniqueness).toBeNull();
    expect(res.unavailableReason).toMatch(/still being indexed/);
  });

  it('flags short descriptions', async () => {
    const short = {
      ...idea,
      description: 'A kanban board with sync.',
      features: [],
      techStack: [],
    };
    const res = await scoreIdea({ idea: short }, deps(new Array<number>(10).fill(0.6)), calibrated);
    expect(res.uniqueness?.flags).toContain('short_input');
  });
});

describe('createReferenceCache', () => {
  it('reloads only after the TTL', async () => {
    let loads = 0;
    let t = 0;
    const get = createReferenceCache({
      loadClusters: noClusters,
      loadStats: () => {
        loads++;
        return Promise.resolve(corpus);
      },
      now: () => t,
    });
    await get();
    t = CALIBRATION_TTL_MS - 1;
    await get();
    expect(loads).toBe(1);
    t = CALIBRATION_TTL_MS + 1;
    await get();
    expect(loads).toBe(2);
  });
});

describe('ideaSpace', () => {
  it('picks the nearest cluster and reports its share of the corpus', () => {
    const clusters = [
      { clusterId: 0, size: 30, labelTerms: ['rag', 'llm'], centroid: [1, 0] },
      { clusterId: 1, size: 70, labelTerms: ['kanban'], centroid: [0, 1] },
    ];
    expect(ideaSpace([0.9, 0.1], clusters)).toEqual({
      clusterId: 0,
      labelTerms: ['rag', 'llm'],
      size: 30,
      shareOfCorpus: 0.3,
    });
  });

  it('is null before the first clustering run', () => {
    expect(ideaSpace([1, 0], [])).toBeNull();
  });
});

describe('countWords', () => {
  it('counts whitespace-separated words', () => {
    expect(countWords('  a  kanban\nboard ')).toBe(3);
  });
});

describe('POST /uniqueness', () => {
  function app(d: SimilarDeps) {
    return buildApp({
      corsOrigin: '*',
      checks: {
        database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
        redis: () => Promise.resolve(),
      },
      corpusStats: () => Promise.reject(new Error('unused')),
      similar: () => Promise.reject(new Error('unused')),
      uniqueness: (request) => scoreIdea(request, d, calibrated),
      trend: () => Promise.reject(new Error('not used in this test')),
      risk: () => Promise.reject(new Error('not used in this test')),
      interview: () => Promise.reject(new Error('unused')),
    });
  }

  it('returns 200 with a score', async () => {
    const res = await app(deps(new Array<number>(10).fill(0.6))).inject({
      method: 'POST',
      url: '/uniqueness',
      payload: { idea },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      model: 'bge-small-en-v1.5',
      uniqueness: { score: expect.any(Number) as number },
    });
  });

  it('returns 503 when the embedding model is down, and 400 for bad input', async () => {
    const down: SimilarDeps = {
      ...deps([]),
      provider: wrapEmbedder('bge-small-en-v1.5', () => Promise.reject(new Error('ECONNREFUSED'))),
    };
    const a = app(down);
    expect(
      (await a.inject({ method: 'POST', url: '/uniqueness', payload: { idea } })).statusCode,
    ).toBe(503);
    expect(
      (await a.inject({ method: 'POST', url: '/uniqueness', payload: { idea: { title: 'x' } } }))
        .statusCode,
    ).toBe(400);
  });
});
