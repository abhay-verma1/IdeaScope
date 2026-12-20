import { databaseUrlSchema } from '@ideascope/db';
import { embeddingEnvShape } from '@ideascope/embeddings';
import { embeddingModelNameSchema } from '@ideascope/shared';
import { z } from 'zod';

const envSchema = z.object({
  ...embeddingEnvShape,
  /** The model used to answer similarity searches. Its vectors must exist in the corpus. */
  EMBEDDING_MODEL: embeddingModelNameSchema.default('nomic-embed-text'),
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: databaseUrlSchema,
  /**
   * Redis for the project-analysis queue (run by the worker). Unset: analyses run inside the
   * API process instead, so a small deployment needs no Redis and no worker.
   */
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  /**
   * Read-only GitHub token, used to read code sizes for the COCOMO baseline (M7). Unset
   * leaves that baseline out; everything else keeps working.
   */
  GITHUB_TOKEN: z.string().min(1).optional(),
  /**
   * Shared secret the website's server sends with signed-in users' requests (M6). Unset
   * disables accounts and tracked projects; everything else keeps working.
   */
  INTERNAL_API_SECRET: z.string().min(32, 'use at least 32 random characters').optional(),
});

export type Env = z.infer<typeof envSchema>;

/** Fails fast at startup with every invalid variable listed, instead of crashing later. */
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  // Empty values (e.g. "FOO=" in .env or compose) count as unset.
  const cleaned = Object.fromEntries(
    Object.entries(source).map(([k, v]) => [k, v === '' ? undefined : v]),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
