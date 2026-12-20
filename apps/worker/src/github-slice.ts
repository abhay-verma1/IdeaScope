import { runSearchSlice, type SliceDeps, type SliceOutcome } from '@ideascope/ingest';
import { githubSearchSliceSchema } from '@ideascope/shared';
import { DelayedError, UnrecoverableError, type Job } from 'bullmq';

export const RESUME_BUFFER_MS = 5_000;

export type SliceJob = Pick<Job, 'data' | 'updateData' | 'moveToDelayed'>;

export type SliceServices = Omit<SliceDeps, 'github' | 'saveCursor' | 'log'> & {
  github: SliceDeps['github'] | null;
};

export async function handleGithubSlice(
  job: SliceJob,
  token: string | undefined,
  services: SliceServices,
  log: (message: string) => void,
): Promise<SliceOutcome> {
  const slice = githubSearchSliceSchema.parse(job.data);
  if (!services.github) {
    throw new UnrecoverableError('GITHUB_TOKEN is not set; cannot run GitHub ingestion');
  }

  const outcome = await runSearchSlice(slice, {
    ...services,
    github: services.github,
    saveCursor: (cursor) => job.updateData({ ...slice, cursor }),
    log,
  });

  if (outcome.kind === 'paused') {
    const resumeAt = outcome.resumeAt.getTime() + RESUME_BUFFER_MS;
    log(`rate limit low; pausing slice until ${new Date(resumeAt).toISOString()}`);
    await job.moveToDelayed(resumeAt, token);
    throw new DelayedError();
  }
  return outcome;
}
