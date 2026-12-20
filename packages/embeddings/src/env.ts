import { EMBEDDING_MODEL_NAMES, embeddingModelNameSchema } from '@ideascope/shared';
import { z } from 'zod';

/** Embedding settings shared by the api and worker env schemas. */
export const embeddingEnvShape = {
  OLLAMA_URL: z.url().default('http://localhost:11434'),
  /** Where transformers.js keeps downloaded models (a Docker volume in compose). */
  TRANSFORMERS_CACHE_DIR: z.string().min(1).optional(),
};

/** Comma-separated model list, e.g. "nomic-embed-text,bge-small-en-v1.5". */
export const embeddingModelListSchema = z
  .string()
  .default(EMBEDDING_MODEL_NAMES.join(','))
  .transform((s) =>
    s
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean),
  )
  .pipe(z.array(embeddingModelNameSchema).min(1));
