import { describe, expect, it } from 'vitest';
import { checkReadiness } from './readiness';

const db = () => Promise.resolve({ pgvectorVersion: '0.8.7' });

describe('checkReadiness', () => {
  it('is ready without Redis when the in-process queue is used', async () => {
    const r = await checkReadiness({ database: db, redis: null });
    expect(r.status).toBe('ready');
    expect(r.checks.redis).toEqual({
      ok: true,
      detail: 'not used: analyses run in the API process',
    });
  });

  it('reports a configured Redis that does not answer', async () => {
    const r = await checkReadiness({
      database: db,
      redis: () => Promise.reject(new Error('down')),
    });
    expect(r.status).toBe('not_ready');
    expect(r.checks.redis).toEqual({ ok: false, detail: 'down' });
  });
});
