import {
  documents,
  getCorpusStats,
  recomputeDuplicates,
  schema,
  upsertGithubRepo,
} from '@ideascope/db';
import { createTestDb } from '@ideascope/db/testing';
import { buildSearchQuery, createGithubClient, runSearchSlice } from '@ideascope/ingest';
import { githubSearchSliceSchema, type GithubSearchSlice } from '@ideascope/shared';
import { desc, eq } from 'drizzle-orm';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    term: { type: 'string', default: 'expense-tracker' },
    kind: { type: 'string', default: 'topic' },
    from: { type: 'string', default: '2025-01-01' },
    to: { type: 'string', default: '2025-03-31' },
    'min-stars': { type: 'string', default: '5' },
  },
});

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.error('GITHUB_TOKEN is not set. Add it to the .env file at the repo root.');
  process.exit(1);
}

const slice = githubSearchSliceSchema.parse({
  kind: values.kind,
  term: values.term,
  minStars: Number(values['min-stars']),
  createdFrom: values.from,
  createdTo: values.to,
  cursor: null,
});

const log = (m: string) => console.log(`  ${m}`);
const { db, close } = await createTestDb();
const children: GithubSearchSlice[] = [];

console.log(`query: ${buildSearchQuery(slice)}`);
const outcome = await runSearchSlice(slice, {
  github: createGithubClient(token, log),
  upsertRepo: (repo) => upsertGithubRepo(db, repo),
  recomputeDuplicates: () => recomputeDuplicates(db),
  enqueueSlices: (s) => {
    children.push(...s);
    return Promise.resolve();
  },
  saveCursor: () => Promise.resolve(),
  log,
});

console.log('\noutcome:', JSON.stringify(outcome, null, 2));
if (outcome.kind === 'split') {
  console.log('Slice too big for one query; the worker would queue these instead:');
  for (const c of children) console.log(`  ${c.createdFrom}..${c.createdTo}`);
  console.log('Try a narrower --from/--to range for the smoke test.');
}

console.log('\ncorpus stats:', JSON.stringify(await getCorpusStats(db), null, 2));

const sample = await db
  .select({
    name: schema.githubRepos.fullName,
    stars: schema.githubRepos.stars,
    commits: schema.githubRepos.commitCount,
    readmeChars: documents.bodyText,
  })
  .from(documents)
  .innerJoin(schema.githubRepos, eq(schema.githubRepos.documentId, documents.id))
  .orderBy(desc(schema.githubRepos.stars))
  .limit(5);

console.log('\ntop stored repos:');
for (const r of sample) {
  console.log(
    `  ${r.name}  stars=${r.stars} commits=${r.commits ?? '?'} readme=${r.readmeChars.length} chars`,
  );
}
await close();
