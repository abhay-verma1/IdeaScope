import {
  clusterLabels,
  nearestCentroid,
  projectTerms,
  sampleIndices,
  silhouetteScore,
} from '@ideascope/core';
import type { ClusteringInput, ClusterRow } from '@ideascope/db';
import { setImmediate } from 'node:timers/promises';

export const CLUSTER_FIT_SAMPLE = 5_000;
export const SILHOUETTE_SAMPLE = 800;
export const K_CANDIDATES = [8, 12, 16, 24, 32, 48, 64] as const;
export const MIN_PROJECTS_PER_CLUSTER = 25;
export const MIN_CLUSTERING_CORPUS = 200;
export const CLUSTER_SEED = 42;

export type KMeans = (
  data: number[][],
  k: number,
  seed: number,
) => { clusters: number[]; centroids: number[][] };

export interface ClusterDeps {
  model: string;
  load: () => Promise<ClusteringInput[]>;
  kmeans: KMeans;
  save: (
    rows: ClusterRow[],
    assignments: { documentId: number; clusterId: number }[],
  ) => Promise<void>;
  log: (message: string) => void;
}

export type ClusterOutcome =
  | { kind: 'skipped'; reason: string }
  | { kind: 'clustered'; k: number; silhouette: number; documents: number };

export async function runClustering(deps: ClusterDeps): Promise<ClusterOutcome> {
  const input = await deps.load();
  const n = input.length;
  if (n < MIN_CLUSTERING_CORPUS) {
    return { kind: 'skipped', reason: `only ${n} projects (need ${MIN_CLUSTERING_CORPUS})` };
  }

  const fitIdx = sampleIndices(n, CLUSTER_FIT_SAMPLE, CLUSTER_SEED);
  const fitData = fitIdx.map((i) => input[i]!.embedding);
  const silCount = Math.min(SILHOUETTE_SAMPLE, fitData.length);
  const silPoints = fitData.slice(0, silCount); // fitIdx is already a random order
  const candidates = K_CANDIDATES.filter((k) => k <= Math.floor(n / MIN_PROJECTS_PER_CLUSTER));

  let best: { k: number; silhouette: number; centroids: number[][] } | null = null;
  for (const k of candidates) {
    const fit = deps.kmeans(fitData, k, CLUSTER_SEED);
    const silhouette = silhouetteScore(silPoints, fit.clusters.slice(0, silCount));
    deps.log(`${deps.model}: k=${k} silhouette=${silhouette.toFixed(4)}`);
    if (!best || silhouette > best.silhouette) best = { k, silhouette, centroids: fit.centroids };
    await setImmediate();
  }
  if (!best) return { kind: 'skipped', reason: 'no valid K for this corpus size' };

  const labels = input.map((doc) => nearestCentroid(doc.embedding, best.centroids).index);
  const sizes = new Array<number>(best.k).fill(0);
  for (const l of labels) sizes[l]! += 1;
  const terms = clusterLabels(
    input.map((doc) => projectTerms(doc.topics, doc.title)),
    labels,
    best.k,
  );

  await deps.save(
    best.centroids.map((centroid, clusterId) => ({
      clusterId,
      size: sizes[clusterId]!,
      labelTerms: terms[clusterId]!,
      centroid,
    })),
    input.map((doc, i) => ({ documentId: doc.documentId, clusterId: labels[i]! })),
  );
  return { kind: 'clustered', k: best.k, silhouette: best.silhouette, documents: n };
}
