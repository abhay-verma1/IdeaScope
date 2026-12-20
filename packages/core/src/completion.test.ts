import { describe, expect, it } from 'vitest';
import {
  computeCompletion,
  describeComponent,
  effortComparison,
  EXPECTED_COMPONENT_SHARE,
  extractComponents,
  hygieneIssues,
  isMatureReference,
  layoutSuggestions,
  MIN_REFERENCES,
  topLevelFolders,
  type RepoSnapshot,
  verifyTestsComponent,
} from './completion';

function snap(overrides: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    paths: ['.gitignore', 'README.md', 'src/index.ts'],
    dependencies: [],
    readme: '# App\nSomething',
    homepage: null,
    hasLicense: false,
    commitCount: 10,
    releaseCount: 0,
    treeTruncated: false,
    ...overrides,
  };
}

const has = (s: Partial<RepoSnapshot>, id: string) => extractComponents(snap(s)).has(id);

describe('generic component detection', () => {
  it.each([
    ['tests', { paths: ['src/app.test.ts'] }],
    ['tests', { paths: ['tests/test_api.py'] }],
    ['tests', { paths: ['pkg/__tests__/a.js'] }],
    ['tests', { paths: ['conftest.py'] }],
    ['ci', { paths: ['.github/workflows/ci.yml'] }],
    ['container', { paths: ['backend/Dockerfile'] }],
    ['container', { paths: ['docker-compose.yaml'] }],
    ['deploy_config', { paths: ['vercel.json'] }],
    ['deploy_config', { paths: ['k8s/deployment.yaml'] }],
    ['deployed_demo', { homepage: 'https://my-app.vercel.app' }],
    ['env_template', { paths: ['.env.example'] }],
    ['lint', { paths: ['eslint.config.js'] }],
    ['lint', { dependencies: ['ruff'] }],
    ['types', { paths: ['tsconfig.json'] }],
    ['migrations', { paths: ['prisma/schema.prisma'] }],
    ['migrations', { paths: ['backend/alembic/env.py'] }],
    ['readme_setup', { readme: '# App\n\n## Installation\n\nnpm i' }],
    ['readme_setup', { readme: '## Getting Started\n...' }],
    ['readme_visuals', { readme: 'Look: ![demo](demo.gif)' }],
    ['docs', { paths: ['docs/architecture.md'] }],
    ['license', { paths: ['LICENSE'] }],
    ['license', { hasLicense: true }],
  ] as const)('%s detected from %j', (id, s) => {
    expect(has(s, id)).toBe(true);
  });

  it.each([
    ['tests', { paths: ['src/testimonials.tsx', 'contest.py'] }],
    ['ci', { paths: ['.github/ISSUE_TEMPLATE/bug.md'] }],
    ['deployed_demo', { homepage: '' }],
    ['env_template', { paths: ['.env'] }],
    ['readme_setup', { readme: 'We set up the server' }],
    ['readme_visuals', { readme: null }],
  ] as const)('%s not detected from %j', (id, s) => {
    expect(has(s, id)).toBe(false);
  });
});

describe('dependency components', () => {
  it('groups libraries by role and keeps other domain libraries individually', () => {
    const ids = extractComponents(snap({ dependencies: ['faiss-cpu', 'langchain', 'tiktoken'] }));
    expect(ids.has('role:vector_store')).toBe(true);
    expect(ids.has('role:llm_sdk')).toBe(true);
    expect(ids.has('dep:tiktoken')).toBe(true);
  });

  it('ignores ubiquitous and @types dependencies', () => {
    const ids = extractComponents(snap({ dependencies: ['react', 'numpy', '@types/node'] }));
    expect([...ids].filter((i) => i.startsWith('dep:') || i.startsWith('role:'))).toEqual([]);
  });

  it('describes every kind of component', () => {
    expect(describeComponent('tests').label).toBe('Automated tests');
    expect(describeComponent('role:vector_store').label).toBe('Vector store');
    expect(describeComponent('dep:tiktoken').label).toBe('`tiktoken` library');
  });
});

