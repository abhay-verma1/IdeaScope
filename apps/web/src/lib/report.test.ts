import { describe, expect, it } from 'vitest';
import {
  formatDayRange,
  formatDays,
  formatPercent,
  formatShare,
  formatUsd,
  MAX_LIST_ITEMS,
  parseList,
  quarterLabel,
  toChartRows,
} from './report';

describe('parseList', () => {
  it('splits on commas and new lines, trims, and drops empties and duplicates', () => {
    expect(parseList('react, postgres\n Redis ,,react\nREDIS\n')).toEqual([
      'react',
      'postgres',
      'Redis',
    ]);
  });

  it('caps the number of items', () => {
    const many = Array.from({ length: 50 }, (_, i) => `item${i}`).join(',');
    expect(parseList(many)).toHaveLength(MAX_LIST_ITEMS);
  });
});

describe('formatting', () => {
  it('formats quarters, percentages and shares', () => {
    expect(quarterLabel('2024-Q3')).toBe("Q3 '24");
    expect(formatPercent(0.724)).toBe('72%');
    expect(formatShare(3.14159)).toBe('3.1');
    expect(formatShare(12.6)).toBe('13');
  });
});

describe('toChartRows', () => {
  it('joins the series with the fitted line, null outside the window', () => {
    const rows = toChartRows({
      series: [
        { quarter: '2024-Q1', similar: 2, corpusTotal: 1000, sharePerThousand: 2, partial: false },
        { quarter: '2024-Q2', similar: 3, corpusTotal: 1000, sharePerThousand: 3, partial: false },
        { quarter: '2024-Q3', similar: 1, corpusTotal: 500, sharePerThousand: 2, partial: true },
      ],
      classification: 'steady',
      growthPerYear: 0,
      totalSimilar: 6,
      recentSimilar: 5,
      fit: [
        { quarter: '2024-Q1', sharePerThousand: 2.1 },
        { quarter: '2024-Q2', sharePerThousand: 2.9 },
      ],
      explanation: [],
    });
    expect(rows.map((r) => [r.label, r.fit, r.partial])).toEqual([
      ["Q1 '24", 2.1, false],
      ["Q2 '24", 2.9, false],
      ["Q3 '24", null, true],
    ]);
  });
});

describe('risk formatting', () => {
  it.each([
    [0.2, '1 day'],
    [9.6, '10 days'],
    [14, '2 weeks'],
    [52, '7 weeks'],
  ])('formatDays(%s) = %s', (days, text) => {
    expect(formatDays(days)).toBe(text);
  });

  it('keeps a range in one unit', () => {
    expect(formatDayRange({ p25: 21, p75: 133 })).toBe('3–19 weeks');
    expect(formatDayRange({ p25: 8, p75: 12 })).toBe('8–12 days');
    expect(formatDayRange({ p25: 8, p75: 30 })).toBe('1–4 weeks');
  });

  it.each([
    [0, '$0'],
    [0.45, '$0.45'],
    [20.5, '$20.50'],
    [112.5, '$113'],
    [1234, '$1,234'],
  ])('formatUsd(%s) = %s', (usd, text) => {
    expect(formatUsd(usd)).toBe(text);
  });
});
