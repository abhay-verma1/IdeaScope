import { interviewValue } from '@ideascope/core';
import type {
  InterviewRequest,
  InterviewResponse,
  RiskResponse,
  UniquenessResponse,
} from '@ideascope/shared';
import { EmbeddingUnavailableError } from './similar';

export interface InterviewDeps {
  uniqueness: (request: InterviewRequest) => Promise<UniquenessResponse>;
  risk: (request: InterviewRequest) => Promise<RiskResponse>;
}

export async function interviewForIdea(
  request: InterviewRequest,
  deps: InterviewDeps,
): Promise<InterviewResponse> {
  const notes: string[] = [];
  const [uniqueness, risk] = await Promise.all([
    deps.uniqueness({ idea: request.idea }).catch((error: unknown) => {
      if (!(error instanceof EmbeddingUnavailableError)) throw error;
      return null;
    }),
    deps.risk(request),
  ]);

  if (!uniqueness) {
    notes.push('The embedding model is not reachable, so uniqueness is left out.');
  } else if (uniqueness.uniqueness === null && uniqueness.unavailableReason) {
    notes.push(`Uniqueness is left out: ${uniqueness.unavailableReason}`);
  }
  notes.push(...risk.notes);

  return {
    model: risk.model,
    used: risk.used,
    interview: interviewValue({
      uniqueness: uniqueness?.uniqueness?.score ?? null,
      closestProject: uniqueness?.neighbours[0]?.title ?? null,
      capabilities: risk.used.capabilities,
      services: risk.used.services,
      risks: risk.report.components,
      completion: null,
    }),
    notes,
  };
}
