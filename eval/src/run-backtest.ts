import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cocomoOrganic,
  MIN_REFERENCE_COMMITS,
  MIN_RELEASE_AGE_DAYS,
  quantile,
  sortedAscending,
  summariseBacktest,
  type TimePrediction,
} from '@ideascope/core';
import { createDb } from '@ideascope/db';
import { riskResponseSchema, type RiskResponse } from '@ideascope/shared';
import { z } from 'zod';
import { sample } from './sample';

const here = dirname(fileURLToPath(import.meta.url));
const results = join(here, '..', 'results');
const SAMPLE = 40;
const SEED = 0.42;
const DAYS_PER_MONTH = 30.44;
const API = process.env.API_URL ?? 'http://localhost:4000';
const DEFAULT_DB = 'postgres://ideascope:ideascope@localhost:5432/ideascope';

const candidateSchema = z.object({
  full_name: z.string(),
  summary: z.string(),
  url: z.string(),
  days: z.number(),
});

type Predict = (r: RiskResponse) => TimePrediction['predicted'];

const t1: Predict = (r) => r.report.time.daysToFirstRelease;
const t2: Predict = (r) => {
  const w = r.report.time.paceBased?.weeks;
  return w ? { p25: w.p25 * 7, median: w.median * 7, p75: w.p75 * 7 } : null;
};
const METHODS: [string, Predict][] = [
  ['T1: time to first release', t1],
  ['T2: commits ÷ pace', t2],
  ['Shown in the app (T1, else T2)', (r) => t1(r) ?? t2(r)],
  [
    'T4: COCOMO schedule',
    (r) => {
      const k = r.report.cocomo?.kloc;
      if (!k) return null;
      const days = (kloc: number) => cocomoOrganic(kloc).scheduleMonths * DAYS_PER_MONTH;
      return { p25: days(k.p25), median: days(k.median), p75: days(k.p75) };
    },
  ],
];

async function main() {
  const { sql } = createDb(process.env.DATABASE_URL ?? DEFAULT_DB);
  let repos: z.infer<typeof candidateSchema>[];
  try {
    await sql`select setseed(${SEED})`;
    repos = await sql`
      select g.full_name, d.summary, d.url,
             (extract(epoch from (g.first_release_at - d.source_created_at)) / 86400)::float8 as days
      from github_repos g join documents d on d.id = g.document_id
      where d.duplicate_of_id is null
        and d.summary is not null and length(d.summary) >= 40
        and g.commit_count >= ${MIN_REFERENCE_COMMITS}
        and g.first_release_at >= d.source_created_at + make_interval(days => ${MIN_RELEASE_AGE_DAYS})
      order by d.id`.then((all) => sample(z.array(candidateSchema).parse(all), SAMPLE, SEED));
  } finally {
    await sql.end({ timeout: 5 });
  }

  const rows: { repo: string; actualDays: number; response: RiskResponse }[] = [];
  for (const r of repos) {
    const res = await fetch(`${API}/risk`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(process.env.INTERNAL_API_SECRET
          ? { 'x-internal-secret': process.env.INTERNAL_API_SECRET }
          : {}),
      },
      body: JSON.stringify({
        idea: {
          title: r.full_name.split('/')[1]!.replace(/[-_]/g, ' ').padEnd(3, '.'),
          description: r.summary.slice(0, 5000),
          features: [],
          techStack: [],
          githubUrl: r.url,
        },
      }),
    });
    if (!res.ok) throw new Error(`${r.full_name}: HTTP ${res.status} ${await res.text()}`);
    rows.push({
      repo: r.full_name,
      actualDays: r.days,
      response: riskResponseSchema.parse(await res.json()),
    });
    process.stdout.write('.');
  }
  console.log();

  const summaries = METHODS.map(([name, predict]) => ({
    name,
    ...summariseBacktest(
      rows.map((r) => ({ actualDays: r.actualDays, predicted: predict(r.response) })),
    ),
  }));

  mkdirSync(results, { recursive: true });
  writeFileSync(
    join(results, 'backtest.json'),
    JSON.stringify(
      {
        summaries,
        repos: rows.map((r) => ({
          repo: r.repo,
          actualDays: r.actualDays,
          similarProjects: r.response.similarProjects,
          predicted: Object.fromEntries(METHODS.map(([n, p]) => [n, p(r.response)])),
        })),
      },
      null,
      2,
    ),
  );

  const pct = (x: number | null) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
  const num = (x: number | null) => (x === null ? 'n/a' : x.toFixed(2));
  const actual = sortedAscending(rows.map((r) => r.actualDays));
  const md = [
    '# Time backtest results',
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} by \`pnpm --filter @ideascope/eval backtest\`.`,
    `${rows.length} repos drawn at random (seed ${SEED}) from canonical repos with ${MIN_REFERENCE_COMMITS}+ commits and a first release at least ${MIN_RELEASE_AGE_DAYS} days after creation. Median actual time to first release: ${actual.length ? Math.round(quantile(actual, 0.5)) : 'n/a'} days.`,
    '',
    '| Method | Answered | Actual inside p25–p75 | Median abs. log error | Median predicted ÷ actual |',
    '| --- | --- | --- | --- | --- |',
    ...summaries.map(
      (s) =>
        `| ${s.name} | ${s.answered} of ${s.repos} | ${pct(s.coverage)} | ${num(s.medianAbsLogError)} | ${num(s.medianRatio)} |`,
    ),
    '',
    'A log error of 0.69 means typically off by a factor of 2. An honest p25–p75 range should contain the actual value about half the time.',
    '',
  ].join('\n');
  writeFileSync(join(results, 'backtest.md'), md);
  console.log(md);
}

await main();
