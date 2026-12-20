import type { NormalizedRedditPost, RedditSearchJob } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import {
  buildRedditUserAgent,
  createRedditClient,
  type RedditClient,
  type RedditListingPage,
} from './client';
import { prepareRedditPost } from './filter';
import { redditPost } from './fixtures';
import { parseRateLimitHeaders, RedditRateLimitedError } from './rate-limit';
import { runRedditRefresh } from './refresh';
import {
  buildRedditQuery,
  REDDIT_MAX_PAGES,
  REDDIT_RATE_LIMIT_FLOOR,
  runRedditSearch,
  type RedditSearchDeps,
} from './search';
import { planRedditSearches, redditJobId } from './seeds';

const NOW = new Date('2026-10-27T12:00:00Z');

describe('parseRateLimitHeaders', () => {
  it('parses remaining and turns reset seconds into a date', () => {
    const headers = new Headers({ 'x-ratelimit-remaining': '95.0', 'x-ratelimit-reset': '30' });
    expect(parseRateLimitHeaders(headers, NOW)).toEqual({
      remaining: 95,
      resetAt: new Date('2026-10-27T12:00:30Z'),
    });
  });

  it('returns null when headers are missing', () => {
    expect(parseRateLimitHeaders(new Headers(), NOW)).toBeNull();
  });
});

describe('prepareRedditPost', () => {
  it('normalises a good post and drops fields we do not keep', () => {
    const result = prepareRedditPost(redditPost());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { contentHash, ...rest } = result.post;
    expect(contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rest).toEqual({
      externalId: 't3_1abcde',
      subreddit: 'SideProject',
      title: 'I built a kanban board with real-time sync for my portfolio',
      bodyText:
        'I built a kanban board with real-time sync for my portfolio\n\nIt uses websockets and Postgres. Looking for feedback on whether this is a good portfolio project. Repo',
      url: 'https://www.reddit.com/r/SideProject/comments/1abcde/i_built_a_kanban_board/',
      linkUrl: null,
      score: 25,
      numComments: 9,
      createdAt: new Date('2025-02-01T12:00:00Z'),
    });
    expect(JSON.stringify(result.post)).not.toContain('alice"');
  });

  it('keeps the target URL of link posts', () => {
    const result = prepareRedditPost(
      redditPost({ is_self: false, selftext: '', url: 'https://github.com/alice/kanban' }),
    );
    expect(result.ok && result.post.linkUrl).toBe('https://github.com/alice/kanban');
  });

  it.each([
    { reason: 'invalid_payload', raw: { name: 'not-a-fullname' } },
    { reason: 'removed', raw: redditPost({ removed_by_category: 'moderator' }) },
    { reason: 'removed', raw: redditPost({ selftext: '[deleted]' }) },
    { reason: 'stickied', raw: redditPost({ stickied: true }) },
    { reason: 'nsfw', raw: redditPost({ over_18: true }) },
    { reason: 'low_score', raw: redditPost({ score: 1 }) },
    { reason: 'too_short', raw: redditPost({ title: 'Kanban?', selftext: '' }) },
    {
      reason: 'not_english',
      raw: redditPost({
        title: 'Hice un tablero kanban',
        selftext:
          'Este proyecto es una aplicación para organizar tareas con columnas y tarjetas. Usa websockets para que los cambios se vean en tiempo real y guarda los datos en Postgres. Me gustaría saber si sirve como proyecto para el portafolio y qué le agregarían ustedes.',
      }),
    },
  ])('rejects with reason $reason', ({ reason, raw }) => {
    expect(prepareRedditPost(raw)).toMatchObject({ ok: false, reason });
  });
});

describe('buildRedditQuery', () => {
  it('quotes the phrase and requires a project-context word', () => {
    expect(buildRedditQuery('todo-app')).toBe(
      '"todo app" (project OR projects OR built OR building OR portfolio OR resume OR idea)',
    );
  });
});

function json(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}
const tokenBody = { access_token: 'tok-1', token_type: 'bearer', expires_in: 86400 };
const listing = (children: unknown[], after: string | null = null) => ({
  kind: 'Listing',
  data: { after, children: children.map((data) => ({ kind: 't3', data })) },
});

function fakeFetch(responses: Response[]) {
  const calls: { url: string; headers: Headers }[] = [];
  const fn: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    calls.push({ url, headers: new Headers(init?.headers) });
    const next = responses.shift();
    if (!next) throw new Error('no more fake responses');
    return Promise.resolve(next);
  };
  return { fn, calls };
}

