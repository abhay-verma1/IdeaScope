/**
 * Vector math used by similarity scoring. Pure functions on plain arrays.
 *
 * Production kNN search runs inside Postgres (pgvector), which is far faster than doing
 * it here. These functions exist so scores can be recomputed and unit-tested in TS
 * (M3 density scoring, M10 evaluation) with exactly the same definitions.
 */

function assertSameLength(a: readonly number[], b: readonly number[]): void {
  if (a.length !== b.length) {
    throw new RangeError(`vector length mismatch: ${a.length} vs ${b.length}`);
  }
}

export function dot(a: readonly number[], b: readonly number[]): number {
  assertSameLength(a, b);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}

/** Euclidean (L2) length. */
export function norm(v: readonly number[]): number {
  return Math.sqrt(dot(v, v));
}

/**
 * Scales a vector to length 1. Embeddings are stored normalised, which makes cosine
 * similarity equal to a plain dot product and lets pgvector's cosine and inner-product
 * operators agree.
 * Throws on a zero vector: it has no direction, so it can't be normalised, and silently
 * returning zeros would make it look "equally dissimilar" to everything.
 */
export function l2Normalize(v: readonly number[]): number[] {
  const n = norm(v);
  if (n === 0) throw new RangeError('cannot normalise a zero vector');
  return v.map((x) => x / n);
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  assertSameLength(a, b);
  const denominator = norm(a) * norm(b);
  if (denominator === 0) throw new RangeError('cosine similarity is undefined for a zero vector');
  // Floating-point error can push the result a hair outside [-1, 1].
  return Math.min(1, Math.max(-1, dot(a, b) / denominator));
}

/** pgvector's cosine distance (`<=>`) is 1 - cosine similarity, in [0, 2]. */
export function cosineDistance(a: readonly number[], b: readonly number[]): number {
  return 1 - cosineSimilarity(a, b);
}
