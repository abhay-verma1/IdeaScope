import { l2Normalize } from '@ideascope/core';
import { EMBEDDING_MODELS, type EmbeddingModelName } from '@ideascope/shared';

/** The one interface the rest of the system uses. Implementations are swappable. */
export interface EmbeddingProvider {
  readonly model: EmbeddingModelName;
  readonly dimensions: number;
  /** Characters of text the model should get; callers build text up to this length. */
  readonly maxInputChars: number;
  /** Vectors for corpus documents, unit length, in input order. */
  embedDocuments(texts: string[]): Promise<number[][]>;
  /**
   * Vector for a user's idea, embedded exactly like a corpus document (document prefix).
   * The idea is compared to projects as a peer, and the uniqueness calibration is built
   * from document-to-document similarities, so the idea must be measured the same way.
   * Using the search-query prefix instead lowered nomic similarities by ~0.016 in a live
   * test: small, but on a compressed scale (corpus median 0.84) it skews every percentile.
   */
  embedIdea(text: string): Promise<number[]>;
  /** Vector for a short search query (retrieval prefix), unit length. Not used for scoring. */
  embedQuery(text: string): Promise<number[]>;
}

/** A backend's raw call: texts in, vectors out (any length, any scale). */
export type RawEmbedder = (texts: string[]) => Promise<number[][]>;

/**
 * Turns a raw backend into an EmbeddingProvider. Everything model-specific that isn't
 * the HTTP/ONNX call lives here, once, for every backend:
 *  - adds the model's document/query prefix (nomic and BGE are trained with them),
 *  - checks the backend returned one vector per input with the expected dimension,
 *  - L2-normalises, so cosine similarity is a plain dot product and pgvector's
 *    cosine and inner-product operators agree.
 */
export function wrapEmbedder(model: EmbeddingModelName, raw: RawEmbedder): EmbeddingProvider {
  const spec = EMBEDDING_MODELS[model];

  async function embed(texts: string[], prefix: string): Promise<number[][]> {
    if (texts.length === 0) return [];
    const vectors = await raw(texts.map((t) => prefix + t.slice(0, spec.maxInputChars)));
    if (vectors.length !== texts.length) {
      throw new Error(`${model}: expected ${texts.length} vectors, got ${vectors.length}`);
    }
    return vectors.map((v, i) => {
      if (v.length !== spec.dimensions) {
        throw new Error(
          `${model}: vector ${i} has ${v.length} dimensions, expected ${spec.dimensions}`,
        );
      }
      return l2Normalize(v);
    });
  }

  async function one(text: string, prefix: string): Promise<number[]> {
    const [vector] = await embed([text], prefix);
    if (!vector) throw new Error(`${model}: no vector returned`);
    return vector;
  }

  return {
    model,
    dimensions: spec.dimensions,
    maxInputChars: spec.maxInputChars,
    embedDocuments: (texts) => embed(texts, spec.documentPrefix),
    embedIdea: (text) => one(text, spec.documentPrefix),
    embedQuery: (text) => one(text, spec.queryPrefix),
  };
}
