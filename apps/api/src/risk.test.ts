import { buildCalibration, MIN_TIME_SAMPLES, type NeighbourStats } from '@ideascope/core';
import type { EstimationStats, SimilarDocumentRow } from '@ideascope/db';
import { wrapEmbedder } from '@ideascope/embeddings';
import { riskResponseSchema } from '@ideascope/shared';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from './app';
import { detectionText } from '@ideascope/shared';
import { riskForIdea, type RiskDeps } from './risk';
import type { Reference } from './uniqueness';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-10-28T00:00:00Z');

const idea = {
  title: 'Live trivia',
  description:
    'A realtime multiplayer trivia game where an LLM writes questions, with Stripe payments.',
  features: ['Leaderboards'],
  techStack: ['Next.js', 'Postgres'],
  readme: 'See the map of the codebase.',
};

const corpus: NeighbourStats[] = Array.from({ length: 100 }, (_, i) => ({
  top1: 0.4 + Math.floor(i / 2) / 100,
  meanTopK: 0.3 + Math.floor(i / 2) / 100,
}));
const reference: Reference = { calibration: buildCalibration(corpus), size: 100, clusters: [] };

function row(i: number, similarity: number): SimilarDocumentRow {
  return {
    documentId: i,
    source: 'github',
    title: `u/r${i}`,
    url: `https://github.com/u/r${i}`,
    summary: null,
    similarity,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    stars: 5,
    subreddit: null,
  };
}

function stats(id: number): EstimationStats {
  const createdAt = new Date('2024-01-01T00:00:00Z');
  return {
    fullName: `u/r${id}`,
    createdAt,
    firstReleaseAt: new Date(createdAt.getTime() + 10 * (id + 1) * DAY),
    releaseCount: 1,
    commitCount: 40,
    pushedAt: new Date(createdAt.getTime() + 300 * DAY),
  };
}

function deps(over: Partial<RiskDeps> = {}): RiskDeps {
  const rows = [
    ...Array.from({ length: 30 }, (_, i) => row(i, 0.8)),
    ...Array.from({ length: 5 }, (_, i) => row(100 + i, 0.3)),
  ];
  return {
    provider: wrapEmbedder('bge-small-en-v1.5', (texts) =>
      Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)])),
    ),
    search: ({ limit }) => Promise.resolve(rows.slice(0, limit)),
    getReference: () => Promise.resolve(reference),
    stats: (ids) => Promise.resolve(new Map(ids.map((id) => [id, stats(id)]))),
    corpusEarlyStop: () => Promise.resolve({ quiet: 24, judged: 100 }),
    kloc: (names) => Promise.resolve(names.map(() => 3)),
    now: () => NOW,
    ...over,
  };
}

describe('detectionText', () => {
  it('leaves the README out', () => {
    expect(detectionText(idea)).not.toContain('map of the codebase');
    expect(detectionText(idea)).toContain('Leaderboards');
  });
});

describe('riskForIdea', () => {
  it('detects features and measures similar projects past the cut-off', async () => {
    const res = await riskForIdea({ idea }, deps());
    expect(res.used.capabilities).toEqual(
      expect.arrayContaining(['realtime', 'llm', 'payments', 'database']),
    );
    expect(res.used.capabilities).not.toContain('maps');
    expect(res.used.services).toEqual(['stripe']);
    expect(res.similarProjects).toBe(30);
    expect(res.report.time.releasedSamples).toBe(30);
    expect(res.report.time.daysToFirstRelease?.median).toBeCloseTo(155, 5);
    expect(res.report.cocomo?.kloc.median).toBe(3);
    expect(res.report.components.find((c) => c.id === 'completion')?.level).toBe('low');
    expect(res.notes).toEqual([]);
    expect(() => riskResponseSchema.parse(res)).not.toThrow();
  });

  it("uses the user's corrected lists instead of the detected ones", async () => {
    const res = await riskForIdea({ idea, capabilities: ['auth'], services: [] }, deps());
    expect(res.used).toEqual({ capabilities: ['auth'], services: [] });
    expect(res.detected.services.map((s) => s.id)).toEqual(['stripe']);
    expect(res.report.components.find((c) => c.id === 'scope')?.level).toBe('low');
  });

  it('still answers with keyword risks when the embedding model is down', async () => {
    const res = await riskForIdea(
      { idea },
      deps({
        provider: wrapEmbedder('bge-small-en-v1.5', () => Promise.reject(new Error('down'))),
      }),
    );
    expect(res.similarProjects).toBe(0);
    expect(res.report.time.daysToFirstRelease).toBeNull();
    expect(res.report.components.find((c) => c.id === 'completion')?.level).toBe('unknown');
    expect(res.report.components.find((c) => c.id === 'scope')?.level).toBe('high');
    expect(res.notes[0]).toContain('embedding model');
  });

  it('explains missing data before the corpus is calibrated', async () => {
    const search = vi.fn();
    const res = await riskForIdea(
      { idea },
      deps({
        getReference: () => Promise.resolve({ calibration: null, size: 0, clusters: [] }),
        search,
      }),
    );
    expect(search).not.toHaveBeenCalled();
    expect(res.notes[0]).toContain('still being indexed');
  });

  it('leaves COCOMO out without a GitHub token', async () => {
    const res = await riskForIdea({ idea }, deps({ kloc: null }));
    expect(res.report.cocomo).toBeNull();
    expect(res.notes[0]).toContain('GitHub token');
    expect(res.report.time.releasedSamples).toBeGreaterThanOrEqual(MIN_TIME_SAMPLES);
  });
});

describe('POST /risk', () => {
  const app = buildApp({
    corsOrigin: '*',
    checks: {
      database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
      redis: () => Promise.resolve(),
    },
    corpusStats: () => Promise.reject(new Error('unused')),
    similar: () => Promise.reject(new Error('unused')),
    uniqueness: () => Promise.reject(new Error('unused')),
    trend: () => Promise.reject(new Error('unused')),
    risk: (request) => riskForIdea(request, deps()),
    interview: () => Promise.reject(new Error('unused')),
  });

  it('returns the estimate', async () => {
    const res = await app.inject({ method: 'POST', url: '/risk', payload: { idea } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ used: { services: ['stripe'] } });
  });

  it('rejects unknown capability ids', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/risk',
      payload: { idea, capabilities: ['teleportation'] },
    });
    expect(res.statusCode).toBe(400);
  });
});
