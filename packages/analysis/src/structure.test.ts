import { Project } from 'ts-morph';
import { describe, expect, it } from 'vitest';
import {
  analyzeSources,
  COMPLEXITY_THRESHOLD,
  countCodeLines,
  cyclomaticComplexity,
  importCycles,
  isTestPath,
} from './structure';

function complexityOf(code: string): number {
  const file = new Project({ useInMemoryFileSystem: true }).createSourceFile('/a.ts', code);
  const fn = file.getFunctions()[0];
  if (!fn) throw new Error('no function');
  return cyclomaticComplexity(fn);
}

describe('cyclomaticComplexity', () => {
  it.each([
    ['function f() { return 1; }', 1],
    ['function f(a) { if (a) return 1; return 2; }', 2],
    ['function f(a, b) { if (a && b) return 1; else if (a || b) return 2; return 3; }', 5],
    ['function f(a) { return a ? 1 : a ?? 2; }', 3],
    ['function f(xs) { for (const x of xs) { while (x) {} } }', 3],
    ['function f(k) { switch (k) { case 1: case 2: return 1; default: return 0; } }', 3],
    ['function f() { try { g(); } catch { h(); } }', 2],
    ['function f() { const g = (a) => (a ? 1 : 2); return g; }', 1],
  ])('%s -> %i', (code, expected) => {
    expect(complexityOf(code)).toBe(expected);
  });
});

describe('countCodeLines', () => {
  it('skips blank and comment-only lines', () => {
    const text = [
      '// header',
      '',
      '/*',
      ' * doc',
      ' */',
      'const a = 1; // trailing',
      '/** one */',
      'f();',
    ].join('\n');
    expect(countCodeLines(text)).toBe(2);
  });

  it('an empty file has no code', () => {
    expect(countCodeLines('')).toBe(0);
  });
});

describe('isTestPath', () => {
  it.each([
    ['src/a.test.ts', true],
    ['src/a.spec.tsx', true],
    ['tests/helpers.ts', true],
    ['src/__tests__/x.js', true],
    ['src/testing.ts', false],
    ['src/latest.ts', false],
  ])('%s -> %s', (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });
});

describe('importCycles', () => {
  it('finds loops of two or more files and ignores self-free chains', () => {
    const graph = new Map([
      ['a', new Set(['b'])],
      ['b', new Set(['c'])],
      ['c', new Set(['a'])],
      ['d', new Set(['a'])],
      ['e', new Set<string>()],
    ]);
    expect(importCycles(graph)).toEqual([['a', 'b', 'c']]);
  });

  it('an empty graph has no cycles', () => {
    expect(importCycles(new Map())).toEqual([]);
  });
});

describe('analyzeSources', () => {
  const sources = [
    {
      path: 'src/index.ts',
      text: "import { util } from './util.js';\nimport './views';\nexport const run = (x: any) => util(x);\n",
    },
    {
      path: 'src/util.ts',
      text: "import { run } from './index';\nexport function util(x: number) {\n  if (x > 1 && x < 5) return run;\n  return null;\n}\n",
    },
    { path: 'src/views/index.tsx', text: 'export const View = () => <div>hi</div>;\n' },
    {
      path: 'src/util.test.ts',
      text: [
        "import { util } from './util';",
        "describe('util', () => {",
        "  it('works', () => { expect(util(2)).toBe(null); expect(1).toBe(1); });",
        "  it.each([1, 2])('case %i', (n) => { expect(util(n)).toBeDefined(); });",
        '  test(`template`, () => {});',
        '});',
      ].join('\n'),
    },
    { path: 'node_modules/x/index.js', text: 'module.exports = 1;' },
    { path: 'README.md', text: '# hi' },
  ];

  it('extracts size, complexity, the module graph, tests and any', () => {
    const s = analyzeSources(sources);
    expect(s.files).toBe(4);
    expect(s.tsFiles).toBe(4);
    expect(s.tests).toEqual({ files: 1, cases: 3, assertions: 3 });
    expect(s.explicitAny).toBe(1);
    expect(s.modules.internalImports).toBe(4);
    expect(s.modules.cycles).toBe(1);
    expect(s.modules.filesInCycles).toBe(2);
    expect(s.modules.mostImported).toEqual({ path: 'src/util.ts', importedBy: 2 });
    expect(s.complexity.worst).toMatchObject({ name: 'util', complexity: 3 });
    expect(s.complexity.overThreshold).toBe(0);
  });

  it('flags functions above the complexity threshold', () => {
    const branches = Array.from(
      { length: COMPLEXITY_THRESHOLD + 1 },
      (_, i) => `if (x === ${i}) return ${i};`,
    );
    const s = analyzeSources([{ path: 'a.js', text: `function big(x) { ${branches.join(' ')} }` }]);
    expect(s.complexity.max).toBe(COMPLEXITY_THRESHOLD + 2);
    expect(s.complexity.overThreshold).toBe(1);
    expect(s.jsFiles).toBe(1);
  });

  it('a placeholder test file has no test cases', () => {
    const s = analyzeSources([{ path: 'tests/app.test.js', text: '// TODO: add tests\n' }]);
    expect(s.tests).toEqual({ files: 1, cases: 0, assertions: 0 });
  });

  it('nothing to analyse gives zeros, not errors', () => {
    const s = analyzeSources([]);
    expect(s).toMatchObject({ files: 0, functions: 0, codeLines: 0 });
    expect(s.complexity).toMatchObject({ mean: 0, p90: 0, max: 0, worst: null });
    expect(s.modules.mostImported).toBeNull();
  });

  it('tolerates syntax errors', () => {
    expect(() => analyzeSources([{ path: 'broken.ts', text: 'function ( {' }])).not.toThrow();
  });
});