describe('createRedditClient', () => {
  const base = { clientId: 'id', clientSecret: 'secret', userAgent: buildRedditUserAgent('bob') };

  it('authenticates once, sends the user agent, and passes search params', async () => {
    const { fn, calls } = fakeFetch([
      json(tokenBody),
      json(listing([redditPost()], 't3_next'), {
        headers: { 'x-ratelimit-remaining': '99', 'x-ratelimit-reset': '600' },
      }),
      json(listing([])),
    ]);
    const client = createRedditClient({ ...base, fetch: fn, now: () => NOW });

    const page = await client.searchSubreddit('SideProject', '"kanban"', null, 100);
    await client.searchSubreddit('SideProject', '"kanban"', 't3_next', 100);

    expect(calls.filter((c) => c.url.includes('access_token'))).toHaveLength(1);
    expect(calls[1]!.headers.get('user-agent')).toBe('node:ideascope:v0.1.0 (by /u/bob)');
    expect(calls[1]!.headers.get('authorization')).toBe('Bearer tok-1');
    const url = new URL(calls[1]!.url);
    expect(url.pathname).toBe('/r/SideProject/search');
    expect(url.searchParams.get('restrict_sr')).toBe('on');
    expect(url.searchParams.get('sort')).toBe('new');
    expect(url.searchParams.get('raw_json')).toBe('1');
    expect(new URL(calls[2]!.url).searchParams.get('after')).toBe('t3_next');
    expect(page.after).toBe('t3_next');
    expect(page.rateLimit?.remaining).toBe(99);
  });

  it('refreshes the token and retries once on 401', async () => {
    const { fn, calls } = fakeFetch([
      json(tokenBody),
      json({}, { status: 401 }),
      json({ ...tokenBody, access_token: 'tok-2' }),
      json(listing([])),
    ]);
    const client = createRedditClient({ ...base, fetch: fn, now: () => NOW });
    await client.fetchPosts(['t3_a']);
    expect(calls[3]!.headers.get('authorization')).toBe('Bearer tok-2');
  });

  it('throws RedditRateLimitedError with the reset time on 429', async () => {
    const { fn } = fakeFetch([
      json(tokenBody),
      json(
        {},
        { status: 429, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '120' } },
      ),
    ]);
    const client = createRedditClient({ ...base, fetch: fn, now: () => NOW });
    const error = await client.fetchPosts(['t3_a']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RedditRateLimitedError);
    expect((error as RedditRateLimitedError).resetAt).toEqual(new Date('2026-10-27T12:02:00Z'));
  });

  it('refuses more than 100 ids per info call', () => {
    const client = createRedditClient({ ...base, fetch: fakeFetch([]).fn });
    expect(() => client.fetchPosts(Array.from({ length: 101 }, (_, i) => `t3_${i}`))).toThrow(
      RangeError,
    );
  });
});

const job: RedditSearchJob = {
  subreddit: 'SideProject',
  term: 'kanban',
  after: null,
  pagesFetched: 0,
};
const plenty = { remaining: 90, resetAt: NOW };

