import { describe, expect, it } from 'vitest';
import {
  assessCompletion,
  assessDataAvailability,
  assessDeployment,
  assessScope,
  assessThirdParty,
  buildRiskReport,
  BYTES_PER_LINE,
  cocomoOrganic,
  cocomoReferences,
  codeKloc,
  containsTerm,
  COCOMO_REFERENCES,
  deploymentPieces,
  detectFeatures,
  earlyStopRate,
  estimateCocomo,
  estimateCosts,
  estimateTime,
  estimatePace,
  BURST_MAX_WEEKS,
  estimationThreshold,
  SAME_KIND_THRESHOLDS,
  toEstimationNeighbours,
  highestRisks,
  MIN_COMPLETION_SAMPLES,
  MIN_KLOC_SAMPLES,
  MIN_TIME_SAMPLES,
  type EstimationNeighbour,
  type RiskComponent,
} from './estimation';
import { CAPABILITIES, CAPABILITY_IDS, SERVICE_IDS, SERVICES } from './estimation-catalogue';
import { buildCalibration } from './uniqueness';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-10-28T00:00:00Z');

function repo(over: Partial<EstimationNeighbour> & { ageDays?: number } = {}): EstimationNeighbour {
  const createdAt = new Date(NOW.getTime() - (over.ageDays ?? 400) * DAY);
  return {
    fullName: 'a/b',
    url: 'https://github.com/a/b',
    similarity: 0.85,
    createdAt,
    firstReleaseAt: null,
    releaseCount: 0,
    commitCount: 50,
    pushedAt: new Date(createdAt.getTime() + 200 * DAY),
    ...over,
  };
}

describe('catalogue', () => {
  it('every implied capability exists', () => {
    for (const id of SERVICE_IDS) {
      const implied = (SERVICES[id] as { implies?: string }).implies;
      if (implied) expect(CAPABILITY_IDS).toContain(implied);
    }
  });

  it('terms are lower case, so matching against lower-cased text works', () => {
    for (const id of CAPABILITY_IDS) {
      for (const t of CAPABILITIES[id].terms) expect(t).toBe(t.toLowerCase());
    }
    for (const id of SERVICE_IDS) {
      for (const t of SERVICES[id].terms) expect(t).toBe(t.toLowerCase());
    }
  });
});

describe('containsTerm', () => {
  it.each([
    ['a rag app', 'rag', true],
    ['cloud storage', 'rag', false],
    ['real-time sync', 'real-time', true],
    ['socket.io server', 'socket.io', true],
    ['mapping tool', 'map', false],
    ['map, then filter', 'map', true],
  ])('%s / %s -> %s', (text, term, expected) => {
    expect(containsTerm(text, term)).toBe(expected);
  });
});

describe('detectFeatures', () => {
  it('finds capabilities and services from words, with evidence', () => {
    const f = detectFeatures(
      'A RAG chatbot over uploaded PDFs using OpenAI, with Stripe subscriptions',
    );
    const caps = f.capabilities.map((c) => c.id);
    expect(caps).toEqual(expect.arrayContaining(['llm', 'file_upload', 'payments']));
    expect(f.services.map((s) => s.id)).toEqual(['openai', 'stripe']);
    expect(f.capabilities.find((c) => c.id === 'payments')?.evidence).toEqual(
      expect.arrayContaining(['subscriptions', 'via Stripe']),
    );
  });

  it('adds evidence from repo dependencies', () => {
    const f = detectFeatures('a small tool', ['socket.io', '@anthropic-ai/sdk', 'left-pad']);
    expect(f.capabilities.map((c) => c.id)).toEqual(expect.arrayContaining(['realtime', 'llm']));
    expect(f.services.map((s) => s.id)).toEqual(['anthropic']);
    expect(f.capabilities.find((c) => c.id === 'realtime')?.evidence).toEqual([
      'package:socket.io',
    ]);
  });

  it('empty text detects nothing', () => {
    expect(detectFeatures('')).toEqual({ capabilities: [], services: [], mentionsDataset: false });
  });

  it('notices a named dataset', () => {
    expect(detectFeatures('train a classifier on a Kaggle dataset').mentionsDataset).toBe(true);
  });
});

describe('assessScope', () => {
  it.each([
    [[], 'low'],
    [['auth', 'file_upload'], 'low'],
    [['auth', 'payments'], 'medium'],
    [['payments', 'realtime', 'llm'], 'high'],
    [['database'], 'low'],
  ] as const)('%j -> %s', (caps, level) => {
    expect(assessScope(caps).level).toBe(level);
  });

  it('names the heavy capabilities', () => {
    expect(assessScope(['payments', 'auth']).summary).toContain('including payments');
  });
});

