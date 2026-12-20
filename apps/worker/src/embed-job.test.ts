import type { DocumentToEmbed, NewEmbedding } from '@ideascope/db';
import {
  buildDocumentText,
  embeddingTextHash,
  wrapEmbedder,
  type EmbeddingProvider,
} from '@ideascope/embeddings';
import { describe, expect, it } from 'vitest';
import { EMBED_BATCH_SIZE, EMBED_TIME_BUDGET_MS, runEmbedBatch, type EmbedDeps } from './embed-job';

function doc(id: number, overrides: Partial<DocumentToEmbed> = {}): DocumentToEmbed {
  return {
    id,
    source: 'github',
    title: `user/repo-${id}`,
    summary: null,
    bodyText: `readme ${id}`,
    topics: null,
    currentTextHash: null,
    ...overrides,
  };
}

function fakeProvider(calls: string[][]): EmbeddingProvider {
  return wrapEmbedder('bge-small-en-v1.5', (texts) => {
    calls.push(texts);
    return Promise.resolve(texts.map(() => [1, ...new Array<number>(383).fill(0)]));
  });
}

function harness(docs: DocumentToEmbed[], clock: { t: number } = { t: 0 }) {
  const todo = [...docs];
  const calls: string[][] = [];
  const upserted: NewEmbedding[] = [];
  const touched: number[] = [];
  const deps: EmbedDeps = {
    provider: fakeProvider(calls),
    listToEmbed: (limit) => Promise.resolve(todo.slice(0, limit)),
    upsert: (rows) => {
      upserted.push(...rows);
      for (const r of rows)
        todo.splice(
          todo.findIndex((d) => d.id === r.documentId),
          1,
        );
      return Promise.resolve();
    },
    touch: (ids) => {
      touched.push(...ids);
      for (const id of ids)
        todo.splice(
          todo.findIndex((d) => d.id === id),
          1,
        );
      return Promise.resolve();
    },
    now: () => clock.t,
    log: () => {},
  };
  return { deps, calls, upserted, touched };
}

describe('runEmbedBatch', () => {
  it('embeds everything that needs a vector and reports no remaining work', async () => {
    const docs = Array.from({ length: EMBED_BATCH_SIZE + 5 }, (_, i) => doc(i + 1));
    const h = harness(docs);
    expect(await runEmbedBatch(h.deps)).toEqual({
      embedded: EMBED_BATCH_SIZE + 5,
      unchanged: 0,
      remaining: false,
    });
    expect(h.calls.map((c) => c.length)).toEqual([EMBED_BATCH_SIZE, 5]);
    expect(h.upserted[0]).toMatchObject({ documentId: 1, model: 'bge-small-en-v1.5' });
    expect(h.upserted[0]!.embedding).toHaveLength(384);
  });

  it('skips the model when the text is unchanged since the last vector', async () => {
    const text = buildDocumentText(doc(1), 2000);
    const h = harness([doc(1, { currentTextHash: embeddingTextHash(text) }), doc(2)]);
    expect(await runEmbedBatch(h.deps)).toEqual({ embedded: 1, unchanged: 1, remaining: false });
    expect(h.touched).toEqual([1]);
    expect(h.calls.flat()).toHaveLength(1);
  });

  it('stops at the time budget and reports remaining work', async () => {
    const clock = { t: 0 };
    const docs = Array.from({ length: EMBED_BATCH_SIZE * 3 }, (_, i) => doc(i + 1));
    const h = harness(docs, clock);
    const provider = h.deps.provider;
    h.deps.provider = {
      ...provider,
      embedDocuments: async (texts) => {
        clock.t += EMBED_TIME_BUDGET_MS; 
        return provider.embedDocuments(texts);
      },
    };
    expect(await runEmbedBatch(h.deps)).toEqual({
      embedded: EMBED_BATCH_SIZE,
      unchanged: 0,
      remaining: true,
    });
  });

  it('does nothing when the corpus is fully embedded', async () => {
    const h = harness([]);
    expect(await runEmbedBatch(h.deps)).toEqual({ embedded: 0, unchanged: 0, remaining: false });
    expect(h.calls).toEqual([]);
  });
});
