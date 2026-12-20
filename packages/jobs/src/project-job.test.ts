import { buildCalibration, REFERENCE_COUNT, type RepoSnapshot } from '@ideascope/core';
import type { SimilarDocumentRow } from '@ideascope/db';
import { projectAnalysisResultSchema } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import {
  MAX_REFERENCE_FETCHES,
  RepoUnavailableError,
  runProjectAnalysis,
  type AnalysedStructure,
  type ProjectAnalysisDeps,
} from './project-job';

const idea = {
  title: 'Chat with PDFs',
  description: 'Upload PDFs and ask questions about them with citations.',
  features: [],
  techStack: [],
};

function snap(overrides: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    paths: ['.gitignore', 'README.md', 'app.py'],
    dependencies: ['streamlit', 'langchain'],
    readme: '# PDF chat',
    homepage: null,
    hasLicense: false,
    commitCount: 12,
    releaseCount: 0,
    treeTruncated: false,
    ...overrides,
  };
}

/** A finished reference: 50 commits, tests + CI, a vector store and a PDF parser. */
const mature = snap({
  paths: ['.gitignore', 'README.md', 'src/app.py', 'tests/test_app.py', '.github/workflows/ci.yml'],
  dependencies: ['streamlit', 'langchain', 'faiss-cpu', 'pypdf'],
  commitCount: 50,
});

function row(i: number, similarity = 0.9 - i * 0.001): SimilarDocumentRow {
  return {
    documentId: i,
    source: 'github',
    title: `ref/repo${i}`,
    url: `https://github.com/ref/repo${i}`,
    summary: null,
    similarity,
    createdAt: new Date('2025-01-01Z'),
    stars: 10,
    subreddit: null,
  };
}

function harness(opts: {
  user?: RepoSnapshot | null;
  neighbours?: SimilarDocumentRow[];
  commits?: (id: number) => number | null;
  refSnapshot?: (name: string) => RepoSnapshot | null;
  cached?: Map<string, RepoSnapshot>;
  structure?: AnalysedStructure | null;
}) {
  const fetched: string[] = [];
  const saved: string[] = [];
  const klocNames: string[] = [];
  const deps: ProjectAnalysisDeps = {
    fetchSnapshot: (name) => {
      fetched.push(name);
      if (name === 'alice/pdf-chat')
        return Promise.resolve(opts.user === undefined ? snap() : opts.user);
      return Promise.resolve(opts.refSnapshot ? opts.refSnapshot(name) : mature);
    },
    cachedSnapshots: (names) =>
      Promise.resolve(new Map([...(opts.cached ?? [])].filter(([n]) => names.includes(n)))),
    saveSnapshot: (name) => {
      saved.push(name);
      return Promise.resolve();
    },
    maxInputChars: 2000,
    model: 'test-model',
    embedIdea: () => Promise.resolve([1, 0]),
    nearest: (_v, limit) =>
      Promise.resolve(
        (opts.neighbours ?? Array.from({ length: 20 }, (_, i) => row(i + 1))).slice(0, limit),
      ),
    repoStats: (ids) =>
      Promise.resolve(
        new Map(ids.map((id) => [id, { commitCount: opts.commits ? opts.commits(id) : 50 }])),
      ),
    calibration: () =>
      Promise.resolve(
        buildCalibration(
          Array.from({ length: 100 }, (_, i) => ({
            top1: 0.5 + i / 400,
            meanTopK: 0.45 + i / 400,
          })),
        ),
      ),
    estimationStats: (ids) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            {
              fullName: `ref/repo${id}`,
              createdAt: new Date('2024-01-01Z'),
              firstReleaseAt: new Date(Date.parse('2024-01-01Z') + id * 7 * DAY),
              releaseCount: 1,
              commitCount: 50,
              pushedAt: new Date('2025-01-01Z'),
            },
          ]),
        ),
      ),
    corpusEarlyStop: () => Promise.resolve({ quiet: 24, judged: 100 }),
    kloc: (names) => {
      klocNames.push(...names);
      return Promise.resolve(names.map(() => 4));
    },
    now: () => Date.now(),
    log: () => {},
    structure: () => Promise.resolve(opts.structure === undefined ? null : opts.structure),
  };
  return { deps, fetched, saved, klocNames };
}

const DAY = 24 * 60 * 60 * 1000;
const input = { idea, repoFullName: 'alice/pdf-chat' };

describe('ideas marked without a repo', () => {
  it('reports uniqueness, risk and interview value without touching GitHub', async () => {
    const { deps, fetched } = harness({});
    const result = await runProjectAnalysis({ idea, repoFullName: null }, deps);
    expect(fetched).toEqual([]);
    expect(projectAnalysisResultSchema.safeParse(result).success).toBe(true);
    expect(result).toMatchObject({
      repo: null,
      completion: null,
      effort: null,
      references: [],
      structure: null,
    });
    expect(result.uniqueness.score).not.toBeNull();
    expect(result.estimate?.similarProjects).toBeGreaterThan(0);
    expect(result.interview?.potential).toBe(true);
  });
});