describe('assessThirdParty', () => {
  it.each([
    [[], 'low'],
    [['github_api'], 'low'],
    [['github_api', 'email', 'firebase'], 'medium'],
    [['anthropic'], 'medium'],
    [['x_api'], 'high'],
    [['reddit_api', 'github_api'], 'high'],
  ] as const)('%j -> %s', (services, level) => {
    expect(assessThirdParty(services).level).toBe(level);
  });
});

describe('deployment', () => {
  it('a plain idea is one frontend', () => {
    expect(deploymentPieces([], [])).toEqual(['frontend']);
  });

  it('any external API needs a server to hold the key', () => {
    expect(deploymentPieces([], ['openai'])).toEqual(['frontend', 'api']);
  });

  it('a mobile-only app has no web frontend', () => {
    expect(deploymentPieces(['mobile'], [])).toEqual(['app_store']);
  });

  it.each([
    [['frontend'], 'low'],
    [['frontend', 'api', 'database'], 'medium'],
    [['frontend', 'api', 'database', 'cache_queue', 'worker'], 'high'],
    [['frontend', 'gpu'], 'high'],
  ] as const)('%j -> %s', (pieces, level) => {
    expect(assessDeployment(pieces).level).toBe(level);
  });
});

describe('assessDataAvailability', () => {
  it.each([
    [[], false, 'low'],
    [['recommendations'], false, 'medium'],
    [['ml_training'], true, 'medium'],
    [['ml_training'], false, 'high'],
    [['scraping', 'recommendations'], false, 'high'],
  ] as const)('%j dataset=%s -> %s', (caps, dataset, level) => {
    expect(assessDataAvailability(caps, dataset).level).toBe(level);
  });
});

describe('completion risk', () => {
  const quiet = (ageDays = 400) =>
    repo({
      ageDays,
      commitCount: 4,
      pushedAt: new Date(NOW.getTime() - (ageDays - 3) * DAY),
    });

  it('counts only repos old enough to judge', () => {
    const rate = earlyStopRate([quiet(), quiet(10), repo(), repo({ commitCount: null })], NOW);
    expect(rate).toEqual({ quiet: 1, judged: 2 });
  });

  it('a repo with few commits but later pushes did not go quiet', () => {
    expect(earlyStopRate([repo({ commitCount: 5 })], NOW)).toEqual({ quiet: 0, judged: 1 });
  });

  it.each([
    [{ quiet: 10, judged: 20 }, 'high'],
    [{ quiet: 5, judged: 20 }, 'medium'],
    [{ quiet: 2, judged: 20 }, 'low'],
  ] as const)('%j against a 24%% base -> %s', (similar, level) => {
    expect(assessCompletion(similar, { quiet: 24, judged: 100 }).level).toBe(level);
  });

  it('is unknown with too few samples or no corpus rate', () => {
    const few = { quiet: 1, judged: MIN_COMPLETION_SAMPLES - 1 };
    expect(assessCompletion(few, { quiet: 24, judged: 100 }).level).toBe('unknown');
    expect(assessCompletion({ quiet: 5, judged: 30 }, null).level).toBe('unknown');
    expect(assessCompletion({ quiet: 5, judged: 30 }, { quiet: 0, judged: 0 }).level).toBe(
      'unknown',
    );
  });

  it('a zero corpus rate does not divide by zero', () => {
    expect(assessCompletion({ quiet: 0, judged: 30 }, { quiet: 0, judged: 100 }).level).toBe(
      'medium',
    );
    expect(assessCompletion({ quiet: 3, judged: 30 }, { quiet: 0, judged: 100 }).level).toBe(
      'high',
    );
  });
});

describe('highestRisks', () => {
  const c = (id: RiskComponent['id'], level: RiskComponent['level']): RiskComponent => ({
    id,
    label: id,
    level,
    summary: '',
    evidence: [],
  });

  it('returns every component at the top level', () => {
    expect(
      highestRisks([c('scope', 'high'), c('data', 'medium'), c('deployment', 'high')]),
    ).toEqual(['scope', 'deployment']);
  });

  it('highlights nothing when everything is low or unknown', () => {
    expect(highestRisks([c('scope', 'low'), c('completion', 'unknown')])).toEqual([]);
    expect(highestRisks([])).toEqual([]);
  });
});

