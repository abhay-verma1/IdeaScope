import {
  buildCalibration,
  nearestCentroid,
  scoreUniqueness,
  UNIQUENESS_K,
  type Calibration,
  type NeighbourStats,
} from '@ideascope/core';
import type { ClusterRow } from '@ideascope/db';
import { buildIdeaText } from '@ideascope/embeddings';
import type { UniquenessRequest, UniquenessResponse } from '@ideascope/shared';
import { EmbeddingUnavailableError, searchForIdea, type SimilarDeps } from './similar';

export const CALIBRATION_TTL_MS = 10 * 60_000;

export interface UniquenessDeps extends SimilarDeps {
  loadStats: () => Promise<NeighbourStats[]>;
  loadClusters: () => Promise<ClusterRow[]>;
  now: () => number;
}

export interface Reference {
  calibration: Calibration | null;
  size: number;
  clusters: ClusterRow[];
}

export function createReferenceCache(
  deps: Pick<UniquenessDeps, 'loadStats' | 'loadClusters' | 'now'>,
): () => Promise<Reference> {
  let cached: { at: number; reference: Reference } | null = null;
  return async () => {
    if (cached && deps.now() - cached.at < CALIBRATION_TTL_MS) return cached.reference;
    const [stats, clusters] = await Promise.all([deps.loadStats(), deps.loadClusters()]);
    const reference = { calibration: buildCalibration(stats), size: stats.length, clusters };
    cached = { at: deps.now(), reference };
    return reference;
  };
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export async function scoreIdea(
  request: UniquenessRequest,
  deps: Omit<UniquenessDeps, 'loadStats' | 'loadClusters' | 'now'>,
  getReference: () => Promise<Reference>,
): Promise<UniquenessResponse> {
  const { idea } = request;
  const text = buildIdeaText(idea, deps.provider.maxInputChars);

  let vector: number[];
  try {
    vector = await deps.provider.embedIdea(text);
  } catch (error: unknown) {
    throw new EmbeddingUnavailableError(error);
  }

  const [rows, { calibration, size, clusters }] = await Promise.all([
    searchForIdea(deps, request.idea, { vector, limit: UNIQUENESS_K }),
    getReference(),
  ]);
  const neighbours = rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  const base = {
    model: deps.provider.model,
    calibratedOn: size,
    neighbours,
    space: ideaSpace(vector, clusters),
  };

  if (!calibration) {
    return {
      ...base,
      uniqueness: null,
      unavailableReason:
        'The corpus is still being indexed, so there is not enough data to calibrate a score yet.',
    };
  }
  if (rows.length === 0) {
    return {
      ...base,
      uniqueness: null,
      unavailableReason: 'No embedded projects to compare with yet.',
    };
  }

  const ideaWordCount = countWords(
    [idea.title, idea.description, ...idea.features, ...idea.techStack].join(' '),
  );
  const uniqueness = scoreUniqueness({
    neighbourSimilarities: rows.map((r) => r.similarity),
    calibration,
    ideaWordCount,
  });
  return { ...base, uniqueness, unavailableReason: null };
}

export function ideaSpace(vector: number[], clusters: ClusterRow[]) {
  if (clusters.length === 0) return null;
  const { index } = nearestCentroid(
    vector,
    clusters.map((c) => c.centroid),
  );
  const cluster = clusters[index]!;
  const total = clusters.reduce((sum, c) => sum + c.size, 0);
  return {
    clusterId: cluster.clusterId,
    labelTerms: cluster.labelTerms,
    size: cluster.size,
    shareOfCorpus: total === 0 ? 0 : cluster.size / total,
  };
}
