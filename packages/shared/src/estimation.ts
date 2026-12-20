import { CAPABILITY_IDS, SERVICE_IDS, type CapabilityId, type ServiceId } from '@ideascope/core';
import { z } from 'zod';
import { embeddingModelNameSchema, ideaInputSchema, type IdeaInput } from './embeddings';

/**
 * The text keywords are matched in (M7). The README is left out on purpose: READMEs mention
 * many things in passing ("see the map of the codebase"), which would add capabilities the
 * idea doesn't need. Tracked projects use their real dependencies instead.
 */
export function detectionText(idea: IdeaInput): string {
  return [idea.title, idea.description, ...idea.features, ...idea.techStack].join('\n');
}

export const capabilityIdSchema = z.enum(CAPABILITY_IDS as [CapabilityId, ...CapabilityId[]]);
export const serviceIdSchema = z.enum(SERVICE_IDS as [ServiceId, ...ServiceId[]]);

export const riskRequestSchema = z.object({
  idea: ideaInputSchema,
  /**
   * The user's corrected lists (the editable chips). When given they replace what was
   * detected from the text; when omitted the detected lists are used.
   */
  capabilities: z.array(capabilityIdSchema).max(CAPABILITY_IDS.length).optional(),
  services: z.array(serviceIdSchema).max(SERVICE_IDS.length).optional(),
});
export type RiskRequest = z.infer<typeof riskRequestSchema>;

const levelSchema = z.enum(['low', 'medium', 'high', 'unknown']);
const componentIdSchema = z.enum(['completion', 'scope', 'third_party', 'deployment', 'data']);
const rangeSchema = z.object({ p25: z.number(), median: z.number(), p75: z.number() });
const qualitySchema = z.enum(['official', 'secondary', 'unverified']);

export const riskReportSchema = z.object({
  components: z.array(
    z.object({
      id: componentIdSchema,
      label: z.string(),
      level: levelSchema,
      summary: z.string(),
      evidence: z.array(z.string()),
    }),
  ),
  highest: z.array(componentIdSchema),
  pieces: z.array(z.string()),
  time: z.object({
    daysToFirstRelease: rangeSchema.nullable(),
    releasedSamples: z.number().int(),
    commits: rangeSchema.nullable(),
    finishedSamples: z.number().int(),
    paceBased: z
      .object({
        weeks: rangeSchema,
        effortCommits: rangeSchema,
        effortSamples: z.number().int(),
        commitsPerWeek: z.number(),
        paceSamples: z.number().int(),
      })
      // Optional: estimates stored before the fallback existed have no such field.
      .nullish(),
    explanation: z.array(z.string()),
  }),
  cocomo: z
    .object({
      kloc: rangeSchema,
      samples: z.number().int(),
      effortPersonMonths: z.number(),
      scheduleMonths: z.number(),
      formula: z.string(),
    })
    .nullable(),
  costs: z.array(
    z.object({
      id: z.enum(['demo', 'small_launch']),
      label: z.string(),
      usersPerMonth: z.number().int(),
      requestsPerUser: z.number().int(),
      requests: z.number().int(),
      lines: z.array(
        z.object({
          item: z.string(),
          usd: z.number().nullable(),
          note: z.string(),
          source: z.string(),
          quality: qualitySchema,
        }),
      ),
      knownTotalUsd: z.number(),
      hasUnpriced: z.boolean(),
      fitsFreeTiers: z.boolean(),
    }),
  ),
});
export type RiskReportDto = z.infer<typeof riskReportSchema>;

const detectedSchema = <T extends z.ZodType>(id: T) =>
  z.object({ id, evidence: z.array(z.string()) });

export const riskResponseSchema = z.object({
  model: embeddingModelNameSchema,
  /** What the text (and repo dependencies) suggested, with the words that matched. */
  detected: z.object({
    capabilities: z.array(detectedSchema(capabilityIdSchema)),
    services: z.array(detectedSchema(serviceIdSchema)),
    mentionsDataset: z.boolean(),
  }),
  /** The lists the estimate used: the user's corrections if given, else the detected ones. */
  used: z.object({
    capabilities: z.array(capabilityIdSchema),
    services: z.array(serviceIdSchema),
  }),
  report: riskReportSchema,
  /** Similar projects the data-based parts (completion risk, time) were measured on. */
  similarProjects: z.number().int(),
  /** Why the data-based parts are missing, if they are (e.g. corpus not calibrated). */
  notes: z.array(z.string()),
  catalogueCheckedAt: z.string(),
});
export type RiskResponse = z.infer<typeof riskResponseSchema>;

/** The estimate stored with a tracked project's analysis: the same shape, minus the model. */
export const riskEstimateSchema = riskResponseSchema.omit({ model: true });
export type RiskEstimate = z.infer<typeof riskEstimateSchema>;
