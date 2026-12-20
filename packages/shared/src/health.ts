import { z } from 'zod';

/**
 * Liveness: "is the process up?" Never touches dependencies, so a slow database
 * can't make the orchestrator restart a healthy API process.
 */
export const livenessResponseSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().int().nonnegative(),
});
export type LivenessResponse = z.infer<typeof livenessResponseSchema>;

export const dependencyStatusSchema = z.object({
  ok: z.boolean(),
  detail: z.string().optional(),
});
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

/**
 * Readiness: "can the process serve real traffic?" Checks every dependency.
 * pgvector is checked separately from the database because the database can
 * be up while the extension is missing, and similarity search depends on it.
 */
export const readinessResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    database: dependencyStatusSchema,
    pgvector: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  }),
});
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
