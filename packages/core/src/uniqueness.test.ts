import { describe, expect, it } from 'vitest';
import {
  buildCalibration,
  CLOSEST_MATCH_WEIGHT,
  CROWDING_WEIGHT,
  MIN_CALIBRATION_SIZE,
  NEAR_DUPLICATE_CAP_SCORE,
  neighbourStats,
  scoreUniqueness,
  uniquenessBand,
  type Calibration,
  type NeighbourStats,
} from './uniqueness';

/**
 * A synthetic corpus of 100 projects: closest-match similarities spread evenly over
 * 0.40..0.89 (twice each) and mean-top-k 0.30..0.79. Easy to reason about by hand:
 * a value of 0.65 sits near the middle of the top1 distribution.
 */
function corpus(): NeighbourStats[] {
  return Array.from({ length: 100 }, (_, i) => ({
    top1: 0.4 + Math.floor(i / 2) / 100,
    meanTopK: 0.3 + Math.floor(i / 2) / 100,
  }));
}
const cal = buildCalibration(corpus())!;
const words = 60;

function idea(sims: number[], ideaWordCount = words, calibration: Calibration = cal) {
  return scoreUniqueness({ neighbourSimilarities: sims, calibration, ideaWordCount });
}

describe('weights', () => {
  it('sum to 1', () => {
    expect(CLOSEST_MATCH_WEIGHT + CROWDING_WEIGHT).toBeCloseTo(1, 12);
  });
});

describe('neighbourStats', () => {
  it('takes the max and the mean of the top k, in any input order', () => {
    expect(neighbourStats([0.2, 0.9, 0.5], 2)).toEqual({ top1: 0.9, meanTopK: 0.7 });
  });

  it('uses all values when fewer than k', () => {
    expect(neighbourStats([0.6], 10)).toEqual({ top1: 0.6, meanTopK: 0.6 });
  });

  it('rejects empty input and out-of-range similarities', () => {
    expect(() => neighbourStats([])).toThrow(RangeError);
    expect(() => neighbourStats([1.5])).toThrow(RangeError);
    expect(() => neighbourStats([Number.NaN])).toThrow(RangeError);
  });
});

describe('buildCalibration', () => {
  it('returns null below the minimum corpus size', () => {
    expect(buildCalibration(corpus().slice(0, MIN_CALIBRATION_SIZE - 1))).toBeNull();
  });

  it('derives thresholds from corpus quantiles', () => {
    expect(cal.size).toBe(100);
    expect(cal.nearDuplicateThreshold).toBeCloseTo(0.89, 2); // 99th percentile of top1
    expect(cal.lowCoverageThreshold).toBeCloseTo(0.42, 2); // 5th percentile of top1
    expect(cal.top1Sorted[0]).toBeLessThanOrEqual(cal.top1Sorted[99]!);
  });
});

describe('scoreUniqueness', () => {
  it('scores a middle-of-the-road idea near 50', () => {
    // 0.645 / mean 0.545 sit at the middle of both distributions.
    const r = idea([0.645, ...new Array<number>(9).fill(0.533)]);
    expect(r.closestMatch.percentile).toBeCloseTo(0.5, 1);
    expect(r.score).toBeGreaterThanOrEqual(40);
    expect(r.score).toBeLessThanOrEqual(60);
    expect(r.flags).toEqual([]);
  });

  it('is monotonic: closer neighbours never raise the score', () => {
    const far = idea(new Array<number>(10).fill(0.5)).score;
    const mid = idea(new Array<number>(10).fill(0.65)).score;
    const near = idea(new Array<number>(10).fill(0.8)).score;
    expect(far).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(near);
  });

  it('combines the two percentiles with the documented weights', () => {
    const r = idea([0.7, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6]);
    const expected = Math.round(
      100 *
        (1 -
          (CLOSEST_MATCH_WEIGHT * r.closestMatch.percentile +
            CROWDING_WEIGHT * r.crowding.percentile)),
    );
    expect(r.score).toBe(expected);
  });

  it('gives an exact duplicate in a crowded space a score near 0', () => {
    const r = idea([1, ...new Array<number>(9).fill(0.95)]);
    expect(r.score).toBe(0);
    expect(r.closestMatch.percentile).toBe(1);
  });

  it('caps the score when there are several near-duplicates', () => {
    // Three neighbours at the near-duplicate threshold, the rest far away: without the cap
    // the averaged crowding would look moderate.
    const r = idea([0.9, 0.9, 0.9, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3]);
    expect(r.nearDuplicates.count).toBe(3);
    expect(r.cappedByNearDuplicates).toBe(true);
    expect(r.score).toBe(NEAR_DUPLICATE_CAP_SCORE);
    expect(r.explanation.join(' ')).toMatch(/capped at 25 because 3 near-duplicates/);
  });

  it('does not cap with fewer near-duplicates than the cap count', () => {
    const r = idea([0.9, 0.9, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3]);
    expect(r.cappedByNearDuplicates).toBe(false);
  });

  it('flags low coverage when even the closest match is far', () => {
    const r = idea(new Array<number>(10).fill(0.2));
    expect(r.score).toBe(100);
    expect(r.flags).toContain('low_coverage');
    expect(r.explanation.join(' ')).toMatch(/gap in our data/);
  });

  it('flags short descriptions and too few neighbours', () => {
    const r = idea([0.6, 0.6], 12);
    expect(r.flags).toEqual(['short_input', 'few_neighbours']);
    expect(r.crowding.neighbours).toBe(2);
  });

  it('stays within 0..100 and returns integers', () => {
    for (const s of [-1, -0.5, 0, 0.5, 0.99, 1]) {
      const r = idea(new Array<number>(10).fill(s));
      expect(Number.isInteger(r.score)).toBe(true);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
    }
  });

  it('explains every signal with the actual numbers', () => {
    const r = idea(new Array<number>(10).fill(0.65));
    expect(r.explanation[0]).toMatch(/^Closest match: similarity 0\.65, closer than \d+%/);
    expect(r.explanation[1]).toMatch(/^Crowding: the 10 nearest projects average 0\.65/);
    expect(r.explanation[2]).toMatch(/^Near-duplicates: none/);
  });
});

describe('uniquenessBand', () => {
  it.each([
    [100, 'Open space'],
    [75, 'Open space'],
    [74, 'Some room'],
    [50, 'Some room'],
    [49, 'Crowded'],
    [25, 'Crowded'],
    [24, 'Very crowded'],
    [0, 'Very crowded'],
  ])('%i -> %s', (score, label) => {
    expect(uniquenessBand(score).label).toBe(label);
  });
});
