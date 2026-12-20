import { z } from 'zod';
import { ideaInputSchema, normalizeGithubRepoUrl } from './embeddings';
import { riskEstimateSchema } from './estimation';
import { interviewValueSchema } from './interview';

/** owner/name in lower case, from any GitHub repo link. */
export function repoFullNameFromUrl(url: string): string | null {
  const canonical = normalizeGithubRepoUrl(url);
  return canonical ? canonical.replace('https://github.com/', '') : null;
}

const componentSchema = z.object({
  id: z.string(),
  label: z.string(),
  why: z.string(),
  /** Share of references that have it (0.5..1). */
  share: z.number().min(0).max(1),
  count: z.number().int().nonnegative(),
  has: z.boolean(),
});

/** Mirrors StructureFeatures in @ideascope/analysis (M9). */
export const structureSchema = z.object({
  files: z.number().int(),
  tsFiles: z.number().int(),
  jsFiles: z.number().int(),
  codeLines: z.number().int(),
  functions: z.number().int(),
  complexity: z.object({
    mean: z.number(),
    p90: z.number(),
    max: z.number(),
    overThreshold: z.number().int(),
    worst: z.object({ name: z.string(), path: z.string(), complexity: z.number() }).nullable(),
  }),
  modules: z.object({
    internalImports: z.number().int(),
    cycles: z.number().int(),
    filesInCycles: z.number().int(),
    mostImported: z.object({ path: z.string(), importedBy: z.number().int() }).nullable(),
  }),
  tests: z.object({
    files: z.number().int(),
    cases: z.number().int(),
    assertions: z.number().int(),
  }),
  explicitAny: z.number().int(),
  /** More JS/TS files than the analysis cap: the numbers cover a sample. */
  truncated: z.boolean(),
  /** Test files exist but contain no test cases, so "tests" was not counted. */
  testsDowngraded: z.boolean(),
});
export type Structure = z.infer<typeof structureSchema>;

/**
 * The full result of analysing a tracked project. Projects marked without a repo get the
 * idea-level parts only: repo, completion and effort are null and the lists are empty.
 */
export const projectAnalysisResultSchema = z.object({
  repo: z
    .object({
      fullName: z.string(),
      commitCount: z.number().int().nullable(),
      treeTruncated: z.boolean(),
    })
    .nullable(),
  completion: z
    .object({
      /** Weighted share of expected components present, 0..1. Null if nothing is expected. */
      value: z.number().min(0).max(1).nullable(),
      confidence: z.enum(['normal', 'low']),
      expected: z.array(componentSchema),
      missing: z.array(componentSchema),
    })
    .nullable(),
  effort: z
    .object({
      commits: z.number().int().nullable(),
      referenceMedian: z.number().nullable(),
    })
    .nullable(),
  references: z.array(
    z.object({
      fullName: z.string(),
      url: z.string(),
      similarity: z.number(),
      commitCount: z.number().int().nullable(),
    }),
  ),
  layout: z.array(
    z.object({
      folder: z.string(),
      count: z.number().int(),
      references: z.number().int(),
    }),
  ),
  hygiene: z.array(z.object({ id: z.string(), message: z.string(), paths: z.array(z.string()) })),
  uniqueness: z.object({ score: z.number().int().nullable() }),
  /** Risk, time and cost (M7). Missing on analyses made before M7. */
  estimate: riskEstimateSchema.optional(),
  /** Interview value (M8). Missing on analyses made before M8. */
  interview: interviewValueSchema.optional(),
  /** JS/TS code structure (M9). Null for other languages; missing before M9. */
  structure: structureSchema.nullable().optional(),
});
export type ProjectAnalysisResult = z.infer<typeof projectAnalysisResultSchema>;

export const analysisStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);
export type AnalysisStatus = z.infer<typeof analysisStatusSchema>;

export const analysisSummarySchema = z.object({
  id: z.number().int(),
  status: analysisStatusSchema,
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  /** Headline numbers for lists and the history chart. */
  completion: z.number().min(0).max(1).nullable(),
  uniqueness: z.number().int().nullable(),
  commits: z.number().int().nullable(),
  /** Interview value composite (M8); null before M8 or while running. */
  interviewScore: z.number().int().nullable(),
  /** Headline of the M7 estimate for lists; null before M7 or while running. */
  estimate: z
    .object({
      /** Highest risk level and the components at it ("Scope size", ...). */
      riskLevel: z.enum(['low', 'medium', 'high', 'unknown']),
      highestRisks: z.array(z.string()),
      /**
       * Build time in days (p25-p75): time to first release of similar projects, or the
       * commits ÷ pace fallback when too few tag releases. Null without enough data.
       */
      timeDays: z.object({ p25: z.number(), median: z.number(), p75: z.number() }).nullable(),
      timeMethod: z.enum(['release', 'pace']).nullable(),
      /** Small-launch monthly cost; atLeast when some items have no price. */
      launchCostUsd: z.number(),
      launchCostAtLeast: z.boolean(),
    })
    .nullable(),
  error: z.string().nullable(),
});
export type AnalysisSummary = z.infer<typeof analysisSummarySchema>;

export const projectSummarySchema = z.object({
  id: z.number().int(),
  title: z.string(),
  /** Null for an idea marked without a repo (a repo can be connected later). */
  repoFullName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  latest: analysisSummarySchema.nullable(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const projectDetailSchema = projectSummarySchema.extend({
  idea: ideaInputSchema,
  /** Oldest first: the project's history over time. */
  history: z.array(analysisSummarySchema),
  /** Full result of the latest finished analysis. */
  latestResult: projectAnalysisResultSchema.nullable(),
});
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

const githubRepoUrlSchema = z
  .string()
  .trim()
  .refine((u) => repoFullNameFromUrl(u) !== null, 'must be a github.com/owner/repo link');

/** Marks an idea as the user's project. The repo link is optional. */
export const createProjectRequestSchema = z.object({
  idea: ideaInputSchema.extend({ githubUrl: githubRepoUrlSchema.optional() }),
});

/** Connects a repo to a project that was marked without one. */
export const connectRepoRequestSchema = z.object({ githubUrl: githubRepoUrlSchema });
export type ConnectRepoRequest = z.infer<typeof connectRepoRequestSchema>;
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const upsertUserRequestSchema = z.object({
  githubId: z.string().min(1),
  login: z.string().min(1),
  name: z.string().nullable(),
  avatarUrl: z.url().nullable(),
});
export type UpsertUserRequest = z.infer<typeof upsertUserRequestSchema>;

export const analyzeProjectJobSchema = z.object({ analysisId: z.number().int().positive() });