describe('structure (M9)', () => {
  const structure = (cases: number): AnalysedStructure => ({
    files: 3,
    tsFiles: 0,
    jsFiles: 3,
    codeLines: 120,
    functions: 10,
    complexity: { mean: 2, p90: 4, max: 6, overThreshold: 0, worst: null },
    modules: { internalImports: 2, cycles: 0, filesInCycles: 0, mostImported: null },
    tests: { files: 1, cases, assertions: cases * 2 },
    explicitAny: 0,
    truncated: false,
  });
  const withTests = snap({ paths: ['README.md', 'app.js', 'tests/app.test.js'] });

  it('a test file without test cases does not count as tests', async () => {
    const { deps } = harness({ user: withTests, structure: structure(0) });
    const result = await runProjectAnalysis(input, deps);
    expect(result.structure?.testsDowngraded).toBe(true);
    expect(result.completion!.missing.map((c) => c.id)).toContain('tests');
  });

  it('real test cases keep it', async () => {
    const { deps } = harness({ user: withTests, structure: structure(4) });
    const result = await runProjectAnalysis(input, deps);
    expect(result.structure?.testsDowngraded).toBe(false);
    expect(result.completion!.missing.map((c) => c.id)).not.toContain('tests');
  });

  it('non-JS/TS repos have no structure', async () => {
    const { deps } = harness({});
    expect((await runProjectAnalysis(input, deps)).structure).toBeNull();
  });
});

describe('estimate (M7)', () => {
  it("adds risk, time and cost, using the repo's dependencies as evidence", async () => {
    const { deps, klocNames } = harness({});
    const { estimate } = await runProjectAnalysis(input, deps);
    expect(estimate).toBeDefined();
    expect(estimate!.detected.capabilities.find((c) => c.id === 'llm')?.evidence).toContain(
      'package:langchain',
    );
    expect(estimate!.similarProjects).toBe(20);
    expect(estimate!.report.time.daysToFirstRelease?.median).toBeCloseTo(10.5 * 7, 5);
    expect(estimate!.report.cocomo?.kloc.median).toBe(4);
    expect(klocNames).toHaveLength(15);
  });

  it('adds interview value with completion included', async () => {
    const { deps } = harness({});
    const { interview, completion } = await runProjectAnalysis(input, deps);
    expect(interview?.potential).toBe(false);
    expect(interview?.subScores.find((s) => s.id === 'completion')?.value).toBe(
      Math.round((completion!.value ?? 0) * 100),
    );
    expect(interview?.questions[0]?.question).toContain('ref/repo1');
  });

  it('notes missing data before the corpus is calibrated', async () => {
    const { deps } = harness({});
    const { estimate } = await runProjectAnalysis(input, {
      ...deps,
      calibration: () => Promise.resolve(null),
    });
    expect(estimate!.similarProjects).toBe(0);
    expect(estimate!.notes[0]).toContain('still being indexed');
  });
});

describe('runProjectAnalysis', () => {
  it('compares the repo with mature references and reports what is missing', async () => {
    const { deps } = harness({});
    const result = await runProjectAnalysis(input, deps);

    expect(projectAnalysisResultSchema.safeParse(result).success).toBe(true);
    expect(result.references).toHaveLength(REFERENCE_COUNT);
    expect(result.completion!.confidence).toBe('normal');
    const missing = result.completion!.missing.map((c) => c.id);
    expect(missing).toEqual(
      expect.arrayContaining(['tests', 'ci', 'role:vector_store', 'role:document_parsing']),
    );
    // The user already has what every reference has in common with it.
    expect(missing).not.toContain('role:llm_sdk');
    expect(result.completion!.value).toBeGreaterThan(0);
    expect(result.completion!.value).toBeLessThan(1);
    expect(result.effort).toEqual({ commits: 12, referenceMedian: 50 });
    expect(result.layout.map((l) => l.folder)).toEqual(['src', 'tests']);
    expect(result.uniqueness.score).not.toBeNull();
  });

  it("leaves the user's own repo out of the references", async () => {
    const neighbours = [
      { ...row(1), url: 'https://github.com/Alice/PDF-Chat' },
      ...Array.from({ length: 10 }, (_, i) => row(i + 2)),
    ];
    const { deps } = harness({ neighbours });
    const result = await runProjectAnalysis(input, deps);
    expect(result.references.map((r) => r.fullName)).not.toContain('alice/pdf-chat');
  });

  it('skips candidates with too few commits without calling GitHub for them', async () => {
    const { deps, fetched } = harness({ commits: (id) => (id % 2 === 0 ? 5 : 50) });
    await runProjectAnalysis(input, deps);
    const evenFetched = fetched.filter(
      (n) => /repo\d+$/.test(n) && Number(n.match(/\d+$/)![0]) % 2 === 0,
    );
    expect(evenFetched).toEqual([]);
  });

  it('uses cached snapshots before calling GitHub', async () => {
    const cached = new Map(
      Array.from({ length: 20 }, (_, i) => [`ref/repo${i + 1}`, mature] as [string, RepoSnapshot]),
    );
    const { deps, fetched } = harness({ cached });
    await runProjectAnalysis(input, deps);
    expect(fetched).toEqual(['alice/pdf-chat']);
  });

  it('caps GitHub fetches and reports low confidence when few references qualify', async () => {
    const { deps, fetched } = harness({
      neighbours: Array.from({ length: 60 }, (_, i) => row(i + 1)),
      refSnapshot: () => snap({ commitCount: 50 }), // not mature: no release/CI/tests/demo
    });
    const result = await runProjectAnalysis(input, deps);
    expect(fetched.length - 1).toBe(MAX_REFERENCE_FETCHES);
    expect(result.references).toEqual([]);
    expect(result.completion).toMatchObject({ value: null, confidence: 'low' });
  });

  it('fails clearly when the repo is missing or private', async () => {
    const { deps } = harness({ user: null });
    await expect(runProjectAnalysis(input, deps)).rejects.toBeInstanceOf(RepoUnavailableError);
  });

  it('flags hygiene problems in the user repo', async () => {
    const { deps } = harness({ user: snap({ paths: ['.env', 'app.py'] }) });
    const result = await runProjectAnalysis(input, deps);
    expect(result.hygiene.map((h) => h.id)).toEqual(['committed_env', 'no_gitignore']);
  });
});
