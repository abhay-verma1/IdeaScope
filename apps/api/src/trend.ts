import {
  buildTrend,
  quantile,
  TREND_NEIGHBOURS,
  TREND_SIMILARITY_QUANTILE,
  TREND_START,
} from '@ideascope/core';
import { buildIdeaText } from '@ideascope/embeddings';
import type { TrendRequest, TrendResponse } from '@ideascope/shared';
import { EmbeddingUnavailableError, searchForIdea, type SimilarDeps } from './similar';
import type { Reference } from './uniqueness';

export const TREND_EXAMPLES = 5;

export interface TrendDeps extends SimilarDeps {
  getReference: () => Promise<Reference>;
  getCorpusPerQuarter: () => Promise<Map<string, number>>;
  now: () => Date;
}

export async function trendForIdea(request: TrendRequest, deps: TrendDeps): Promise<TrendResponse> {
  const text = buildIdeaText(request.idea, deps.provider.maxInputChars);
  let vector: number[];
  try {
    vector = await deps.provider.embedIdea(text);
  } catch (error: unknown) {
    throw new EmbeddingUnavailableError(error);
  }

  const [rows, reference, corpusPerQuarter] = await Promise.all([
    searchForIdea(deps, request.idea, { vector, limit: TREND_NEIGHBOURS }),
    deps.getReference(),
    deps.getCorpusPerQuarter(),
  ]);
  const base = { model: deps.provider.model };

  if (!reference.calibration) {
    return {
      ...base,
      trend: null,
      unavailableReason:
        'The corpus is still being indexed, so there is no reference for what counts as similar yet.',
      similarityThreshold: null,
      capped: false,
      recentExamples: [],
    };
  }

  const threshold = quantile(reference.calibration.meanTopKSorted, TREND_SIMILARITY_QUANTILE);
  const similar = rows.filter((r) => r.similarity >= threshold);
  const capped = rows.length === TREND_NEIGHBOURS && similar.length === rows.length;

  const trend = buildTrend({
    similarDates: similar.map((r) => r.createdAt),
    corpusPerQuarter,
    from: TREND_START,
    now: deps.now(),
  });
  if (capped) {
    trend.explanation.push(
      `All ${TREND_NEIGHBOURS} nearest projects passed the similarity cut-off, so the real counts are higher than shown; the shape of the trend still holds.`,
    );
  }

  const recentExamples = [...similar]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, TREND_EXAMPLES)
    .map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));

  return {
    ...base,
    trend,
    unavailableReason: null,
    similarityThreshold: threshold,
    capped,
    recentExamples,
  };
}
