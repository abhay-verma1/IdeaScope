import type { NormalizedRedditPost } from '@ideascope/shared';
import { contentHash } from '../text/hash';
import { looksEnglish } from '../text/language';
import { cleanReadme } from '@ideascope/core';
import { redditPostSchema, type RedditPost } from './schema';

/** Posts at or below this score are mostly spam or got no traction. */
export const MIN_REDDIT_SCORE = 2;
/** Title + text shorter than this is too little to compare against an idea. */
export const MIN_REDDIT_TEXT_CHARS = 40;
/** Only an excerpt of the post body is stored, never the full text. */
export const MAX_REDDIT_BODY_CHARS = 4_000;

export const REDDIT_REJECT_REASONS = [
  'invalid_payload',
  'removed',
  'stickied',
  'nsfw',
  'low_score',
  'too_short',
  'not_english',
] as const;
export type RedditRejectReason = (typeof REDDIT_REJECT_REASONS)[number];

export type PrepareRedditResult =
  { ok: true; post: NormalizedRedditPost } | { ok: false; reason: RedditRejectReason };

const REMOVED_MARKERS = new Set(['[removed]', '[deleted]']);

/** True if the post was taken down by its author, a moderator, or Reddit. */
export function isRemovedPost(post: RedditPost): boolean {
  return (
    (post.removed_by_category ?? null) !== null ||
    REMOVED_MARKERS.has(post.selftext.trim()) ||
    post.title === '[deleted by user]'
  );
}

export function prepareRedditPost(raw: unknown): PrepareRedditResult {
  const parsed = redditPostSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid_payload' };
  const p = parsed.data;

  if (isRemovedPost(p)) return { ok: false, reason: 'removed' };
  if (p.stickied) return { ok: false, reason: 'stickied' };
  if (p.over_18) return { ok: false, reason: 'nsfw' };
  if (p.score < MIN_REDDIT_SCORE) return { ok: false, reason: 'low_score' };

  // Reddit self-text is markdown, so the README cleaner applies as is.
  const excerpt = cleanReadme(p.selftext).slice(0, MAX_REDDIT_BODY_CHARS);
  const bodyText = excerpt ? `${p.title.trim()}\n\n${excerpt}` : p.title.trim();
  if (bodyText.length < MIN_REDDIT_TEXT_CHARS) return { ok: false, reason: 'too_short' };
  if (!looksEnglish(bodyText)) return { ok: false, reason: 'not_english' };

  const linkUrl = !p.is_self && p.url && URL.canParse(p.url) ? p.url : null;

  return {
    ok: true,
    post: {
      externalId: p.name,
      subreddit: p.subreddit,
      title: p.title.trim(),
      bodyText,
      contentHash: contentHash(bodyText),
      url: `https://www.reddit.com${p.permalink}`,
      linkUrl,
      score: p.score,
      numComments: p.num_comments,
      createdAt: new Date(p.created_utc * 1000),
    },
  };
}
