import { describe, expect, it } from 'vitest';
import { lowerBound, percentileRank, quantile, sortedAscending, upperBound } from './percentile';

const s = [0.1, 0.2, 0.2, 0.2, 0.5, 0.9];

describe('lowerBound / upperBound', () => {
  it.each([
    { x: 0, lower: 0, upper: 0 },
    { x: 0.2, lower: 1, upper: 4 },
    { x: 0.3, lower: 4, upper: 4 },
    { x: 1, lower: 6, upper: 6 },
  ])('x=$x', ({ x, lower, upper }) => {
    expect(lowerBound(s, x)).toBe(lower);
    expect(upperBound(s, x)).toBe(upper);
  });

  it('handles an empty array', () => {
    expect(lowerBound([], 1)).toBe(0);
    expect(upperBound([], 1)).toBe(0);
  });
});

describe('percentileRank', () => {
  it.each([
    { x: 0.05, expected: 0 }, // below everything
    { x: 1, expected: 1 }, // above everything
    { x: 0.3, expected: 4 / 6 }, // between values: 4 below
    { x: 0.2, expected: (1 + 0.5 * 3) / 6 }, // ties count half
    { x: 0.9, expected: (5 + 0.5) / 6 },
  ])('percentileRank(s, $x) = $expected', ({ x, expected }) => {
    expect(percentileRank(s, x)).toBeCloseTo(expected, 12);
  });

  it('is 0.5 for a sample of identical values equal to x', () => {
    expect(percentileRank([3, 3, 3], 3)).toBe(0.5);
  });

  it('throws on empty sample or NaN', () => {
    expect(() => percentileRank([], 1)).toThrow(RangeError);
    expect(() => percentileRank(s, Number.NaN)).toThrow(RangeError);
  });

  it('matches a brute-force count on generated data', () => {
    const values = Array.from({ length: 500 }, (_, i) => Math.round(Math.sin(i) * 50) / 50);
    const sorted = sortedAscending(values);
    for (const x of [-1, -0.5, 0, 0.02, 0.5, 1]) {
      const below = values.filter((v) => v < x).length;
      const equal = values.filter((v) => v === x).length;
      expect(percentileRank(sorted, x)).toBeCloseTo((below + equal / 2) / values.length, 12);
    }
  });
});

describe('quantile', () => {
  const xs = [1, 2, 3, 4, 5];
  it.each([
    { q: 0, expected: 1 },
    { q: 1, expected: 5 },
    { q: 0.5, expected: 3 },
    { q: 0.25, expected: 2 },
    { q: 0.1, expected: 1.4 }, // interpolated
  ])('quantile($q) = $expected', ({ q, expected }) => {
    expect(quantile(xs, q)).toBeCloseTo(expected, 12);
  });

  it('rejects bad input', () => {
    expect(() => quantile([], 0.5)).toThrow(RangeError);
    expect(() => quantile(xs, 1.5)).toThrow(RangeError);
  });
});

describe('sortedAscending', () => {
  it('sorts numerically without mutating the input', () => {
    const input = [10, 2, 33];
    expect(sortedAscending(input)).toEqual([2, 10, 33]);
    expect(input).toEqual([10, 2, 33]);
  });
});
