import {
  runRedditRefresh,
  runRedditSearch,
  type RedditClient,
  type RedditRefreshDeps,
  type RedditRefreshOutcome,
  type RedditSearchDeps,
  type RedditSearchOutcome,
} from '@ideascope/ingest';
import { redditSearchJobSchema } from '@ideascope/shared';
import { DelayedError, UnrecoverableError } from 'bullmq';
import { RESUME_BUFFER_MS, type SliceJob } from './github-slice';

export type RedditSearchServices = Omit<RedditSearchDeps, 'reddit' | 'saveProgress' | 'log'> & {
  reddit: RedditClient | null;
};

export type RedditRefreshServices = Omit<RedditRefreshDeps, 'reddit' | 'log'> & {
  reddit: RedditClient | null;
};

const NOT_CONFIGURED =
  'Reddit is not configured (REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, REDDIT_USERNAME)';

export async function handleRedditSearch(
  job: SliceJob,
  token: string | undefined,
  services: RedditSearchServices,
  log: (message: string) => void,
): Promise<RedditSearchOutcome> {
  const data = redditSearchJobSchema.parse(job.data);
  if (!services.reddit) throw new UnrecoverableError(NOT_CONFIGURED);

  const outcome = await runRedditSearch(data, {
    ...services,
    reddit: services.reddit,
    saveProgress: (after, pagesFetched) => job.updateData({ ...data, after, pagesFetched }),
    log,
  });

  if (outcome.kind === 'paused') {
    const resumeAt = outcome.resumeAt.getTime() + RESUME_BUFFER_MS;
    log(
      `Reddit rate limit low; pausing r/${data.subreddit} until ${new Date(resumeAt).toISOString()}`,
    );
    await job.moveToDelayed(resumeAt, token);
    throw new DelayedError();
  }
  return outcome;
}

export async function handleRedditRefresh(
  services: RedditRefreshServices,
  log: (message: string) => void,
): Promise<RedditRefreshOutcome> {
  if (!services.reddit) throw new UnrecoverableError(NOT_CONFIGURED);
  return runRedditRefresh({ ...services, reddit: services.reddit, log });
}
