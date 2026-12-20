import { describe, expect, it } from 'vitest';
import { MAX_SOURCE_FILES, MAX_TEST_FILES, selectSourcePaths } from './select';

describe('selectSourcePaths', () => {
  it('keeps JS/TS source, shallow paths first', () => {
    const r = selectSourcePaths([
      'src/deep/a.ts',
      'README.md',
      'index.js',
      'src/b.ts',
      'dist/x.js',
    ]);
    expect(r).toEqual({ paths: ['index.js', 'src/b.ts', 'src/deep/a.ts'], truncated: false });
  });

  it('caps test files and the total', () => {
    const code = Array.from({ length: 300 }, (_, i) => `src/m${String(i).padStart(3, '0')}.ts`);
    const tests = Array.from({ length: 100 }, (_, i) => `tests/t${i}.test.ts`);
    const r = selectSourcePaths([...tests, ...code]);
    expect(r.paths).toHaveLength(MAX_SOURCE_FILES);
    expect(r.paths.filter((p) => p.startsWith('tests/'))).toHaveLength(MAX_TEST_FILES);
    expect(r.truncated).toBe(true);
  });

  it('no source files gives an empty list', () => {
    expect(selectSourcePaths(['main.py'])).toEqual({ paths: [], truncated: false });
  });
});
