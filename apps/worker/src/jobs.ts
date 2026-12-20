import { pingJobSchema } from '@ideascope/shared';

export interface PingResult {
  requestedAt: string;
  handledAt: string;
}

export function handlePing(data: unknown, now: Date = new Date()): PingResult {
  const job = pingJobSchema.parse(data);
  return { requestedAt: job.requestedAt, handledAt: now.toISOString() };
}
