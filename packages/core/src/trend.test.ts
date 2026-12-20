import { describe, expect, it } from 'vitest';
import {
  buildTrend,
  linearSlope,
  quarterKey,
  quarterRange,
  SATURATED_MIN_RECENT,
  TREND_MIN_SIMILAR,
} from './trend';

describe('quarterKey / quarterRange', () => {
  it.each([
    ['2024-01-01T00:00:00Z', '2024-Q1'],
    ['2024-03-31T23:59:59Z', '2024-Q1'],
    ['2024-04-01T00:00:00Z', '2024-Q2'],
    ['2024-12-31T12:00:00Z', '2024-Q4'],
  ])('%s -> %s', (iso, key) => {
    expect(quarterKey(new Date(iso))).toBe(key);
  });

  it('lists quarters across a year boundary, inclusive', () => {
    expect(quarterRange(new Date('2023-11-05Z'), new Date('2024-05-01Z'))).toEqual([
      '2023-Q4',
      '2024-Q1',
      '2024-Q2',
    ]);
  });

  it('returns one quarter when from and to share it', () => {
    expect(quarterRange(new Date('2024-02-01Z'), new Date('2024-03-01Z'))).toEqual(['2024-Q1']);
  });
});

describe('linearSlope', () => {
  it.each([
    { xs: [0, 1, 2, 3], ys: [1, 3, 5, 7], expected: 2 },
    { xs: [0, 1, 2], ys: [5, 5, 5], expected: 0 },
    { xs: [0, 1, 2, 3], ys: [4, 3, 2, 1], expected: -1 },
  ])('slope of $ys is $expected', ({ xs, ys, expected }) => {
    expect(linearSlope(xs, ys)).toBeCloseTo(expected, 12);
  });

  it('is null when undefined', () => {
    expect(linearSlope([1], [1])).toBeNull();
    expect(linearSlope([2, 2], [1, 3])).toBeNull();
  });
});

/** Builds dates: `counts[i]` similar projects in the i-th quarter starting at 2023-Q1. */
function datesFor(counts: number[]): Date[] {
  return counts.flatMap((n, i) => {
    const month = (i % 4) * 3;
    const year = 2023 + Math.floor(i / 4);
    return Array.from({ length: n }, () => new Date(Date.UTC(year, month, 15)));
  });
}

/** Constant corpus of 1,000 per quarter, so share per 1,000 equals the raw count. */
function flatCorpus(quarters: number): Map<string, number> {
  return new Map(
    Array.from({ length: quarters }, (_, i) => [
      `${2023 + Math.floor(i / 4)}-Q${(i % 4) + 1}`,
      1000,
    ]),
  );
}

// 2023-Q1 .. 2024-Q4 complete, 2025-Q1 in progress.
const from = new Date('2023-01-01Z');
const now = new Date('2025-02-10Z');

function trend(counts: number[], corpus = flatCorpus(9)) {
  return buildTrend({ similarDates: datesFor(counts), corpusPerQuarter: corpus, from, now });
}

describe('buildTrend', () => {
  it('builds one point per quarter and marks the current one partial', () => {
    const r = trend([5, 5, 5, 5, 5, 5, 5, 5, 1]);
    expect(r.series).toHaveLength(9);
    expect(r.series[0]).toEqual({
      quarter: '2023-Q1',
      similar: 5,
      corpusTotal: 1000,
      sharePerThousand: 5,
      partial: false,
    });
    expect(r.series.at(-1)).toMatchObject({ quarter: '2025-Q1', partial: true });
  });

  it('classifies a rising share as emerging', () => {
    const r = trend([1, 2, 3, 4, 5, 6, 7, 8, 0]);
    expect(r.classification).toBe('emerging');
    expect(r.growthPerYear!).toBeGreaterThan(0.25);
  });

  it('returns the fitted line over the window, matching the data for a perfect line', () => {
    const r = trend([1, 2, 3, 4, 5, 6, 7, 8, 0]);
    expect(r.fit?.map((p) => p.quarter)).toEqual(r.series.slice(0, 8).map((p) => p.quarter));
    r.fit!.forEach((p, i) => expect(p.sharePerThousand).toBeCloseTo(i + 1, 10));
  });

  it('classifies a falling share as declining', () => {
    const r = trend([8, 7, 6, 5, 4, 3, 2, 1, 0]);
    expect(r.classification).toBe('declining');
  });

  it('classifies a busy flat space as saturated and a quiet one as steady', () => {
    expect(trend([6, 6, 6, 6, 6, 6, 6, 6, 0]).classification).toBe('saturated'); // 24 recent
    expect(trend([5, 5, 5, 5, 4, 4, 4, 4, 0]).classification).toBe('steady'); // 16 recent, 36 in window
    expect(SATURATED_MIN_RECENT).toBe(20);
  });

  it('ignores the partial quarter when fitting the trend', () => {
    // A huge spike in the unfinished quarter must not make a flat space look emerging.
    expect(trend([6, 6, 6, 6, 6, 6, 6, 6, 500]).classification).toBe('saturated');
  });

  it('normalises by corpus size: more repos overall is not growth', () => {
    // Raw counts double, but so does the corpus: share is flat.
    const corpus = new Map(
      [...flatCorpus(9)].map(([k], i) => [k, 1000 * (1 + i / 8)] as [string, number]),
    );
    const counts = [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 0].map((c) => Math.round(c * 2));
    const r = trend(counts, corpus);
    expect(Math.abs(r.growthPerYear!)).toBeLessThan(0.25);
  });

  it('refuses to call a trend from a few projects per quarter, however steep', () => {
    // 17 in the window: the kind of noise that produced a fake "-89%/year" in a live test.
    const r = trend([0, 0, 2, 4, 3, 4, 2, 2, 1]);
    expect(r.classification).toBe('insufficient_data');
    expect(r.growthPerYear).toBeNull();
    expect(r.explanation[0]).toMatch(/at least 30 are needed for a reliable trend/);
  });

  it('refuses to call a trend with too few similar projects', () => {
    const r = trend([1, 0, 1, 0, 1, 0, 1, 0, 0]);
    expect(r.classification).toBe('insufficient_data');
    expect(r.growthPerYear).toBeNull();
    expect(r.fit).toBeNull();
    expect(r.explanation[0]).toMatch(new RegExp(`at least ${TREND_MIN_SIMILAR}`));
  });

  it('treats quarters with no corpus data as zero share instead of dividing by zero', () => {
    const r = trend([5, 5, 5, 5, 5, 5, 5, 5, 0], new Map());
    expect(r.series.every((p) => p.sharePerThousand === 0)).toBe(true);
    expect(r.classification).toBe('insufficient_data');
  });

  it('explains the result with its numbers', () => {
    const r = trend([1, 2, 3, 4, 5, 6, 7, 8, 0]);
    expect(r.explanation.join(' ')).toMatch(
      /36 similar projects found since 2023-Q1; 26 in the last four/,
    );
    expect(r.explanation.join(' ')).toMatch(/2025-Q1 is still in progress/);
  });
});
