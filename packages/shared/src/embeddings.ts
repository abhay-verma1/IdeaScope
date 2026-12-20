import { z } from 'zod';

/**
 * Every embedding model the system knows about. Vectors from different models live in
 * different spaces and are never compared with each other: each stored vector is tagged
 * with its model, and every query filters on it.
 *
 * Adding a model means adding it here AND adding its HNSW index in a migration
 * (see packages/db/migrations/*_embeddings.sql), because pgvector indexes need a fixed
 * dimension.
 */
export const EMBEDDING_MODELS = {
  /** 768-d, 8k-token context, runs in Ollama. The default. */
  'nomic-embed-text': {
    provider: 'ollama',
    dimensions: 768,
    /** Characters of text sent per document (well under the context limit; keeps CPU time down). */
    maxInputChars: 6_000,
    // nomic-embed-text is trained with task prefixes and expects them.
    documentPrefix: 'search_document: ',
    queryPrefix: 'search_query: ',
  },
  /** 384-d, 512-token context, runs in-process via transformers.js (no extra service). */
  'bge-small-en-v1.5': {
    provider: 'transformers',
    huggingFaceId: 'Xenova/bge-small-en-v1.5',
    dimensions: 384,
    // 512 tokens is roughly 2,000 characters of English; the tokenizer truncates the rest.
    maxInputChars: 2_000,
    documentPrefix: '',
    // BGE's documented instruction for retrieval queries.
    queryPrefix: 'Represent this sentence for searching relevant passages: ',
  },
} as const;

export type EmbeddingModelName = keyof typeof EMBEDDING_MODELS;
export const EMBEDDING_MODEL_NAMES = Object.keys(EMBEDDING_MODELS) as EmbeddingModelName[];
export const embeddingModelNameSchema = z.enum(
  EMBEDDING_MODEL_NAMES as [EmbeddingModelName, ...EmbeddingModelName[]],
);

/**
 * Canonical form of a GitHub repo link, e.g. "https://github.com/alice/kanban" (lower-case,
 * no trailing slash, .git or sub-path). Null if it isn't a github.com/owner/repo link.
 */
const GITHUB_REPO_URL =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#].*)?$/;

export function normalizeGithubRepoUrl(input: string): string | null {
  const match = GITHUB_REPO_URL.exec(input.trim());
  if (!match) return null;
  return `https://github.com/${match[1]!.toLowerCase()}/${match[2]!.toLowerCase()}`;
}

/** What a user submits about their idea. Also used for the similarity search request. */
export const ideaInputSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(20).max(5_000),
  features: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  techStack: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  /** Optional README text the user pasted or uploaded. */
  readme: z.string().max(50_000).optional(),
  /** The user's own repo, if the idea is already being built. Excluded from comparisons. */
  githubUrl: z
    .string()
    .trim()
    .refine((u) => normalizeGithubRepoUrl(u) !== null, 'must be a github.com/owner/repo link')
    .optional(),
});
export type IdeaInput = z.infer<typeof ideaInputSchema>;

export const similarRequestSchema = z.object({
  idea: ideaInputSchema,
  limit: z.number().int().min(1).max(50).default(10),
  sources: z
    .array(z.enum(['github', 'reddit']))
    .min(1)
    .optional(),
});
export type SimilarRequest = z.infer<typeof similarRequestSchema>;

export const similarDocumentSchema = z.object({
  documentId: z.number().int(),
  source: z.enum(['github', 'reddit']),
  title: z.string(),
  url: z.string(),
  summary: z.string().nullable(),
  /** Cosine similarity in [-1, 1]; 1 means same direction. */
  similarity: z.number(),
  createdAt: z.iso.datetime(),
  stars: z.number().int().nullable(),
  subreddit: z.string().nullable(),
});
export type SimilarDocument = z.infer<typeof similarDocumentSchema>;

export const similarResponseSchema = z.object({
  model: embeddingModelNameSchema,
  results: z.array(similarDocumentSchema),
});
export type SimilarResponse = z.infer<typeof similarResponseSchema>;

export const uniquenessFlagSchema = z.enum(['low_coverage', 'short_input', 'few_neighbours']);

/** Mirrors UniquenessResult in @ideascope/core (core stays free of zod). */
export const uniquenessResultSchema = z.object({
  score: z.number().int().min(0).max(100),
  closestMatch: z.object({ similarity: z.number(), percentile: z.number().min(0).max(1) }),
  crowding: z.object({
    meanSimilarity: z.number(),
    percentile: z.number().min(0).max(1),
    neighbours: z.number().int().nonnegative(),
  }),
  nearDuplicates: z.object({ count: z.number().int().nonnegative(), threshold: z.number() }),
  cappedByNearDuplicates: z.boolean(),
  flags: z.array(uniquenessFlagSchema),
  explanation: z.array(z.string()),
});

export const uniquenessRequestSchema = z.object({
  idea: ideaInputSchema,
});
export type UniquenessRequest = z.infer<typeof uniquenessRequestSchema>;

export const uniquenessResponseSchema = z.object({
  model: embeddingModelNameSchema,
  /** Null when the corpus isn't calibrated yet (see `unavailableReason`). Never a guessed number. */
  uniqueness: uniquenessResultSchema.nullable(),
  unavailableReason: z.string().nullable(),
  /** Number of projects the score is calibrated against. */
  calibratedOn: z.number().int().nonnegative(),
  /** The broad space (k-means cluster) the idea falls into. Null until clustering has run. */
  space: z
    .object({
      clusterId: z.number().int().nonnegative(),
      labelTerms: z.array(z.string()),
      size: z.number().int().nonnegative(),
      shareOfCorpus: z.number().min(0).max(1),
    })
    .nullable(),
  /** The nearest projects: the evidence behind the score. */
  neighbours: z.array(similarDocumentSchema),
});
export type UniquenessResponse = z.infer<typeof uniquenessResponseSchema>;

export const trendClassSchema = z.enum([
  'emerging',
  'saturated',
  'declining',
  'steady',
  'insufficient_data',
]);

/** Mirrors TrendResult in @ideascope/core. */
export const trendResultSchema = z.object({
  series: z.array(
    z.object({
      quarter: z.string().regex(/^\d{4}-Q[1-4]$/),
      similar: z.number().int().nonnegative(),
      corpusTotal: z.number().int().nonnegative(),
      sharePerThousand: z.number().nonnegative(),
      partial: z.boolean(),
    }),
  ),
  classification: trendClassSchema,
  growthPerYear: z.number().nullable(),
  totalSimilar: z.number().int().nonnegative(),
  recentSimilar: z.number().int().nonnegative(),
  fit: z
    .array(z.object({ quarter: z.string(), sharePerThousand: z.number().nonnegative() }))
    .nullable(),
  explanation: z.array(z.string()),
});

export const trendRequestSchema = z.object({ idea: ideaInputSchema });
export type TrendRequest = z.infer<typeof trendRequestSchema>;

export const trendResponseSchema = z.object({
  model: embeddingModelNameSchema,
  /** Null until the corpus is calibrated (the similarity cut-off comes from it). */
  trend: trendResultSchema.nullable(),
  unavailableReason: z.string().nullable(),
  /** Cosine similarity a project needed to count as similar. */
  similarityThreshold: z.number().nullable(),
  /**
   * True when every candidate passed the cut-off: the real number of similar projects is
   * higher than shown (the counts are a lower bound, though the share trend still holds).
   */
  capped: z.boolean(),
  /** The newest similar projects, as evidence for the recent part of the graph. */
  recentExamples: z.array(similarDocumentSchema),
});
export type TrendResponse = z.infer<typeof trendResponseSchema>;