describe('computeCompletion', () => {
  const ref = (...ids: string[]) => new Set(ids);

  it('expects components most references have, weighted by how many', () => {
    const refs = [ref('tests', 'ci'), ref('tests', 'ci'), ref('tests', 'ci', 'docs'), ref('tests')];
    const r = computeCompletion(new Set(['tests']), refs);

    expect(r.expected.map((c) => [c.id, c.share])).toEqual([
      ['tests', 1],
      ['ci', 0.75],
    ]);
    expect(r.completion).toBeCloseTo(1 / 1.75, 12);
    expect(r.missing.map((c) => c.id)).toEqual(['ci']);
    expect(r.missing[0]).toMatchObject({ count: 3, has: false });
  });

  it('is 1 when every expected component is present and 0 when none is', () => {
    const refs = Array.from({ length: 6 }, () => ref('tests', 'ci'));
    expect(computeCompletion(new Set(['tests', 'ci', 'extra']), refs).completion).toBe(1);
    expect(computeCompletion(new Set(), refs).completion).toBe(0);
  });

  it('includes a component at exactly the cut-off share', () => {
    const refs = [ref('ci'), ref('ci'), ref(), ref()];
    expect(EXPECTED_COMPONENT_SHARE).toBe(0.5);
    expect(computeCompletion(new Set(), refs).expected.map((c) => c.id)).toEqual(['ci']);
  });

  it('returns null completion when references share nothing, or there are none', () => {
    expect(computeCompletion(new Set(['x']), [ref('a'), ref('b'), ref('c')]).completion).toBeNull();
    const none = computeCompletion(new Set(['x']), []);
    expect(none).toMatchObject({ completion: null, references: 0, confidence: 'low' });
  });

  it('flags low confidence below the minimum number of references', () => {
    const few = Array.from({ length: MIN_REFERENCES - 1 }, () => ref('tests'));
    expect(computeCompletion(new Set(), few).confidence).toBe('low');
    expect(computeCompletion(new Set(), [...few, ref('tests')]).confidence).toBe('normal');
  });
});

describe('isMatureReference', () => {
  it('needs 30+ commits and one sign of being carried through', () => {
    expect(isMatureReference(snap({ commitCount: 50, releaseCount: 1 }))).toBe(true);
    expect(isMatureReference(snap({ commitCount: 50, paths: ['.github/workflows/ci.yml'] }))).toBe(
      true,
    );
    expect(isMatureReference(snap({ commitCount: 50 }))).toBe(false);
    expect(isMatureReference(snap({ commitCount: 10, releaseCount: 3 }))).toBe(false);
    expect(isMatureReference(snap({ commitCount: null, releaseCount: 3 }))).toBe(false);
  });
});

describe('effortComparison', () => {
  it('reports the reference median alongside the repo commit count', () => {
    expect(effortComparison(45, [100, 30, 200])).toEqual({ commits: 45, referenceMedian: 100 });
    expect(effortComparison(45, [10, 20, 30, 40])).toEqual({ commits: 45, referenceMedian: 25 });
    expect(effortComparison(null, [])).toEqual({ commits: null, referenceMedian: null });
  });
});

describe('layout', () => {
  it('lists non-hidden top-level folders', () => {
    expect(
      [...topLevelFolders(['src/a.ts', '.github/x.yml', 'README.md', 'tests/t.py'])].sort(),
    ).toEqual(['src', 'tests']);
  });

  it('suggests folders most references have and the repo lacks', () => {
    const refs = [
      ['src/a', 'tests/b', 'docs/c'],
      ['src/a', 'tests/b'],
      ['src/a', 'tests/b'],
      ['lib/a'],
      ['src/a'],
    ];
    expect(layoutSuggestions(['app/main.py'], refs)).toEqual([
      { folder: 'src', count: 4, references: 5 },
      { folder: 'tests', count: 3, references: 5 },
    ]);
    expect(layoutSuggestions(['src/x', 'tests/y'], refs)).toEqual([]);
    expect(layoutSuggestions(['src/x'], [])).toEqual([]);
  });
});

describe('hygieneIssues', () => {
  it('finds committed secrets, dependencies and junk files', () => {
    const issues = hygieneIssues(
      snap({ paths: ['.env', 'node_modules/x/index.js', 'src/__pycache__/a.pyc', 'README.md'] }),
    );
    expect(issues.map((i) => i.id)).toEqual([
      'committed_env',
      'committed_dependencies',
      'no_gitignore',
      'os_or_cache_files',
    ]);
    expect(issues[0]!.paths).toEqual(['.env']);
  });

  it('does not flag a template like .env.example', () => {
    expect(hygieneIssues(snap({ paths: ['.gitignore', '.env.example'] }))).toEqual([]);
  });

  it('flags a missing README', () => {
    expect(hygieneIssues(snap({ readme: null })).map((i) => i.id)).toEqual(['no_readme']);
  });
});

describe('verifyTestsComponent', () => {
  const ids = new Set(['tests', 'ci']);
  it.each([
    [null, true, false],
    [0, false, true],
    [3, true, false],
  ] as const)('test cases %s -> keeps tests: %s', (cases, keeps, downgraded) => {
    const r = verifyTestsComponent(ids, cases);
    expect(r.components.has('tests')).toBe(keeps);
    expect(r.downgraded).toBe(downgraded);
    expect(r.components.has('ci')).toBe(true);
  });

  it('does nothing when the repo had no tests to begin with', () => {
    expect(verifyTestsComponent(new Set(['ci']), 0).downgraded).toBe(false);
  });
});
