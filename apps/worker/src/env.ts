import { databaseUrlSchema } from '@ideascope/db';
import { embeddingEnvShape, embeddingModelListSchema } from '@ideascope/embeddings';
import { embeddingModelNameSchema } from '@ideascope/shared';
import { z } from 'zod';

const optional = z.string().min(1).optional();

const envSchema = z
  .object({
    ...embeddingEnvShape,
    EMBEDDING_MODELS: embeddingModelListSchema,
    EMBEDDING_MODEL: embeddingModelNameSchema.default('nomic-embed-text'),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    DATABASE_URL: databaseUrlSchema,
    GITHUB_TOKEN: optional,
    REDDIT_CLIENT_ID: optional,
    REDDIT_CLIENT_SECRET: optional,
    REDDIT_USERNAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]{3,20}$/, 'Reddit username without the u/ prefix')
      .optional(),
  })
  .refine(
    (e) => {
      const set = [e.REDDIT_CLIENT_ID, e.REDDIT_CLIENT_SECRET, e.REDDIT_USERNAME].filter(Boolean);
      return set.length === 0 || set.length === 3;
    },
    { message: 'Set all of REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USERNAME, or none' },
  );

export type WorkerEnv = z.infer<typeof envSchema>;

export interface RedditCredentials {
  clientId: string;
  clientSecret: string;
  username: string;
}

function blankToUndefined(source: NodeJS.ProcessEnv): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(source).map(([k, v]) => [k, v === '' ? undefined : v]));
}

export function loadEnv(source: NodeJS.ProcessEnv): WorkerEnv {
  const result = envSchema.safeParse(blankToUndefined(source));
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export function redditCredentials(env: WorkerEnv): RedditCredentials | null {
  if (!env.REDDIT_CLIENT_ID || !env.REDDIT_CLIENT_SECRET || !env.REDDIT_USERNAME) return null;
  return {
    clientId: env.REDDIT_CLIENT_ID,
    clientSecret: env.REDDIT_CLIENT_SECRET,
    username: env.REDDIT_USERNAME,
  };
}
