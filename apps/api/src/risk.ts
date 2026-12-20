import {
  buildRiskReport,
  CATALOGUE_CHECKED_AT,
  cocomoReferences,
  detectFeatures,
  ESTIMATION_NEIGHBOURS,
  estimationThreshold,
  toEstimationNeighbours,
  type EarlyStopRate,
  type EstimationNeighbour,
} from '@ideascope/core';
import type { EstimationStats } from '@ideascope/db';
import { buildIdeaText } from '@ideascope/embeddings';
import {
  detectionText,
  type IdeaInput,
  type RiskRequest,
  type RiskResponse,
} from '@ideascope/shared';
import { searchForIdea, type SimilarDeps } from './similar';
import type { Reference } from './uniqueness';

export interface RiskDeps extends SimilarDeps {
  getReference: () => Promise<Reference>;
  stats: (documentIds: number[]) => Promise<Map<number, EstimationStats>>;
  corpusEarlyStop: () => Promise<EarlyStopRate>;
  kloc: ((fullNames: string[]) => Promise<number[]>) | null;
  now: () => Date;
}

export async function riskForIdea(request: RiskRequest, deps: RiskDeps): Promise<RiskResponse> {
  const detected = detectFeatures(detectionText(request.idea));
  const capabilities = request.capabilities ?? detected.capabilities.map((c) => c.id);
  const services = request.services ?? detected.services.map((s) => s.id);
  const notes: string[] = [];

  const similar = await similarProjects(request.idea, deps, notes);

  let klocSamples: number[] = [];
  const references = cocomoReferences(similar);
  if (!deps.kloc) {
    notes.push('The COCOMO baseline needs a GitHub token on the server to read code sizes.');
  } else if (references.length > 0) {
    klocSamples = await deps.kloc(references.map((r) => r.fullName));
  }

  const report = buildRiskReport({
    capabilities,
    services,
    mentionsDataset: detected.mentionsDataset,
    similar,
    corpusEarlyStop: similar.length > 0 ? await deps.corpusEarlyStop() : null,
    klocSamples,
    now: deps.now(),
  });

  return {
    model: deps.provider.model,
    detected,
    used: { capabilities, services },
    report,
    similarProjects: similar.length,
    notes,
    catalogueCheckedAt: CATALOGUE_CHECKED_AT,
  };
}

async function similarProjects(
  idea: IdeaInput,
  deps: RiskDeps,
  notes: string[],
): Promise<EstimationNeighbour[]> {
  const reference = await deps.getReference();
  if (!reference.calibration) {
    notes.push(
      'The corpus is still being indexed, so completion risk and time estimates are not available yet.',
    );
    return [];
  }

  let vector: number[];
  try {
    vector = await deps.provider.embedIdea(buildIdeaText(idea, deps.provider.maxInputChars));
  } catch {
    notes.push(
      'The embedding model is not reachable, so similar projects (completion risk, time) could not be measured.',
    );
    return [];
  }

  const threshold = estimationThreshold(reference.calibration, deps.provider.model);
  const rows = (
    await searchForIdea(deps, idea, { vector, limit: ESTIMATION_NEIGHBOURS, sources: ['github'] })
  ).filter((r) => r.similarity >= threshold);
  return toEstimationNeighbours(rows, await deps.stats(rows.map((r) => r.documentId)), threshold);
}
