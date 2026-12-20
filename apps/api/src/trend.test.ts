import { buildCalibration, TREND_NEIGHBOURS, type NeighbourStats } from '@ideascope/core';
import type { SimilarDocumentRow } from '@ideascope/db';
import { wrapEmbedder } from '@ideascope/embeddings';
import { trendResponseSchema } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { trendForIdea, type TrendDeps } from './trend';
import type { Reference } from './uniqueness';

const idea = {
  title: 'Realtime kanban',
  description: 'A kanban board with live multi-user sync and offline support for small teams.',
  features: [],
  techStack: [],
};

const corpus: NeighbourStats[] = Array.from({ length: 100 }, (_, i) => ({
  top1: 0.4 + Math.floor(i / 2) / 100,
  meanTopK: 0.3 + Math.floor(i / 2) / 100,
}));
const reference: Reference = { calibration: buildCalibration(corpus), size: 100, clusters: [] };

function row(i: number, similarity: number, createdAt: string): SimilarDocumentRow {
  return {
    documentId: i,
    source: 'github',
    title: `u/r${i}`,
    url: `https://github.com/u/r${i}`,
    summary: null,
    similarity,
    createdAt: new Date(createdAt),
    stars: 5,
    subreddit: null,
  };
}

function rows(perQuarter: number[], far = 5): SimilarDocumentRow[] {
  let id = 0;
  const near = perQuarter.flatMap((n, q) =>
    Array.from({ length: n }, () =>
      row(
        ++id,
        0.8,
        `${2023 + Math.floor(q / 4)}-${String((q % 4) * 3 + 2).padStart(2, '0')}-15T00:00:00Z`,
      ),
    ),
  );
  const distant = Array.from({ length: far }, () => row(++id, 0.3, '2024-06-01T00:00:00Z'));
  return [...near, ...distant];
}

function deps(result: SimilarDocumentRow[], ref: Reference = reference): TrendDeps {
  return {
    provider: wrapEmbedder('bge-small-en-v1.5', (texts) =>
      Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)])),
    ),
    search: ({ limit }) => Promise.resolve(result.slice(0, limit)),
    getReference: () => Promise.resolve(ref),
    getCorpusPerQuarter: () =>
      Promise.resolve(
        new Map(
          ['2023', '2024', '2025'].flatMap((y) =>
            [1, 2, 3, 4].map((q) => [`${y}-Q${q}`, 1000] as [string, number]),
          ),
        ),
      ),
    now: () => new Date('2025-02-10T00:00:00Z'),
  };
}

describe('trendForIdea', () => {
  it('counts only projects above the corpus-median crowding similarity and classifies the trend', async () => {
    const res = await trendForIdea({ idea }, deps(rows([1, 2, 3, 4, 5, 6, 7, 8])));
    expect(trendResponseSchema.safeParse(res).success).toBe(true);
    expect(res.similarityThreshold).toBeCloseTo(0.545, 2);
    expect(res.trend?.totalSimilar).toBe(36);
    expect(res.trend?.classification).toBe('emerging');
    expect(res.capped).toBe(false);
  });

  it('returns the newest similar projects as examples', async () => {
    const res = await trendForIdea({ idea }, deps(rows([2, 0, 0, 0, 0, 0, 0, 3])));
    expect(res.recentExamples).toHaveLength(5);
    expect(res.recentExamples[0]!.createdAt.startsWith('2024-11')).toBe(true);
  });

  it('flags when every candidate is similar, so counts are a lower bound', async () => {
    const many = Array.from({ length: TREND_NEIGHBOURS }, (_, i) =>
      row(i + 1, 0.9, '2024-05-01T00:00:00Z'),
    );
    const res = await trendForIdea({ idea }, deps(many));
    expect(res.capped).toBe(true);
    expect(res.trend?.explanation.join(' ')).toMatch(/real counts are higher/);
  });

  it('returns no trend before the corpus is calibrated', async () => {
    const res = await trendForIdea(
      { idea },
      deps(rows([1, 1]), { calibration: null, size: 0, clusters: [] }),
    );
    expect(res.trend).toBeNull();
    expect(res.unavailableReason).toMatch(/still being indexed/);
  });
});

describe('POST /trend', () => {
  it('returns the trend', async () => {
    const app = buildApp({
      corsOrigin: '*',
      checks: {
        database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
        redis: () => Promise.resolve(),
      },
      corpusStats: () => Promise.reject(new Error('unused')),
      similar: () => Promise.reject(new Error('unused')),
      uniqueness: () => Promise.reject(new Error('unused')),
      trend: (request) => trendForIdea(request, deps(rows([6, 6, 6, 6, 6, 6, 6, 6]))),
      risk: () => Promise.reject(new Error('unused')),
      interview: () => Promise.reject(new Error('unused')),
    });
    const res = await app.inject({ method: 'POST', url: '/trend', payload: { idea } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ trend: { classification: 'saturated' } });
  });
});
