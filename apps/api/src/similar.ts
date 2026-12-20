import type { SimilarDocumentRow } from '@ideascope/db';
import { buildIdeaText, type EmbeddingProvider } from '@ideascope/embeddings';
import {
  normalizeGithubRepoUrl,
  type IdeaInput,
  type SimilarRequest,
  type SimilarResponse,
} from '@ideascope/shared';

export interface SimilarDeps {
  provider: EmbeddingProvider;
  search: (options: {
    vector: number[];
    limit: number;
    sources?: ('github' | 'reddit')[];
  }) => Promise<SimilarDocumentRow[]>;
}

export class EmbeddingUnavailableError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : 'embedding backend unavailable');
    this.name = 'EmbeddingUnavailableError';
  }
}

export async function searchForIdea(
  deps: SimilarDeps,
  idea: IdeaInput,
  query: Parameters<SimilarDeps['search']>[0],
): Promise<SimilarDocumentRow[]> {
  const own = idea.githubUrl ? normalizeGithubRepoUrl(idea.githubUrl) : null;
  if (!own) return deps.search(query);
  const rows = await deps.search({ ...query, limit: query.limit + 1 });
  return rows.filter((r) => normalizeGithubRepoUrl(r.url) !== own).slice(0, query.limit);
}

export async function findSimilar(
  request: SimilarRequest,
  deps: SimilarDeps,
): Promise<SimilarResponse> {
  const text = buildIdeaText(request.idea, deps.provider.maxInputChars);

  let vector: number[];
  try {
    vector = await deps.provider.embedIdea(text);
  } catch (error: unknown) {
    throw new EmbeddingUnavailableError(error);
  }

  const rows = await searchForIdea(deps, request.idea, {
    vector,
    limit: request.limit,
    ...(request.sources ? { sources: request.sources } : {}),
  });
  return {
    model: deps.provider.model,
    results: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  };
}