describe('estimateTime', () => {
  const released = (days: number, commits = 50) => {
    const r = repo({ releaseCount: 1, commitCount: commits });
    return { ...r, firstReleaseAt: new Date(r.createdAt.getTime() + days * DAY) };
  };

  it('reports the quartiles of days to first release', () => {
    const t = estimateTime([10, 20, 30, 40, 50, 60, 70, 80, 90].map((d) => released(d)));
    expect(t.releasedSamples).toBe(9);
    expect(t.daysToFirstRelease).toEqual({ p25: 30, median: 50, p75: 70 });
  });

  it('drops instant releases (templates)', () => {
    const t = estimateTime(Array.from({ length: MIN_TIME_SAMPLES }, () => released(1)));
    expect(t.releasedSamples).toBe(0);
    expect(t.daysToFirstRelease).toBeNull();
  });

  it('gives no range below the minimum sample size', () => {
    const t = estimateTime(Array.from({ length: MIN_TIME_SAMPLES - 1 }, () => released(30)));
    expect(t.daysToFirstRelease).toBeNull();
    expect(t.explanation[0]).toContain(`at least ${MIN_TIME_SAMPLES}`);
  });

  it('effort counts only finished projects (30+ commits and a release)', () => {
    const t = estimateTime([
      ...Array.from({ length: MIN_TIME_SAMPLES }, () => released(30, 100)),
      released(30, 10),
      repo({ commitCount: 500 }),
    ]);
    expect(t.finishedSamples).toBe(MIN_TIME_SAMPLES);
    expect(t.commits?.median).toBe(100);
  });

  it('handles no neighbours', () => {
    const t = estimateTime([]);
    expect(t.daysToFirstRelease).toBeNull();
    expect(t.commits).toBeNull();
  });
});

describe('COCOMO', () => {
  it('matches the textbook numbers for 3 KLOC', () => {
    const r = cocomoOrganic(3);
    expect(r.effortPersonMonths).toBeCloseTo(2.4 * 3 ** 1.05, 10);
    expect(r.effortPersonMonths).toBeCloseTo(7.6, 1);
    expect(r.scheduleMonths).toBeCloseTo(5.4, 1);
  });

  it('zero code is zero effort, negative input is an error', () => {
    expect(cocomoOrganic(0)).toEqual({ effortPersonMonths: 0, scheduleMonths: 0 });
    expect(() => cocomoOrganic(-1)).toThrow(RangeError);
    expect(() => cocomoOrganic(Number.NaN)).toThrow(RangeError);
  });

  it('counts code languages only', () => {
    const kloc = codeKloc({
      TypeScript: BYTES_PER_LINE * 2000,
      HTML: 999_999,
      'Jupyter Notebook': 5e6,
    });
    expect(kloc).toBeCloseTo(2, 10);
    expect(codeKloc({})).toBe(0);
  });

  it('uses the median size and needs enough samples', () => {
    expect(estimateCocomo([1, 2, 3, 4])).toBeNull();
    const est = estimateCocomo([1, 2, 3, 4, 100, 0]);
    expect(est?.samples).toBe(MIN_KLOC_SAMPLES);
    expect(est?.kloc.median).toBe(3);
    expect(est?.effortPersonMonths).toBeCloseTo(cocomoOrganic(3).effortPersonMonths, 10);
  });

  it('references are the nearest finished projects, capped', () => {
    const finished = repo({ releaseCount: 1, commitCount: 40 });
    const refs = cocomoReferences([
      repo({ commitCount: 5 }),
      ...Array.from({ length: 20 }, () => finished),
    ]);
    expect(refs).toHaveLength(COCOMO_REFERENCES);
    expect(refs.every((r) => r.releaseCount > 0)).toBe(true);
  });
});

describe('estimateCosts', () => {
  it('a static site fits free tiers in both scenarios', () => {
    const [demo, launch] = estimateCosts(['frontend'], [], []);
    expect(demo?.fitsFreeTiers).toBe(true);
    expect(launch?.knownTotalUsd).toBe(0);
  });

  it('prices LLM calls from tokens per request', () => {
    const [demo, launch] = estimateCosts(['frontend', 'api'], ['llm'], ['anthropic']);
    // demo: 1,000 calls x (2,000 x $0.10 + 500 x $0.50) / 1M = $0.45
    expect(demo?.lines.find((l) => l.item.startsWith('Anthropic'))?.usd).toBeCloseTo(0.45, 10);
    // launch also pays for an always-on API container ($7)
    expect(launch?.knownTotalUsd).toBeCloseTo(30_000 * 0.00045 + 7, 10);
  });

  it('uses the default LLM provider when none is named', () => {
    const [demo] = estimateCosts(['frontend', 'api'], ['llm'], []);
    expect(demo?.lines.some((l) => l.note.includes('No provider named'))).toBe(true);
  });

  it('charges Redis only above the free command allowance', () => {
    const [demo, launch] = estimateCosts(['frontend', 'cache_queue'], [], []);
    expect(demo?.lines.find((l) => l.item.includes('Redis'))?.usd).toBe(0);
    expect(launch?.lines.find((l) => l.item.includes('Redis'))?.usd).toBe(0); // 150K < 500K
  });

  it('a GPU or unpriced service marks the total as incomplete', () => {
    const [demo] = estimateCosts(['frontend', 'gpu'], [], ['twilio']);
    expect(demo?.hasUnpriced).toBe(true);
    expect(demo?.fitsFreeTiers).toBe(false);
  });

  it('prices per-unit APIs', () => {
    const [demo] = estimateCosts(['frontend', 'api'], [], ['x_api']);
    expect(demo?.lines.find((l) => l.item.startsWith('X'))?.usd).toBeCloseTo(1_000 * 0.005, 10);
  });
});

