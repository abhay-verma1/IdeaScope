import { describe, expect, it } from 'vitest';
import { cosineDistance, cosineSimilarity, dot, l2Normalize, norm } from './vector';

describe('dot / norm', () => {
  it('computes basic values', () => {
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
    expect(norm([3, 4])).toBe(5);
    expect(norm([])).toBe(0);
  });

  it('rejects mismatched lengths', () => {
    expect(() => dot([1, 2], [1])).toThrow(RangeError);
  });
});

describe('l2Normalize', () => {
  it('produces a unit vector in the same direction', () => {
    const v = l2Normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    expect(norm(v)).toBeCloseTo(1);
  });

  it('throws on a zero vector', () => {
    expect(() => l2Normalize([0, 0, 0])).toThrow(RangeError);
  });
});

describe('cosineSimilarity', () => {
  it.each([
    { name: 'identical', a: [1, 2, 3], b: [1, 2, 3], expected: 1 },
    { name: 'same direction, different length', a: [1, 1], b: [5, 5], expected: 1 },
    { name: 'orthogonal', a: [1, 0], b: [0, 1], expected: 0 },
    { name: 'opposite', a: [1, 2], b: [-1, -2], expected: -1 },
    { name: '45 degrees', a: [1, 0], b: [1, 1], expected: Math.SQRT1_2 },
  ])('$name -> $expected', ({ a, b, expected }) => {
    expect(cosineSimilarity(a, b)).toBeCloseTo(expected, 10);
  });

  it('stays within [-1, 1] despite rounding', () => {
    const v = [0.1, 0.2, 0.3];
    const s = cosineSimilarity(v, v);
    expect(s).toBeLessThanOrEqual(1);
    expect(s).toBeGreaterThanOrEqual(-1);
  });

  it('throws for a zero vector instead of returning NaN', () => {
    expect(() => cosineSimilarity([0, 0], [1, 1])).toThrow(RangeError);
  });

  it('equals the dot product for unit vectors', () => {
    const a = l2Normalize([1, 2, 3]);
    const b = l2Normalize([3, 2, 1]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(dot(a, b), 12);
  });
});

describe('cosineDistance', () => {
  it('is 1 - similarity, matching pgvector <=>', () => {
    expect(cosineDistance([1, 0], [1, 0])).toBeCloseTo(0);
    expect(cosineDistance([1, 0], [0, 1])).toBeCloseTo(1);
    expect(cosineDistance([1, 0], [-1, 0])).toBeCloseTo(2);
  });
});
