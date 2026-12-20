export interface RedditRateLimit {
  /** Requests left in the current window. Reddit sends this as a float, e.g. "95.0". */
  remaining: number;
  /** When the current window ends and the budget refills. */
  resetAt: Date;
}

/**
 * Reads Reddit's rate-limit headers:
 *   x-ratelimit-remaining: requests left in this window
 *   x-ratelimit-reset:     seconds until the window resets
 * Returns null if either header is missing or not a number.
 */
export function parseRateLimitHeaders(headers: Headers, now: Date): RedditRateLimit | null {
  const remaining = Number.parseFloat(headers.get('x-ratelimit-remaining') ?? '');
  const resetSeconds = Number.parseFloat(headers.get('x-ratelimit-reset') ?? '');
  if (!Number.isFinite(remaining) || !Number.isFinite(resetSeconds)) return null;
  return { remaining, resetAt: new Date(now.getTime() + resetSeconds * 1000) };
}

/** Thrown when Reddit answers 429. The job pauses until `resetAt` instead of failing. */
export class RedditRateLimitedError extends Error {
  constructor(readonly resetAt: Date) {
    super(`Reddit rate limit hit; resets at ${resetAt.toISOString()}`);
    this.name = 'RedditRateLimitedError';
  }
}