describe('buildRiskReport', () => {
  it('assembles all five components in a fixed order', () => {
    const report = buildRiskReport({
      capabilities: ['payments', 'realtime', 'llm'],
      services: ['x_api'],
      mentionsDataset: false,
      similar: [],
      corpusEarlyStop: null,
      klocSamples: [],
      now: NOW,
    });
    expect(report.components.map((c) => c.id)).toEqual([
      'completion',
      'scope',
      'third_party',
      'deployment',
      'data',
    ]);
    expect(report.highest).toEqual(['scope', 'third_party', 'deployment']);
    expect(report.cocomo).toBeNull();
    expect(report.costs).toHaveLength(2);
  });
});

describe('similar neighbours for estimation', () => {
  it('uses the evaluated cut-off per model, else a corpus quantile', () => {
    const stats = Array.from({ length: 100 }, (_, i) => ({ top1: 0.5, meanTopK: i / 100 }));
    const calibration = buildCalibration(stats);
    expect(calibration).not.toBeNull();
    // Unknown models fall back to the 25th percentile of the corpus's crowding values...
    expect(estimationThreshold(calibration!, 'some-model')).toBeCloseTo(0.2475, 10);
    // ...evaluated models use their cut-off from the M10 pairs evaluation.
    expect(estimationThreshold(calibration!, 'nomic-embed-text')).toBe(
      SAME_KIND_THRESHOLDS['nomic-embed-text'],
    );
  });

  it('keeps rows past the cut-off that have stats, nearest first', () => {
    const { url: _u, similarity: _s, ...s } = repo();
    const stats = new Map([
      [1, s],
      [2, s],
    ]);
    const out = toEstimationNeighbours(
      [
        { documentId: 1, url: 'u1', similarity: 0.9 },
        { documentId: 3, url: 'u3', similarity: 0.85 },
        { documentId: 2, url: 'u2', similarity: 0.5 },
      ],
      stats,
      0.6,
    );
    expect(out.map((n) => n.url)).toEqual(['u1']);
    expect(toEstimationNeighbours([], stats, 0)).toEqual([]);
  });
});

describe('estimatePace (T2 fallback)', () => {
  /** A repo with `commits` whose last push was `weeks` after creation. */
  const built = (commits: number, weeks: number) => {
    const r = repo({ commitCount: commits });
    return { ...r, pushedAt: new Date(r.createdAt.getTime() + weeks * 7 * DAY) };
  };

  it('divides the effort quartiles by the median burst pace', () => {
    // 8 burst repos at 5 commits/week; 8 substantial repos with 40..110 commits (long history).
    const burst = Array.from({ length: 8 }, () => built(20, 4));
    const big = Array.from({ length: 8 }, (_, i) => built(40 + i * 10, 100));
    const p = estimatePace([...burst, ...big]);
    expect(p?.commitsPerWeek).toBe(5);
    expect(p?.effortSamples).toBe(8);
    expect(p?.weeks.median).toBeCloseTo(75 / 5, 10);
  });

  it('ignores long histories and too-short ones when measuring pace', () => {
    const long = Array.from({ length: 10 }, () => built(40, BURST_MAX_WEEKS + 1));
    const tiny = Array.from({ length: 10 }, () => built(40, 0.5));
    expect(estimatePace([...long, ...tiny])).toBeNull();
  });

  it('needs enough samples of both effort and pace', () => {
    const burst = Array.from({ length: 8 }, () => built(20, 4));
    expect(estimatePace(burst)).toBeNull(); // no repo has 30+ commits
    expect(estimatePace([])).toBeNull();
  });
});
