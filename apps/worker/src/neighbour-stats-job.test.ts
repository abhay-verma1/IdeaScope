import type { DocumentForStats, NewNeighbourStats } from '@ideascope/db';
import { UNIQUENESS_K } from '@ideascope/core';
import { describe, expect, it } from 'vitest';
import {
  runNeighbourStats,
  STATS_BATCH_SIZE,
  type NeighbourStatsDeps,
} from './neighbour-stats-job';

function harness(docIds: number[], neighbours: (id: number) => number[]) {
  const todo = docIds.map<DocumentForStats>((id) => ({
    documentId: id,
    source: 'github',
    title: `u/repo-${id}`,
    summary: `Summary ${id}`,
    topics: null,
    bodyText: 'readme',
  }));
  const embedded: string[] = [];
  const stored: NewNeighbourStats[] = [];
  const nearestCalls: number[] = [];
  const deps: NeighbourStatsDeps = {
    model: 'bge-small-en-v1.5',
    maxInputChars: 2000,
    embed: (texts) => {
      embedded.push(...texts);
      return Promise.resolve(texts.map((t) => [Number(/repo (\d+)/.exec(t)![1])]));
    },
    listDocuments: ({ limit }) => Promise.resolve(todo.slice(0, limit)),
    nearest: (vector, limit) => {
      nearestCalls.push(limit);
      const self = vector[0]!;
      return Promise.resolve([
        { documentId: self, similarity: 1 },
        ...neighbours(self).map((s, i) => ({ documentId: 1000 + i, similarity: s })),
      ]);
    },
    upsert: (rows) => {
      stored.push(...rows);
      for (const r of rows)
        todo.splice(
          todo.findIndex((d) => d.documentId === r.documentId),
          1,
        );
      return Promise.resolve();
    },
    now: () => 0,
    log: () => {},
  };
  return { deps, stored, nearestCalls, embedded };
}

describe('runNeighbourStats', () => {
  it('excludes the document itself and stores top-1 and mean of k', async () => {
    const h = harness([1], () => [0.9, 0.7, 0.5]);
    expect(await runNeighbourStats(h.deps)).toEqual({ computed: 1, remaining: false });
    expect(h.stored).toHaveLength(1);
    expect(h.stored[0]).toMatchObject({
      documentId: 1,
      model: 'bge-small-en-v1.5',
      k: UNIQUENESS_K,
      top1: 0.9,
    });
    expect(h.stored[0]!.meanTopK).toBeCloseTo(0.7, 12);
    expect(h.nearestCalls).toEqual([UNIQUENESS_K + 1]);
  });

  it('embeds a short description (name + summary), not the README', async () => {
    const h = harness([7], () => [0.5]);
    await runNeighbourStats(h.deps);
    expect(h.embedded).toEqual(['repo 7\nSummary 7']);
  });

  it('processes in batches until nothing is left', async () => {
    const ids = Array.from({ length: STATS_BATCH_SIZE + 3 }, (_, i) => i + 1);
    const h = harness(ids, () => [0.6]);
    expect(await runNeighbourStats(h.deps)).toEqual({
      computed: STATS_BATCH_SIZE + 3,
      remaining: false,
    });
  });

  it('stops instead of looping when a project has no other project to compare with', async () => {
    const h = harness([1, 2], () => []);
    expect(await runNeighbourStats(h.deps)).toEqual({ computed: 0, remaining: false });
    expect(h.stored).toEqual([]);
  });
});
