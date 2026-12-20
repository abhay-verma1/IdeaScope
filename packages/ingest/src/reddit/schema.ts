import { z } from 'zod';

export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('bearer'),
  expires_in: z.number().positive(),
});

export const listingSchema = z.object({
  kind: z.literal('Listing'),
  data: z.object({
    after: z.string().nullable(),
    children: z.array(z.object({ kind: z.string(), data: z.unknown() })),
  }),
});

export const redditPostSchema = z.object({
  name: z.string().regex(/^t3_[a-z0-9]+$/),
  subreddit: z.string().min(1),
  title: z.string(),
  selftext: z.string().default(''),
  score: z.number().int(),
  num_comments: z.number().int().nonnegative(),
  created_utc: z.number().positive(),
  permalink: z.string().startsWith('/r/'),
  url: z.string().nullable().optional(),
  is_self: z.boolean(),
  over_18: z.boolean(),
  stickied: z.boolean(),
  removed_by_category: z.string().nullable().optional(),
});
export type RedditPost = z.infer<typeof redditPostSchema>;
