import { neighbourStats, UNIQUENESS_K } from '@ideascope/core';
import type { DocumentForStats, NewNeighbourStats } from '@ideascope/db';
import { buildDescriptionText } from '@ideascope/embeddings';

export const STATS_BATCH_SIZE = 32;
export const STATS_TIME_BUDGET_MS = 90_000;
export const STATS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface NeighbourStatsDeps {
  model: string;
  maxInputChars: number;
  listDocuments: (options: { staleBefore: Date; limit: number }) => Promise<DocumentForStats[]>;
  embed: (texts: string[]) => Promise<number[][]>;
  nearest: (
    vector: number[],
    limit: number,
  ) => Promise<{ documentId: number; similarity: number }[]>;
  upsert: (rows: NewNeighbourStats[]) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
}

export interface NeighbourStatsOutcome {
  computed: number;
  remaining: boolean;
}

export async function runNeighbourStats(deps: NeighbourStatsDeps): Promise<NeighbourStatsOutcome> {
  const started = deps.now();
  let computed = 0;

  while (deps.now() - started < STATS_TIME_BUDGET_MS) {
    const staleBefore = new Date(deps.now() - STATS_MAX_AGE_MS);
    const docs = await deps.listDocuments({ staleBefore, limit: STATS_BATCH_SIZE });
    if (docs.length === 0) return { computed, remaining: false };

    const vectors = await deps.embed(docs.map((d) => buildDescriptionText(d, deps.maxInputChars)));
    const rows: NewNeighbourStats[] = [];
    for (const [i, doc] of docs.entries()) {
      const similarities = (await deps.nearest(vectors[i]!, UNIQUENESS_K + 1))
        .filter((n) => n.documentId !== doc.documentId)
        .slice(0, UNIQUENESS_K)
        .map((n) => n.similarity);
      if (similarities.length === 0) {
        deps.log(`${deps.model}: corpus too small for neighbour stats`);
        await deps.upsert(rows);
        return { computed: computed + rows.length, remaining: false };
      }
      rows.push({
        documentId: doc.documentId,
        model: deps.model,
        k: UNIQUENESS_K,
        ...neighbourStats(similarities),
      });
    }
    await deps.upsert(rows);
    computed += rows.length;
    if (docs.length < STATS_BATCH_SIZE) return { computed, remaining: false };
  }
  return { computed, remaining: true };
}
