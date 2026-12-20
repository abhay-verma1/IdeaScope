import { RedditRateLimitedError, type RedditClient } from '@ideascope/ingest';
import { DelayedError, UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { RESUME_BUFFER_MS, type SliceJob } from './github-slice';
import { handleRedditRefresh, handleRedditSearch, type RedditSearchServices } from './reddit-jobs';

const RESET_AT = new Date('2026-10-27T12:10:00Z');
const data = { subreddit: 'SideProject', term: 'kanban', after: null, pagesFetched: 0 };

function fakeJob() {
  const job = {
    data,
    updateData: vi.fn(() => Promise.resolve()),
    moveToDelayed: vi.fn(() => Promise.resolve()),
  };
  return job as typeof job & SliceJob;
}

function services(reddit: RedditClient | null): RedditSearchServices {
  return {
    reddit,
    upsertPost: () => Promise.resolve({ inserted: true }),
    recomputeDuplicates: () => Promise.resolve(),
  };
}

const rateLimited: RedditClient = {
  searchSubreddit: () => Promise.reject(new RedditRateLimitedError(RESET_AT)),
  fetchPosts: () => Promise.reject(new Error('unused')),
};

describe('handleRedditSearch', () => {
  it('fails permanently when Reddit is not configured', async () => {
    await expect(
      handleRedditSearch(fakeJob(), 't', services(null), () => {}),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('parks the job until the Reddit window resets', async () => {
    const job = fakeJob();
    await expect(
      handleRedditSearch(job, 't', services(rateLimited), () => {}),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(RESET_AT.getTime() + RESUME_BUFFER_MS, 't');
  });
});

describe('handleRedditRefresh', () => {
  it('fails permanently when Reddit is not configured', async () => {
    await expect(
      handleRedditRefresh(
        {
          reddit: null,
          listToRefresh: () => Promise.resolve([]),
          markChecked: () => Promise.resolve(),
          deleteDocuments: () => Promise.resolve(0),
          now: () => new Date(),
        },
        () => {},
      ),
    ).rejects.toBeInstanceOf(UnrecoverableError);
  });
});
