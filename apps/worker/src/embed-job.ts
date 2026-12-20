import type { DocumentToEmbed, NewEmbedding } from '@ideascope/db';
import {
  buildDocumentText,
  embeddingTextHash,
  type EmbeddingProvider,
} from '@ideascope/embeddings';

export const EMBED_BATCH_SIZE = 32;
export const EMBED_TIME_BUDGET_MS = 90_000;

export interface EmbedDeps {
  provider: EmbeddingProvider;
  listToEmbed: (limit: number) => Promise<DocumentToEmbed[]>;
  upsert: (rows: NewEmbedding[]) => Promise<void>;
  touch: (documentIds: number[]) => Promise<void>;
  now: () => number;
  log: (message: string) => void;
}

export interface EmbedOutcome {
  embedded: number;
  unchanged: number;
  remaining: boolean;
}

export async function runEmbedBatch(deps: EmbedDeps): Promise<EmbedOutcome> {
  const started = deps.now();
  let embedded = 0;
  let unchanged = 0;

  while (deps.now() - started < EMBED_TIME_BUDGET_MS) {
    const docs = await deps.listToEmbed(EMBED_BATCH_SIZE);
    if (docs.length === 0) return { embedded, unchanged, remaining: false };

    const prepared = docs.map((doc) => {
      const text = buildDocumentText(doc, deps.provider.maxInputChars);
      return { doc, text, hash: embeddingTextHash(text) };
    });
    const same = prepared.filter((p) => p.hash === p.doc.currentTextHash);
    const changed = prepared.filter((p) => p.hash !== p.doc.currentTextHash);

    await deps.touch(same.map((p) => p.doc.id));
    unchanged += same.length;

    if (changed.length > 0) {
      const vectors = await deps.provider.embedDocuments(changed.map((p) => p.text));
      await deps.upsert(
        changed.map((p, i) => ({
          documentId: p.doc.id,
          model: deps.provider.model,
          embedding: vectors[i]!,
          textHash: p.hash,
        })),
      );
      embedded += changed.length;
    }

    if (docs.length < EMBED_BATCH_SIZE) return { embedded, unchanged, remaining: false };
  }

  deps.log(
    `${deps.provider.model}: time budget used (${embedded} embedded); continuing in a new job`,
  );
  return { embedded, unchanged, remaining: true };
}
