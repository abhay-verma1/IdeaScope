import { readinessResponseSchema, type CorpusStats } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import type { DependencyChecks } from './readiness';

const healthy: DependencyChecks = {
  database: () => Promise.resolve({ pgvectorVersion: '0.8.0' }),
  redis: () => Promise.resolve(),
};

const emptyStats: CorpusStats = {
  totalDocuments: 0,
  canonicalDocuments: 0,
  bySource: [],
  byYear: [],
  lastIngestedAt: null,
  embeddings: [],
};

function appWith(checks: Partial<DependencyChecks> = {}, stats: CorpusStats = emptyStats) {
  return buildApp({
    corsOrigin: 'http://localhost:3000',
    checks: { ...healthy, ...checks },
    corpusStats: () => Promise.resolve(stats),
    similar: () => Promise.reject(new Error('not used in this test')),
    uniqueness: () => Promise.reject(new Error('not used in this test')),
    trend: () => Promise.reject(new Error('not used in this test')),
    risk: () => Promise.reject(new Error('not used in this test')),
    interview: () => Promise.reject(new Error('unused')),
  });
}

describe('GET /corpus/stats', () => {
  it('returns corpus counts', async () => {
    const stats: CorpusStats = {
      totalDocuments: 3,
      canonicalDocuments: 2,
      bySource: [{ source: 'github', count: 3 }],
      byYear: [{ year: 2024, count: 2 }],
      lastIngestedAt: '2026-10-27T10:00:00.000Z',
      embeddings: [{ model: 'nomic-embed-text', count: 2 }],
    };
    const res = await appWith({}, stats).inject({ method: 'GET', url: '/corpus/stats' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(stats);
  });
});

describe('GET /health', () => {
  it('returns 200 without touching dependencies', async () => {
    const app = appWith({
      database: () => Promise.reject(new Error('should not be called')),
    });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });
});

describe('GET /health/ready', () => {
  it('returns 200 when every dependency is healthy', async () => {
    const res = await appWith().inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    const body = readinessResponseSchema.parse(res.json());
    expect(body.status).toBe('ready');
    expect(body.checks.pgvector).toEqual({ ok: true, detail: '0.8.0' });
  });

  it('returns 503 and names the failure when the database is down', async () => {
    const res = await appWith({
      database: () => Promise.reject(new Error('connection refused')),
    }).inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    const body = readinessResponseSchema.parse(res.json());
    expect(body.checks.database).toEqual({ ok: false, detail: 'connection refused' });
    expect(body.checks.pgvector.ok).toBe(false);
    expect(body.checks.redis.ok).toBe(true);
  });

  it('returns 503 when Postgres is up but pgvector is missing', async () => {
    const res = await appWith({
      database: () => Promise.resolve({ pgvectorVersion: null }),
    }).inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    const body = readinessResponseSchema.parse(res.json());
    expect(body.checks.database.ok).toBe(true);
    expect(body.checks.pgvector.ok).toBe(false);
  });
});
