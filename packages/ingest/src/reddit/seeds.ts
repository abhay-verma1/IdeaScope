import type { RedditSearchJob } from '@ideascope/shared';

/**
 * Where students talk about their projects: showing them off (SideProject, webdev),
 * asking whether an idea is worth building (learnprogramming, csMajors, developersIndia),
 * and how projects land in hiring (cscareerquestions, resumes).
 */
export const DEFAULT_SUBREDDITS = [
  'SideProject',
  'learnprogramming',
  'cscareerquestions',
  'csMajors',
  'webdev',
  'developersIndia',
  'learnmachinelearning',
  'resumes',
] as const;

export function planRedditSearches(
  terms: readonly string[],
  subreddits: readonly string[],
): RedditSearchJob[] {
  const jobs: RedditSearchJob[] = [];
  for (const subreddit of subreddits) {
    for (const term of terms) {
      jobs.push({ subreddit, term: term.replaceAll('-', ' '), after: null, pagesFetched: 0 });
    }
  }
  return jobs;
}

/** Deterministic job id so re-seeding skips searches already queued or done. */
export function redditJobId(job: Pick<RedditSearchJob, 'subreddit' | 'term'>): string {
  return ['rd', job.subreddit.toLowerCase(), job.term.replaceAll(/[^a-z0-9-]+/gi, '_')].join('|');
}
