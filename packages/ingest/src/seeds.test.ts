import { describe, expect, it } from 'vitest';
import { DEFAULT_SEED_TERMS, planRecentSlices, planSeedSlices, sliceJobId } from './seeds';

describe('planSeedSlices', () => {
  const plan = planSeedSlices({
    terms: ['todo-app', 'rag'],
    kinds: ['topic', 'keyword'],
    minStars: 5,
    fromYear: 2024,
    today: '2026-10-27',
  });

  it('creates one slice per term x kind x year', () => {
    expect(plan).toHaveLength(2 * 2 * 3);
  });

  it('ends the current year at today', () => {
    const last = plan.filter((s) => s.term === 'rag' && s.kind === 'topic').at(-1);
    expect(last).toMatchObject({ createdFrom: '2026-01-01', createdTo: '2026-10-27' });
  });

  it('uses spaces for keyword searches and hyphens for topics', () => {
    expect(plan.some((s) => s.kind === 'keyword' && s.term === 'todo app')).toBe(true);
    expect(plan.some((s) => s.kind === 'topic' && s.term === 'todo-app')).toBe(true);
  });

  it('rejects a start year in the future', () => {
    expect(() =>
      planSeedSlices({
        terms: ['x'],
        kinds: ['topic'],
        minStars: 1,
        fromYear: 2030,
        today: '2026-01-01',
      }),
    ).toThrow(RangeError);
  });
});

describe('sliceJobId', () => {
  it('is deterministic and free of ":"', () => {
    const s = {
      kind: 'keyword' as const,
      term: 'todo app',
      minStars: 5,
      createdFrom: '2024-01-01',
      createdTo: '2024-06-30',
    };
    expect(sliceJobId(s)).toBe('gh|keyword|todo_app|5|2024-01-01|2024-06-30');
    expect(sliceJobId(s)).toBe(sliceJobId({ ...s }));
    expect(sliceJobId(s)).not.toContain(':');
  });
});

describe('planRecentSlices', () => {
  it('plans one slice per term and kind over the last N days', () => {
    const slices = planRecentSlices({
      terms: ['todo-app', 'rag'],
      kinds: ['topic', 'keyword'],
      minStars: 5,
      today: '2026-10-28',
      days: 90,
    });
    expect(slices).toHaveLength(4);
    expect(slices[1]).toEqual({
      kind: 'keyword',
      term: 'todo app',
      minStars: 5,
      createdFrom: '2026-07-30',
      createdTo: '2026-10-28',
      cursor: null,
    });
  });

  it('rejects an invalid date', () => {
    expect(() =>
      planRecentSlices({ terms: ['x'], kinds: ['topic'], minStars: 5, today: 'nope', days: 1 }),
    ).toThrow(RangeError);
  });

  it('new seed terms are unique', () => {
    expect(new Set(DEFAULT_SEED_TERMS).size).toBe(DEFAULT_SEED_TERMS.length);
  });
});
