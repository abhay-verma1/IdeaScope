import { describe, expect, it } from 'vitest';
import { isCorpusSource } from './sources';

describe('isCorpusSource', () => {
  it('accepts known sources', () => {
    expect(isCorpusSource('github')).toBe(true);
    expect(isCorpusSource('reddit')).toBe(true);
  });

  it('rejects unknown or differently-cased sources', () => {
    expect(isCorpusSource('gitlab')).toBe(false);
    expect(isCorpusSource('GitHub')).toBe(false);
  });
});
