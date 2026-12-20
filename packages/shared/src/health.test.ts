import { describe, expect, it } from 'vitest';
import { readinessResponseSchema } from './health';
import { pingJobSchema } from './queues';

describe('readinessResponseSchema', () => {
  it('accepts a fully ready payload', () => {
    const payload = {
      status: 'ready',
      checks: {
        database: { ok: true },
        pgvector: { ok: true, detail: '0.8.0' },
        redis: { ok: true },
      },
    };
    expect(readinessResponseSchema.parse(payload)).toEqual(payload);
  });

  it('rejects an unknown status', () => {
    const result = readinessResponseSchema.safeParse({
      status: 'maybe',
      checks: { database: { ok: true }, pgvector: { ok: true }, redis: { ok: true } },
    });
    expect(result.success).toBe(false);
  });
});

describe('pingJobSchema', () => {
  it('requires an ISO datetime', () => {
    expect(pingJobSchema.safeParse({ requestedAt: 'yesterday' }).success).toBe(false);
    expect(pingJobSchema.safeParse({ requestedAt: '2026-10-27T10:00:00Z' }).success).toBe(true);
  });
});
