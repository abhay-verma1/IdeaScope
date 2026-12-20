import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const pairSchema = z.object({
  id: z.string().min(1),
  idea: z.object({ title: z.string().min(3), description: z.string().min(20) }),
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  similar: z.boolean(),
  kind: z.enum(['positive', 'hard_negative', 'easy_negative']),
  reason: z.string().min(5),
});
export type Pair = z.infer<typeof pairSchema>;

export const pairsFileSchema = z
  .array(pairSchema)
  .refine(
    (pairs) => new Set(pairs.map((p) => p.id)).size === pairs.length,
    'pair ids must be unique',
  )
  .refine(
    (pairs) => pairs.every((p) => p.similar === (p.kind === 'positive')),
    'similar must be true exactly for positive pairs',
  );

export function loadPairs(path: string): Pair[] {
  return pairsFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
