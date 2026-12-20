import { BYTES_PER_LINE } from '@ideascope/core';
import { describe, expect, it, vi } from 'vitest';
import { loadKlocSamples, MAX_LANGUAGE_FETCHES, type LanguageDeps } from './languages';

const kb = (lines: number) => ({ TypeScript: lines * BYTES_PER_LINE });

function deps(over: Partial<LanguageDeps> = {}): LanguageDeps {
  return {
    cached: vi.fn(() => Promise.resolve(new Map())),
    fetch: vi.fn(() => Promise.resolve(kb(1000))),
    save: vi.fn(() => Promise.resolve()),
    now: () => Date.parse('2026-10-28T00:00:00Z'),
    ...over,
  };
}

describe('loadKlocSamples', () => {
  it('uses the cache, fetches the rest and saves what it fetched', async () => {
    const d = deps({ cached: vi.fn(() => Promise.resolve(new Map([['a/one', kb(2000)]]))) });
    const r = await loadKlocSamples(['A/One', 'b/two'], d);
    expect(r.kloc.map((k) => Math.round(k))).toEqual([2, 1]);
    expect(r.fetched).toBe(1);
    expect(d.fetch).toHaveBeenCalledWith('b/two');
    expect(d.save).toHaveBeenCalledWith('b/two', kb(1000));
  });

  it('skips repos that are gone or fail, without failing the estimate', async () => {
    let call = 0;
    const d = deps({
      fetch: vi.fn(() => {
        call++;
        if (call === 1) return Promise.resolve(null);
        if (call === 2) return Promise.reject(new Error('502'));
        return Promise.resolve(kb(3000));
      }),
    });
    const r = await loadKlocSamples(['a/gone', 'a/broken', 'a/ok'], d);
    expect(r.kloc.map((k) => Math.round(k))).toEqual([3]);
    expect(r.failed).toBe(1);
  });

  it('caps GitHub calls per estimate', async () => {
    const d = deps();
    const names = Array.from({ length: MAX_LANGUAGE_FETCHES + 5 }, (_, i) => `o/r${i}`);
    const r = await loadKlocSamples(names, d);
    expect(d.fetch).toHaveBeenCalledTimes(MAX_LANGUAGE_FETCHES);
    expect(r.kloc).toHaveLength(MAX_LANGUAGE_FETCHES);
  });
});
