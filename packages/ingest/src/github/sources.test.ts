import { describe, expect, it, vi } from 'vitest';
import { fetchSourceTexts } from './sources';

describe('fetchSourceTexts', () => {
  it('downloads raw files at HEAD, skipping missing and oversized ones', async () => {
    const fetchFn = vi.fn((url: string) => {
      if (url.endsWith('missing.ts')) return Promise.resolve(new Response('nope', { status: 404 }));
      if (url.endsWith('big.js')) return Promise.resolve(new Response('x'.repeat(150)));
      return Promise.resolve(new Response(`// ${url}`));
    });
    const out = await fetchSourceTexts('alice/app', ['src/a b.ts', 'missing.ts', 'big.js'], {
      maxBytes: 100,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(out).toEqual([
      {
        path: 'src/a b.ts',
        text: '// https://raw.githubusercontent.com/alice/app/HEAD/src/a%20b.ts',
      },
    ]);
  });

  it('a network error fails the fetch (the job retries)', async () => {
    const fetchFn = () => Promise.reject(new Error('ECONNRESET'));
    await expect(
      fetchSourceTexts('a/b', ['x.ts'], {
        maxBytes: 10,
        fetchFn: fetchFn,
      }),
    ).rejects.toThrow('ECONNRESET');
  });
});
