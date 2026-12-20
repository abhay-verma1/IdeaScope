import { z } from 'zod';
import type { RawEmbedder } from './provider';

const embedResponseSchema = z.object({
  embeddings: z.array(z.array(z.number())),
});

/** Embedding a batch on CPU can be slow; a hung request must not hold a job forever. */
export const OLLAMA_TIMEOUT_MS = 120_000;

export class OllamaModelMissingError extends Error {
  constructor(model: string) {
    super(`Ollama has no model "${model}". Run: ollama pull ${model}`);
    this.name = 'OllamaModelMissingError';
  }
}

/**
 * Calls Ollama's batch endpoint: POST /api/embed { model, input: [...] }.
 * `truncate: true` makes Ollama cut inputs to the model's context instead of failing.
 */
export function createOllamaEmbedder(options: {
  baseUrl: string;
  model: string;
  fetch?: typeof globalThis.fetch;
}): RawEmbedder {
  const doFetch = options.fetch ?? globalThis.fetch;
  const url = new URL('/api/embed', options.baseUrl);

  return async (texts) => {
    const res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: options.model, input: texts, truncate: true }),
      signal: AbortSignal.timeout(OLLAMA_TIMEOUT_MS),
    });
    if (res.status === 404) throw new OllamaModelMissingError(options.model);
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Ollama /api/embed failed: HTTP ${res.status} ${detail.slice(0, 200)}`);
    }
    return embedResponseSchema.parse(await res.json()).embeddings;
  };
}