function searchDeps(pages: (RedditListingPage | Error)[]) {
  const calls = {
    after: [] as (string | null)[],
    progress: [] as [string | null, number][],
    dedupe: 0,
  };
  const stored: NormalizedRedditPost[] = [];
  const reddit: RedditClient = {
    searchSubreddit: (_s, _q, after) => {
      calls.after.push(after);
      const next = pages.shift();
      if (!next) throw new Error('no more pages');
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    fetchPosts: () => Promise.reject(new Error('unused')),
  };
  const deps: RedditSearchDeps = {
    reddit,
    upsertPost: (p) => {
      stored.push(p);
      return Promise.resolve({ inserted: true });
    },
    recomputeDuplicates: () => {
      calls.dedupe++;
      return Promise.resolve();
    },
    saveProgress: (after, n) => {
      calls.progress.push([after, n]);
      return Promise.resolve();
    },
    log: () => {},
  };
  return { deps, calls, stored };
}

describe('runRedditSearch', () => {
  it('pages until Reddit runs out, filtering as it goes', async () => {
    const { deps, calls, stored } = searchDeps([
      {
        posts: [redditPost({ name: 't3_a' }), redditPost({ name: 't3_b', over_18: true })],
        after: 't3_b',
        rateLimit: plenty,
      },
      { posts: [redditPost({ name: 't3_c' })], after: null, rateLimit: plenty },
    ]);
    const outcome = await runRedditSearch(job, deps);

    expect(outcome).toEqual({
      kind: 'completed',
      pages: 2,
      inserted: 2,
      updated: 0,
      rejected: { nsfw: 1 },
    });
    expect(stored.map((p) => p.externalId)).toEqual(['t3_a', 't3_c']);
    expect(calls.after).toEqual([null, 't3_b']);
    expect(calls.progress).toEqual([
      ['t3_b', 1],
      [null, 2],
    ]);
    expect(calls.dedupe).toBe(1);
  });

  it('stops at the page cap', async () => {
    const pages = Array.from({ length: REDDIT_MAX_PAGES + 3 }, (_, i) => ({
      posts: [],
      after: `t3_p${i}`,
      rateLimit: plenty,
    }));
    const { deps, calls } = searchDeps(pages);
    expect(await runRedditSearch(job, deps)).toMatchObject({
      kind: 'completed',
      pages: REDDIT_MAX_PAGES,
    });
    expect(calls.after).toHaveLength(REDDIT_MAX_PAGES);
  });

  it('resumes from saved progress', async () => {
    const { deps, calls } = searchDeps([{ posts: [], after: null, rateLimit: plenty }]);
    await runRedditSearch({ ...job, after: 't3_saved', pagesFetched: 4 }, deps);
    expect(calls.after).toEqual(['t3_saved']);
    expect(calls.progress).toEqual([[null, 5]]);
  });

  it('pauses when the budget runs low', async () => {
    const low = {
      remaining: REDDIT_RATE_LIMIT_FLOOR - 1,
      resetAt: new Date('2026-10-27T12:05:00Z'),
    };
    const { deps, calls } = searchDeps([{ posts: [], after: 't3_x', rateLimit: low }]);
    expect(await runRedditSearch(job, deps)).toEqual({ kind: 'paused', resumeAt: low.resetAt });
    expect(calls.progress).toEqual([['t3_x', 1]]);
    expect(calls.dedupe).toBe(0);
  });

  it('pauses on a 429 instead of failing', async () => {
    const resetAt = new Date('2026-10-27T12:10:00Z');
    const { deps } = searchDeps([new RedditRateLimitedError(resetAt)]);
    expect(await runRedditSearch(job, deps)).toEqual({ kind: 'paused', resumeAt: resetAt });
  });

  it('lets other errors propagate so the queue retries', async () => {
    const { deps } = searchDeps([new Error('HTTP 503')]);
    await expect(runRedditSearch(job, deps)).rejects.toThrow('HTTP 503');
  });
});

describe('runRedditRefresh', () => {
  it('deletes posts that are missing or removed and marks the rest checked', async () => {
    const batches = [['t3_alive', 't3_removed', 't3_gone'], []];
    const deleted: string[][] = [];
    const marked: string[][] = [];
    const outcome = await runRedditRefresh({
      reddit: {
        searchSubreddit: () => Promise.reject(new Error('unused')),
        fetchPosts: () =>
          Promise.resolve({
            posts: [
              redditPost({ name: 't3_alive' }),
              redditPost({ name: 't3_removed', removed_by_category: 'author' }),
            ],
            after: null,
            rateLimit: plenty,
          }),
      },
      listToRefresh: () => Promise.resolve(batches.shift() ?? []),
      markChecked: (ids) => {
        marked.push(ids);
        return Promise.resolve();
      },
      deleteDocuments: (ids) => {
        deleted.push(ids);
        return Promise.resolve(ids.length);
      },
      now: () => NOW,
      log: () => {},
    });

    expect(deleted).toEqual([['t3_removed', 't3_gone']]);
    expect(marked).toEqual([['t3_alive']]);
    expect(outcome).toEqual({ checked: 3, deleted: 2, stoppedForRateLimit: false });
  });

  it('only asks for posts not checked in the last 7 days', async () => {
    let cutoff: Date | null = null;
    await runRedditRefresh({
      reddit: {
        searchSubreddit: () => Promise.reject(new Error()),
        fetchPosts: () => Promise.reject(new Error()),
      },
      listToRefresh: ({ checkedBefore }) => {
        cutoff = checkedBefore;
        return Promise.resolve([]);
      },
      markChecked: () => Promise.resolve(),
      deleteDocuments: () => Promise.resolve(0),
      now: () => NOW,
      log: () => {},
    });
    expect(cutoff).toEqual(new Date('2026-10-20T12:00:00Z'));
  });
});

describe('planRedditSearches / redditJobId', () => {
  it('plans one search per subreddit x term with spaces in terms', () => {
    const plan = planRedditSearches(['todo-app', 'rag'], ['SideProject', 'webdev']);
    expect(plan).toHaveLength(4);
    expect(plan[0]).toEqual({
      subreddit: 'SideProject',
      term: 'todo app',
      after: null,
      pagesFetched: 0,
    });
  });

  it('builds stable ids without ":"', () => {
    expect(redditJobId({ subreddit: 'SideProject', term: 'todo app' })).toBe(
      'rd|sideproject|todo_app',
    );
  });
});
