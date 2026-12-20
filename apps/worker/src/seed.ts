import {
  DEFAULT_FROM_YEAR,
  DEFAULT_MIN_STARS,
  DEFAULT_SEED_TERMS,
  DEFAULT_SUBREDDITS,
  planRedditSearches,
  planSeedSlices,
} from '@ideascope/ingest';
import { Redis } from 'ioredis';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { createIngestQueue, enqueueRedditSearches, enqueueSlices } from './queue';

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'github' },
    terms: { type: 'string' },
    kinds: { type: 'string', default: 'topic,keyword' },
    subreddits: { type: 'string' },
    'from-year': { type: 'string', default: String(DEFAULT_FROM_YEAR) },
    'min-stars': { type: 'string', default: String(DEFAULT_MIN_STARS) },
    'dry-run': { type: 'boolean', default: false },
  },
});

const list = (s: string | undefined) =>
  s
    ?.split(',')
    .map((x) => x.trim())
    .filter(Boolean);

const args = z
  .object({
    source: z.enum(['github', 'reddit']),
    terms: z.array(z.string().min(1)).min(1),
    kinds: z.array(z.enum(['topic', 'keyword'])).min(1),
    subreddits: z.array(z.string().regex(/^[A-Za-z0-9_]{2,21}$/)).min(1),
    fromYear: z.coerce.number().int().min(2008),
    minStars: z.coerce.number().int().nonnegative(),
  })
  .parse({
    source: values.source,
    terms: list(values.terms) ?? [...DEFAULT_SEED_TERMS],
    kinds: list(values.kinds),
    subreddits: list(values.subreddits) ?? [...DEFAULT_SUBREDDITS],
    fromYear: values['from-year'],
    minStars: values['min-stars'],
  });

const githubSlices =
  args.source === 'github'
    ? planSeedSlices({ ...args, today: new Date().toISOString().slice(0, 10) })
    : [];
const redditJobs = args.source === 'reddit' ? planRedditSearches(args.terms, args.subreddits) : [];

if (args.source === 'github') {
  console.log(
    `[seed] github: ${githubSlices.length} slices (${args.terms.length} terms x ${args.kinds.length} kinds x years ${args.fromYear}..now, stars >= ${args.minStars})`,
  );
} else {
  console.log(
    `[seed] reddit: ${redditJobs.length} searches (${args.subreddits.length} subreddits x ${args.terms.length} terms)`,
  );
}

if (values['dry-run']) {
  const preview = [
    ...githubSlices.map((s) => `${s.kind} "${s.term}" ${s.createdFrom}..${s.createdTo}`),
    ...redditJobs.map((j) => `r/${j.subreddit} "${j.term}"`),
  ];
  for (const line of preview.slice(0, 10)) console.log(`  ${line}`);
  if (preview.length > 10) console.log(`  ... and ${preview.length - 10} more`);
} else {
  const redisUrl = z.url({ protocol: /^rediss?$/ }).parse(process.env.REDIS_URL);
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = createIngestQueue(connection);
  try {
    await enqueueSlices(queue, githubSlices);
    await enqueueRedditSearches(queue, redditJobs);
    console.log('[seed] queued. Work already queued or finished is skipped (same job id).');
  } finally {
    await queue.close();
    await connection.quit();
  }
}
