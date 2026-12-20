import { describe, expect, it } from 'vitest';
import { clamp } from './math';

describe('clamp', () => {
  it.each([
    { value: 0.5, min: 0, max: 1, expected: 0.5 },
    { value: -3, min: 0, max: 1, expected: 0 },
    { value: 7, min: 0, max: 1, expected: 1 },
    { value: -0, min: -1, max: 1, expected: 0 },
    { value: Infinity, min: 0, max: 100, expected: 100 },
  ])('clamp($value, $min, $max) = $expected', ({ value, min, max, expected }) => {
    expect(Object.is(clamp(value, min, max), expected)).toBe(true);
  });

  it('throws on NaN instead of silently returning NaN', () => {
    expect(() => clamp(Number.NaN, 0, 1)).toThrow(RangeError);
  });

  it('throws when min > max', () => {
    expect(() => clamp(0.5, 1, 0)).toThrow(RangeError);
  });
});
