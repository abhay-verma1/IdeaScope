import { Octokit } from '@octokit/core';
import { retry } from '@octokit/plugin-retry';
import { throttling } from '@octokit/plugin-throttling';
import {
  COUNT_QUERY,
  countResponseSchema,
  SEARCH_QUERY,
  searchResponseSchema,
  type RateLimit,
  type SearchResponse,
} from './graphql';

export interface SearchPage {
  totalCount: number;
  nodes: unknown[];
  hasNextPage: boolean;
  endCursor: string | null;
  rateLimit: RateLimit;
}

/** What the slice runner needs from GitHub. Tests pass a fake; production uses Octokit. */
export interface GithubSearchClient {
  countRepositories(query: string): Promise<{ totalCount: number; rateLimit: RateLimit }>;
  searchRepositories(query: string, after: string | null, pageSize: number): Promise<SearchPage>;
}

const ThrottledOctokit = Octokit.plugin(throttling, retry);

/**
 * Two layers of rate-limit protection:
 *  1. Octokit's throttling plugin queues requests and, on a 403/429 rate-limit response,
 *     waits for `retry-after` and retries up to twice.
 *  2. The slice runner reads `rateLimit.remaining` from every GraphQL response and pauses
 *     the job (BullMQ delayed job) before the hourly budget runs out. Nothing is lost if
 *     the worker restarts in the meantime.
 */
export function createOctokit(token: string, log: (msg: string) => void) {
  return new ThrottledOctokit({
    auth: token,
    userAgent: 'ideascope-ingest',
    throttle: {
      onRateLimit: (retryAfter, options, _octokit, retryCount) => {
        log(`primary rate limit on ${options.method} ${options.url}; retry in ${retryAfter}s`);
        return retryCount < 2;
      },
      onSecondaryRateLimit: (retryAfter, options, _octokit, retryCount) => {
        log(`secondary rate limit on ${options.method} ${options.url}; retry in ${retryAfter}s`);
        return retryCount < 2;
      },
    },
  });
}
export type GithubOctokit = ReturnType<typeof createOctokit>;

export function createGithubClient(token: string, log: (msg: string) => void): GithubSearchClient {
  const octokit = createOctokit(token, log);

  async function graphql(query: string, variables: Record<string, unknown>): Promise<unknown> {
    try {
      return await octokit.graphql<unknown>(query, variables);
    } catch (error: unknown) {
      // GitHub can return partial data plus errors (e.g. a commit count that timed out).
      // Keep the data; the affected fields are null and the schemas allow that.
      // If there is no data at all (e.g. the whole query timed out), rethrow GitHub's own
      // error so the job retries with a useful message instead of a schema error.
      if (
        error instanceof Error &&
        error.name === 'GraphqlResponseError' &&
        'data' in error &&
        error.data !== null &&
        typeof error.data === 'object'
      ) {
        log(`partial GraphQL response: ${error.message}`);
        return error.data;
      }
      throw error;
    }
  }

  return {
    async countRepositories(q) {
      const data = countResponseSchema.parse(await graphql(COUNT_QUERY, { q }));
      return { totalCount: data.search.repositoryCount, rateLimit: data.rateLimit };
    },
    async searchRepositories(q, after, pageSize) {
      const data: SearchResponse = searchResponseSchema.parse(
        await graphql(SEARCH_QUERY, { q, first: pageSize, after }),
      );
      return {
        totalCount: data.search.repositoryCount,
        nodes: data.search.nodes,
        hasNextPage: data.search.pageInfo.hasNextPage,
        endCursor: data.search.pageInfo.endCursor,
        rateLimit: data.rateLimit,
      };
    },
  };
}
