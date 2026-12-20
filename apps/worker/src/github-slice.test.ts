import type { GithubSearchClient } from '@ideascope/ingest';
import { DelayedError, UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import {
  handleGithubSlice,
  RESUME_BUFFER_MS,
  type SliceJob,
  type SliceServices,
} from './github-slice';

const RESET_AT = new Date('2026-10-27T15:00:00Z');
const sliceData = {
  kind: 'topic',
  term: 'rag',
  minStars: 5,
  createdFrom: '2024-01-01',
  createdTo: '2024-12-31',
  cursor: null,
};

function fakeJob(data: unknown = sliceData) {
  const job = {
    data,
    updateData: vi.fn(() => Promise.resolve()),
    moveToDelayed: vi.fn(() => Promise.resolve()),
  };
  return job as typeof job & SliceJob;
}

function services(github: GithubSearchClient | null): SliceServices {
  return {
    github,
    upsertRepo: () => Promise.resolve({ inserted: true }),
    recomputeDuplicates: () => Promise.resolve(),
    enqueueSlices: () => Promise.resolve(),
  };
}

const lowBudget: GithubSearchClient = {
  countRepositories: () =>
    Promise.resolve({ totalCount: 10, rateLimit: { cost: 1, remaining: 3, resetAt: RESET_AT } }),
  searchRepositories: () => Promise.reject(new Error('should not fetch')),
};

const noop = () => {};

describe('handleGithubSlice', () => {
  it('fails permanently when no GitHub token is configured', async () => {
    await expect(handleGithubSlice(fakeJob(), 'tok', services(null), noop)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it('rejects malformed job data', async () => {
    await expect(
      handleGithubSlice(fakeJob({ term: 'rag' }), 'tok', services(lowBudget), noop),
    ).rejects.toThrow();
  });

  it('parks the job until the rate limit resets instead of failing it', async () => {
    const job = fakeJob();
    await expect(handleGithubSlice(job, 'tok', services(lowBudget), noop)).rejects.toBeInstanceOf(
      DelayedError,
    );
    expect(job.moveToDelayed).toHaveBeenCalledWith(RESET_AT.getTime() + RESUME_BUFFER_MS, 'tok');
  });
});
