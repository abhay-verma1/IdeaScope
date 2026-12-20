import { describe, expect, it } from 'vitest';
import { handlePing } from './jobs';

describe('handlePing', () => {
  it('echoes the request time and stamps the handled time', () => {
    const now = new Date('2026-10-27T12:00:00.000Z');
    expect(handlePing({ requestedAt: '2026-10-27T11:59:00Z' }, now)).toEqual({
      requestedAt: '2026-10-27T11:59:00Z',
      handledAt: '2026-10-27T12:00:00.000Z',
    });
  });

  it('rejects malformed job data', () => {
    expect(() => handlePing({ requestedAt: 42 })).toThrow();
  });
});
