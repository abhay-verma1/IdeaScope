/**
 * Percentiles over a sorted sample, used to calibrate raw similarities against the corpus.
 * All functions expect `sorted` in ascending order; callers sort once and reuse it.
 */

export function lowerBound(sorted: readonly number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function upperBound(sorted: readonly number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Share of the sample below x, in [0, 1], with ties counted as half ("mid-rank"):
 *   (count below + 0.5 × count equal) / n
 * Mid-rank keeps a value that equals many sample points from being pushed to either end.
 */
export function percentileRank(sorted: readonly number[], x: number): number {
  if (sorted.length === 0) throw new RangeError('percentileRank of an empty sample');
  if (Number.isNaN(x)) throw new RangeError('percentileRank of NaN');
  const below = lowerBound(sorted, x);
  const equal = upperBound(sorted, x) - below;
  return (below + 0.5 * equal) / sorted.length;
}

/**
 * The q-quantile (q in [0, 1]) with linear interpolation between neighbouring points
 * (the common "type 7" definition, NumPy's and R's default).
 */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) throw new RangeError('quantile of an empty sample');
  if (!(q >= 0 && q <= 1)) throw new RangeError(`quantile q must be in [0, 1], got ${q}`);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Ascending copy; leaves the input untouched. */
export function sortedAscending(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}
