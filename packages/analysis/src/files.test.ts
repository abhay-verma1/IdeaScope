import { describe, expect, it } from 'vitest';
import { isAnalyzableSourceFile } from './files';

describe('isAnalyzableSourceFile', () => {
  it.each(['src/index.ts', 'src/App.tsx', 'lib/util.mjs', 'server.js', 'src\\win\\path.ts'])(
    'accepts %s',
    (path) => {
      expect(isAnalyzableSourceFile(path)).toBe(true);
    },
  );

  it.each([
    'src/types.d.ts',
    'node_modules/react/index.js',
    'dist/bundle.js',
    'README.md',
    'main.py',
  ])('rejects %s', (path) => {
    expect(isAnalyzableSourceFile(path)).toBe(false);
  });
});
