import { describe, expect, it } from 'vitest';
import { fromDayNumber, splitDateRange, toDayNumber } from './date-range';

describe('toDayNumber / fromDayNumber', () => {
  it('round-trips dates, including leap days', () => {
    for (const d of ['1970-01-01', '2024-02-29', '2026-12-31']) {
      expect(fromDayNumber(toDayNumber(d))).toBe(d);
    }
  });

  it.each(['2023-02-29', '2023-13-01', '2023-1-1', 'yesterday'])('rejects %s', (d) => {
    expect(() => toDayNumber(d)).toThrow(RangeError);
  });
});

describe('splitDateRange', () => {
  it('returns null for a single day', () => {
    expect(splitDateRange('2024-05-05', '2024-05-05')).toBeNull();
  });

  it('splits two days into one day each', () => {
    expect(splitDateRange('2024-05-05', '2024-05-06')).toEqual([
      ['2024-05-05', '2024-05-05'],
      ['2024-05-06', '2024-05-06'],
    ]);
  });

  it('splits a year across a month boundary with no gap or overlap', () => {
    const halves = splitDateRange('2024-01-01', '2024-12-31');
    expect(halves).toEqual([
      ['2024-01-01', '2024-07-01'],
      ['2024-07-02', '2024-12-31'],
    ]);
  });

  it('covers every day exactly once under repeated splitting', () => {
    const covered: string[] = [];
    const stack: [string, string][] = [['2023-12-25', '2024-01-10']];
    while (stack.length > 0) {
      const [from, to] = stack.pop()!;
      const halves = splitDateRange(from, to);
      if (halves) {
        stack.push([...halves[0]], [...halves[1]]);
      } else {
        covered.push(from);
      }
    }
    covered.sort();
    expect(covered).toHaveLength(17);
    expect(new Set(covered).size).toBe(17);
    expect(covered[0]).toBe('2023-12-25');
    expect(covered.at(-1)).toBe('2024-01-10');
  });

  it('rejects inverted ranges', () => {
    expect(() => splitDateRange('2024-02-01', '2024-01-01')).toThrow(RangeError);
  });
});
