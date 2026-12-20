import { cosineSimilarity } from './vector';

export function nearestCentroid(
  vector: readonly number[],
  centroids: readonly (readonly number[])[],
): { index: number; similarity: number } {
  if (centroids.length === 0) throw new RangeError('no centroids');
  let best = { index: 0, similarity: -Infinity };
  centroids.forEach((c, index) => {
    const similarity = cosineSimilarity(vector, c);
    if (similarity > best.similarity) best = { index, similarity };
  });
  return best;
}

export function silhouetteScore(
  points: readonly (readonly number[])[],
  labels: readonly number[],
): number {
  if (points.length !== labels.length) throw new RangeError('points and labels differ in length');
  const n = points.length;
  if (n < 2) return 0;

  const distance = (i: number, j: number) => 1 - cosineSimilarity(points[i]!, points[j]!);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const sums = new Map<number, { sum: number; count: number }>();
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const label = labels[j]!;
      const entry = sums.get(label) ?? { sum: 0, count: 0 };
      entry.sum += distance(i, j);
      entry.count += 1;
      sums.set(label, entry);
    }
    const own = sums.get(labels[i]!);
    if (!own) continue;
    const a = own.sum / own.count;
    let b = Infinity;
    for (const [label, { sum, count }] of sums) {
      if (label !== labels[i]) b = Math.min(b, sum / count);
    }
    if (b === Infinity) continue;
    total += (b - a) / Math.max(a, b);
  }
  return total / n;
}

export function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleIndices(n: number, size: number, seed: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  const k = Math.min(size, n);
  const random = seededRandom(seed);
  for (let i = 0; i < k; i++) {
    const j = i + Math.floor(random() * (n - i));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx.slice(0, k);
}

const LABEL_STOPWORDS = new Set([
  'app',
  'application',
  'project',
  'projects',
  'demo',
  'simple',
  'my',
  'the',
  'and',
  'for',
  'with',
  'using',
  'based',
  'web',
  'api',
  'js',
  'ts',
  'py',
  'v1',
  'v2',
  'clone',
  'repo',
]);

export function projectTerms(topics: readonly string[] | null, title: string): string[] {
  const name = title.includes('/') ? title.slice(title.indexOf('/') + 1) : title;
  const nameWords = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9+#]+/);
  const terms = [...(topics ?? []).map((t) => t.toLowerCase()), ...nameWords];
  return [...new Set(terms)].filter((t) => t.length >= 2 && !LABEL_STOPWORDS.has(t));
}

export const LABEL_MIN_SHARE = 0.1;
export const LABEL_MIN_COUNT = 3;
export const LABEL_TERMS = 4;

export function clusterLabels(
  termsPerProject: readonly (readonly string[])[],
  labels: readonly number[],
  clusterCount: number,
): string[][] {
  const n = termsPerProject.length;
  const overall = new Map<string, number>();
  const perCluster = Array.from({ length: clusterCount }, () => new Map<string, number>());
  const sizes = new Array<number>(clusterCount).fill(0);

  termsPerProject.forEach((terms, i) => {
    const c = labels[i]!;
    sizes[c]! += 1;
    for (const t of terms) {
      overall.set(t, (overall.get(t) ?? 0) + 1);
      perCluster[c]!.set(t, (perCluster[c]!.get(t) ?? 0) + 1);
    }
  });

  return perCluster.map((counts, c) => {
    const size = sizes[c]!;
    if (size === 0) return [];
    return [...counts.entries()]
      .filter(([, count]) => count >= LABEL_MIN_COUNT && count / size >= LABEL_MIN_SHARE)
      .map(([term, count]) => ({ term, lift: count / size / (overall.get(term)! / n), count }))
      .sort((x, y) => y.lift - x.lift || y.count - x.count || x.term.localeCompare(y.term))
      .slice(0, LABEL_TERMS)
      .map((x) => x.term);
  });
}
