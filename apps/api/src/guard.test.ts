import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { createRateLimiter, DEFAULT_LIMIT, EXPENSIVE_LIMIT } from './guard';

const SECRET = 'x'.repeat(40);

function app(internalSecret: string | null) {
  return buildApp({
    corsOrigin: '*',
    internalSecret,
    checks: {
      database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
      redis: () => Promise.resolve(),
    },
    corpusStats: () =>
      Promise.resolve({
        totalDocuments: 0,
        canonicalDocuments: 0,
        bySource: [],
        byYear: [],
        lastIngestedAt: null,
        embeddings: [],
      }),
    similar: () => Promise.reject(new Error('unused')),
    uniqueness: () => Promise.reject(new Error('unused')),
    trend: () => Promise.reject(new Error('unused')),
    risk: () => Promise.reject(new Error('unused')),
    interview: () => Promise.reject(new Error('unused')),
  });
}

describe('createRateLimiter', () => {
  it('allows max requests per window, then refuses until the window resets', () => {
    let t = 0;
    const hit = createRateLimiter(() => t);
    const limit = { max: 2, windowMs: 1000 };
    expect(hit('a', limit).allowed).toBe(true);
    expect(hit('a', limit).allowed).toBe(true);
    const third = hit('a', limit);
    expect(third).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(hit('b', limit).allowed).toBe(true); // other visitors are unaffected
    t = 1000;
    expect(hit('a', limit).allowed).toBe(true);
  });

  it('limits are named constants with the expensive routes stricter', () => {
    expect(EXPENSIVE_LIMIT.max).toBeLessThan(DEFAULT_LIMIT.max);
  });
});

describe('private API', () => {
  it('without a secret configured, routes stay open (local development)', async () => {
    const res = await app(null).inject({ method: 'GET', url: '/corpus/stats' });
    expect(res.statusCode).toBe(200);
  });

  it('with a secret, every route but the health checks needs it', async () => {
    const a = app(SECRET);
    expect((await a.inject({ method: 'GET', url: '/corpus/stats' })).statusCode).toBe(401);
    expect(
      (
        await a.inject({
          method: 'GET',
          url: '/corpus/stats',
          headers: { 'x-internal-secret': 'y'.repeat(40) },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await a.inject({
          method: 'GET',
          url: '/corpus/stats',
          headers: { 'x-internal-secret': SECRET },
        })
      ).statusCode,
    ).toBe(200);
    expect((await a.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    expect((await a.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(200);
  });
});

describe('rate limiting', () => {
  it('answers 429 with retry-after once a visitor exceeds the expensive limit', async () => {
    const a = app(SECRET);
    const post = (ip: string) =>
      a.inject({
        method: 'POST',
        url: '/similar',
        headers: { 'x-internal-secret': SECRET, 'x-client-ip': ip },
        payload: {},
      });
    for (let i = 0; i < EXPENSIVE_LIMIT.max; i++) {
      expect((await post('1.1.1.1')).statusCode).toBe(400); // reaches the route (bad body)
    }
    const limited = await post('1.1.1.1');
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await post('2.2.2.2')).statusCode).toBe(400); // a different visitor is fine
  });

  it('ignores x-client-ip without the secret, so it cannot be used to dodge the limit', async () => {
    const a = app(null);
    for (let i = 0; i < EXPENSIVE_LIMIT.max; i++) {
      await a.inject({
        method: 'POST',
        url: '/similar',
        headers: { 'x-client-ip': `9.9.9.${i}` },
        payload: {},
      });
    }
    const res = await a.inject({
      method: 'POST',
      url: '/similar',
      headers: { 'x-client-ip': '8.8.8.8' },
      payload: {},
    });
    expect(res.statusCode).toBe(429);
  });
});
