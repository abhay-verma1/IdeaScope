import { listingSchema, tokenResponseSchema } from './schema';
import { parseRateLimitHeaders, RedditRateLimitedError, type RedditRateLimit } from './rate-limit';

export interface RedditListingPage {
  posts: unknown[];
  after: string | null;
  rateLimit: RedditRateLimit | null;
}

/** What the search and refresh runners need from Reddit. Tests pass a fake. */
export interface RedditClient {
  searchSubreddit(
    subreddit: string,
    query: string,
    after: string | null,
    limit: number,
  ): Promise<RedditListingPage>;
  /** Looks up posts by fullname (max 100 per call). Deleted posts are simply missing. */
  fetchPosts(fullnames: string[]): Promise<RedditListingPage>;
}

export interface RedditClientOptions {
  clientId: string;
  clientSecret: string;
  userAgent: string;
  /** Injected for tests. */
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
}

export const REDDIT_API_BASE = 'https://oauth.reddit.com';
export const REDDIT_TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
/** Refresh the token this long before it expires, so a request never races the expiry. */
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
/** Used when a 429 arrives without reset headers. Reddit's window is 10 minutes. */
const FALLBACK_RETRY_MS = 60_000;

export function createRedditClient(options: RedditClientOptions): RedditClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  let token: { value: string; expiresAt: number } | null = null;

  async function getToken(): Promise<string> {
    if (token && token.expiresAt - TOKEN_EXPIRY_MARGIN_MS > now().getTime()) return token.value;

    const basic = Buffer.from(`${options.clientId}:${options.clientSecret}`).toString('base64');
    const res = await doFetch(REDDIT_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'User-Agent': options.userAgent,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) {
      throw new Error(`Reddit token request failed: HTTP ${res.status}`);
    }
    const body = tokenResponseSchema.parse(await res.json());
    token = { value: body.access_token, expiresAt: now().getTime() + body.expires_in * 1000 };
    return token.value;
  }

  async function getListing(
    path: string,
    params: Record<string, string>,
  ): Promise<RedditListingPage> {
    const url = new URL(path, REDDIT_API_BASE);
    // raw_json=1 returns text as written, instead of HTML-escaped (&amp; etc.).
    for (const [k, v] of Object.entries({ ...params, raw_json: '1' })) {
      url.searchParams.set(k, v);
    }

    for (let attempt = 0; ; attempt++) {
      const res = await doFetch(url, {
        headers: { Authorization: `Bearer ${await getToken()}`, 'User-Agent': options.userAgent },
      });
      const rateLimit = parseRateLimitHeaders(res.headers, now());

      if (res.status === 401 && attempt === 0) {
        token = null; // token revoked or expired early: fetch a new one and retry once
        continue;
      }
      if (res.status === 429) {
        throw new RedditRateLimitedError(
          rateLimit?.resetAt ?? new Date(now().getTime() + FALLBACK_RETRY_MS),
        );
      }
      if (!res.ok) {
        // 5xx and other errors propagate; BullMQ retries the job with backoff.
        throw new Error(`Reddit ${url.pathname} failed: HTTP ${res.status}`);
      }

      const listing = listingSchema.parse(await res.json());
      return {
        posts: listing.data.children.filter((c) => c.kind === 't3').map((c) => c.data),
        after: listing.data.after,
        rateLimit,
      };
    }
  }

  return {
    searchSubreddit(subreddit, query, after, limit) {
      return getListing(`/r/${subreddit}/search`, {
        q: query,
        restrict_sr: 'on',
        sort: 'new',
        t: 'all',
        type: 'link',
        limit: String(limit),
        ...(after ? { after } : {}),
      });
    },
    fetchPosts(fullnames) {
      if (fullnames.length > 100) throw new RangeError('fetchPosts takes at most 100 ids');
      return getListing('/api/info', { id: fullnames.join(',') });
    },
  };
}

/**
 * Reddit requires a unique, descriptive User-Agent including the developer's username;
 * generic agents are heavily throttled. Format from Reddit's API rules.
 */
export function buildRedditUserAgent(username: string, version = '0.1.0'): string {
  return `node:ideascope:v${version} (by /u/${username})`;
}
