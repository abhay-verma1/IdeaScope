import { z } from 'zod';
import { embeddingModelNameSchema } from './embeddings';
import { capabilityIdSchema, riskRequestSchema, serviceIdSchema } from './estimation';

/** Same input as POST /risk, so the corrected chips apply to both tabs. */
export const interviewRequestSchema = riskRequestSchema;
export type InterviewRequest = z.infer<typeof interviewRequestSchema>;

const subScoreIdSchema = z.enum(['uniqueness', 'depth', 'feasibility', 'completion']);

/** Mirrors InterviewValue in @ideascope/core. */
export const interviewValueSchema = z.object({
  score: z.number().int().min(0).max(100),
  potential: z.boolean(),
  subScores: z.array(
    z.object({
      id: subScoreIdSchema,
      label: z.string(),
      value: z.number().min(0).max(100).nullable(),
      weight: z.number(),
      effectiveWeight: z.number(),
      contribution: z.number(),
      explanation: z.string(),
    }),
  ),
  questions: z.array(
    z.object({
      id: z.string(),
      question: z.string(),
      why: z.string(),
      goodAnswer: z.string(),
      trigger: z.string(),
    }),
  ),
  talkingPoints: z.array(
    z.object({
      kind: z.enum(['strength', 'weak_spot']),
      subScore: subScoreIdSchema,
      text: z.string(),
    }),
  ),
  formula: z.string(),
});
export type InterviewValueDto = z.infer<typeof interviewValueSchema>;

export const interviewResponseSchema = z.object({
  model: embeddingModelNameSchema,
  interview: interviewValueSchema,
  used: z.object({
    capabilities: z.array(capabilityIdSchema),
    services: z.array(serviceIdSchema),
  }),
  /** Why parts are missing (e.g. uniqueness not available yet). */
  notes: z.array(z.string()),
});
export type InterviewResponse = z.infer<typeof interviewResponseSchema>;
