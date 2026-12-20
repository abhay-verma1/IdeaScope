import { getCorpusStats, recomputeDuplicates, upsertRedditPost } from '@ideascope/db';
import { createTestDb } from '@ideascope/db/testing';
import {
  buildRedditQuery,
  buildRedditUserAgent,
  createRedditClient,
  runRedditSearch,
} from '@ideascope/ingest';
import { redditSearchJobSchema } from '@ideascope/shared';
import { parseArgs } from 'node:util';
import { loadEnv, redditCredentials } from './env';

const { values } = parseArgs({
  options: {
    subreddit: { type: 'string', default: 'SideProject' },
    term: { type: 'string', default: 'kanban' },
  },
});

// Only the Reddit part of the env matters here; placeholders satisfy the rest.
const env = loadEnv({
  REDIS_URL: 'redis://unused:6379',
  DATABASE_URL: 'postgres://unused/unused',
  ...process.env,
});
const creds = redditCredentials(env);
if (!creds) {
  console.error('Set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET and REDDIT_USERNAME in .env first.');
  process.exit(1);
}

const job = redditSearchJobSchema.parse({ subreddit: values.subreddit, term: values.term });
const { db, close } = await createTestDb();
const stored: string[] = [];

console.log(`r/${job.subreddit} query: ${buildRedditQuery(job.term)}`);
const outcome = await runRedditSearch(job, {
  reddit: createRedditClient({
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    userAgent: buildRedditUserAgent(creds.username),
  }),
  upsertPost: async (post) => {
    stored.push(`${post.score.toString().padStart(5)}  ${post.title.slice(0, 90)}`);
    return upsertRedditPost(db, post);
  },
  recomputeDuplicates: () => recomputeDuplicates(db),
  saveProgress: () => Promise.resolve(),
  log: (m) => console.log(`  ${m}`),
});

console.log('\noutcome:', JSON.stringify(outcome, null, 2));
console.log('\ncorpus stats:', JSON.stringify(await getCorpusStats(db), null, 2));
console.log('\nsample of stored posts (score, title):');
for (const line of stored.slice(0, 10)) console.log(`  ${line}`);
await close();
