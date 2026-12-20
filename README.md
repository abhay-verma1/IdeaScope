# IdeaScope

Check how unique and interview-worthy a software project idea is, using evidence from GitHub
repositories and optional Reddit discussions. Reports compare nearby projects, show trends,
and estimate risk, effort and cost. GitHub sign-in enables progress tracking.

The Next.js web app calls a Fastify API. A worker collects and embeds projects in Postgres
with pgvector. See the [evaluation](docs/evaluation.md) for measured accuracy and limitations.

## Run everything (Docker)

```bash
docker compose up --build
```

| Service   | URL                                  |
| --------- | ------------------------------------ |
| Web       | http://localhost:3000                |
| API       | http://localhost:4000/health         |
| Readiness | http://localhost:4000/health/ready   |
| Postgres  | localhost:5432 (ideascope/ideascope) |
| Redis     | localhost:6379                       |

Compose starts Ollama and downloads the default model on first use. A fresh database has no
projects to compare. Follow [GitHub ingestion](#corpus-ingestion-github) before testing reports.

**NVIDIA GPU (optional, much faster embedding):** add the GPU override, which hands the
GPU to Ollama. On an RTX 4050 laptop GPU, nomic-embed-text went from about 3,200 to about
30,000 documents per hour of embedding time.

```bash
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up -d
```

**Browse the data:** `pnpm db:studio` opens Drizzle Studio at https://local.drizzle.studio, a
table viewer over the local database (repos are in `documents` + `github_repos`, vectors in
`embeddings`, tracked projects in `projects` + `project_analyses`). It runs on your machine;
the page only talks to a local server on port 4983.

## Develop without Docker for the apps

```bash
pnpm install
docker compose up postgres redis   # just the databases
cp .env.example .env
pnpm dev                           # api :4000, web :3000, worker
```

## Checks

```bash
pnpm check   # format, lint, typecheck, test
pnpm build
```

## Corpus ingestion (GitHub)

1. Put a GitHub token in `.env` (`GITHUB_TOKEN=...`; read-only access to public repos is enough).
2. Quick live check with no Docker needed (in-memory Postgres):
   `pnpm --filter @ideascope/worker smoke --term kanban --from 2025-01-01 --to 2025-03-31`
3. Full crawl, with the stack running:
   `docker compose run --rm worker node apps/worker/dist/seed.js` (add `--dry-run` to preview)
4. Watch progress: `GET http://localhost:4000/corpus/stats`
5. Add search terms later without re-running everything:
   `docker compose run --rm worker node apps/worker/dist/seed.js --terms habit-tracker,chess`

**Continuous crawl:** while the worker runs with a `GITHUB_TOKEN`, a scheduled job
(`crawl-recent`, once a day) queues a search for every seed term over repos created in the
last 90 days. New repos enter the corpus as they reach 5 stars (often weeks after creation),
and recent repos' stars, commits and releases are refreshed. About 120 search slices a day,
well inside GitHub's search limit. Older repos are not re-crawled automatically; re-run the
seed for that.

How it works:

- **Slices.** Each search term (as a GitHub topic and as a name/description keyword) is
  searched one creation year at a time. GitHub returns at most 1,000 results per query, so
  a slice with more is split in half by date, recursively, until every piece fits.
- **One request per 25 repos.** GraphQL returns metadata, topics, commit count, first release
  and README text together, instead of 3–4 REST calls per repo.
- **Rate limits.** Octokit retries on rate-limit responses. Each job also reads the remaining
  hourly budget from every response and parks itself (BullMQ delayed job) until the reset,
  with its pagination cursor saved, so it resumes on the next page.
- **Noise filtering.** Forks, mirrors, templates, awesome-lists, missing or very short
  READMEs, unchanged starter-template READMEs (Create React App, Vite, Next.js...) and
  non-English READMEs are dropped. Each job's result counts how many were dropped and why.
- **Deduplication.** Re-ingesting a repo updates it (keyed on GitHub's numeric id). Repos
  with an identical cleaned README are marked as duplicates of the earliest one and excluded
  from the yearly counts. Near-duplicates are left to embedding similarity (M2).

Known limitations:

- Topic and keyword search miss projects that use neither the term nor the topic.
- A single day with more than 1,000 matches can't be split further; anything beyond the
  first 1,000 is unreachable and the job reports `truncated: true`.
- **GitHub search is not deterministic.** Measured on 2026-10-27, the same query returned
  totals from 256 to 847 and different result sets on different runs (GitHub cuts off
  heavy searches that time out internally). No single crawl is complete; re-running the
  seed is safe (all writes are upserts) and fills gaps. Trend counts must come from our
  stored corpus, never from GitHub's reported totals.
- The English check is a heuristic (Latin-script share, then English vs Spanish, Portuguese,
  French, German, Italian and Indonesian function words), not a language model. Very short
  READMEs skip the second check, and a bilingual README is labelled by its dominant language.

## Corpus ingestion (Reddit, optional)

Reddit adds discussion signal: people showing off projects, asking if an idea is overdone,
and talking about how projects land in interviews. The product works without it.

1. Put `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` and `REDDIT_USERNAME` in `.env`.
2. Live check without Docker: `pnpm --filter @ideascope/worker smoke:reddit --subreddit SideProject --term kanban`
3. Full crawl: `docker compose run --rm worker node apps/worker/dist/seed.js --source reddit`

How it works:

- **Auth.** Application-only OAuth (read-only, no Reddit login), plain `fetch`, no wrapper library.
  The token is cached and refreshed before it expires; a 401 triggers one refresh and retry.
- **Searches.** Each default term is searched in 8 subreddits (SideProject, learnprogramming,
  cscareerquestions, csMajors, webdev, developersIndia, learnmachinelearning, resumes), newest
  first, up to 10 pages of 100. The query requires a project word (`project`, `built`,
  `portfolio`...), otherwise terms like "blog" match thousands of unrelated posts.
- **Rate limits.** Every response's `x-ratelimit-remaining` is checked; under 10 left, or on a
  429, the job parks itself until the window resets and resumes on the next page.
- **Filtering.** Removed, stickied, NSFW, low-score (under 2), too short, or non-English posts
  are dropped, each counted by reason.
- **Deletions.** A daily job re-checks posts not confirmed in 7 days (100 per request) and
  hard-deletes any that were removed or deleted on Reddit.
- **Minimal storage.** No authors, no comments, body capped at 4,000 characters.

Known limitations:

- Reddit search has no date filter and stops around 1,000 results per query, so busy
  subreddit + term pairs only reach their most recent posts. Older trend data is thinner
  for Reddit than for GitHub.
- The project-word filter misses posts that describe a project without those words.

## Embeddings and similarity search (M2)

```bash
curl -s localhost:4000/similar -H 'content-type: application/json' -d '{
  "idea": {
    "title": "Realtime kanban board",
    "description": "A kanban board with live multi-user sync and offline support.",
    "features": ["drag and drop", "offline mode"],
    "techStack": ["react", "websockets"]
  },
  "limit": 5
}'
```

How it works:

- **Two free, local models behind one interface** (`EmbeddingProvider`):
  `nomic-embed-text` (768-d) served by Ollama, and `bge-small-en-v1.5` (384-d) run
  in-process by transformers.js. The worker keeps the corpus embedded with both, so M10 can
  compare them; the api answers searches with one (`EMBEDDING_MODEL`, default nomic).
- **Same text layout for documents and ideas**: name, summary, topics/stack, then long
  text, cut to each model's budget at a word boundary. Each model's own document/query
  prefixes are added. All vectors are L2-normalised.
- **Storage**: one `embeddings` table keyed by (document, model). Vectors from different
  models are never compared. Each model has its own HNSW index on
  `embedding::vector(N)` limited to its rows; a test checks Postgres really uses it.
- **Search**: cosine distance (`<=>`) over canonical documents only, using pgvector 0.8's
  iterative index scan so filters (no duplicates, chosen sources) still return k results.
- **Incremental**: a scheduled job per model embeds new or changed documents in batches of 32. Re-crawled documents whose text didn't change are not sent to the model again
  (sha256 of the exact text).
- `GET /corpus/stats` shows how many documents each model has embedded.

Known limitations:

- Similarity is semantic, not functional: two READMEs describing the same idea in different
  words score high, but so can two unrelated projects with near-identical boilerplate.
- HNSW is approximate: very occasionally a true nearest neighbour is missed
  (`ef_search` = 100 trades a little speed for recall).
- See the [model comparison](docs/evaluation.md) for precision, recall and failure cases.

## Uniqueness score (M3)

`POST /uniqueness` with `{ "idea": { ... } }` (same idea shape as `/similar`). Full design,
alternatives and decisions: [docs/design/m3-uniqueness.md](docs/design/m3-uniqueness.md).

How the number is made, in four steps:

1. **Calibrate.** For every project in the corpus, the worker takes a short, idea-like
   description of it (name, summary, topics), embeds it exactly like a user's idea, and
   stores how close its nearest other project is (top-1) and how close its 10 nearest are
   on average (crowding). Those values form the reference distribution. Raw similarities
   depend on the model; percentiles of this distribution don't.
2. **Measure the idea the same way**: its top-1 and mean-of-10 similarity to the corpus.
   (The first version calibrated with full READMEs instead; measured on 200 repos that sat
   ~0.013 higher at the median and overstated every idea's uniqueness. See
   "Measuring like with like" in the design note.)
3. **Combine**: `uniqueness = 100 × (1 − (0.4 × closest-match percentile + 0.6 × crowding percentile))`.
   Percentiles are found by binary search in the sorted reference arrays (O(log n)).
4. **Cap**: 3 or more near-duplicates (similarity at or above the corpus's top-1% closest
   pairs) cap the score at 25.

The response includes every sub-score, plain-language reasons, flags (`low_coverage`,
`short_input`, `few_neighbours`), the 10 nearest projects as evidence, and the k-means
cluster ("space") the idea falls into. Before enough projects are calibrated (50), the
score is `null` with a reason; it's never guessed.

Clustering: k-means (ml-kmeans) on L2-normalised vectors, fitted on a seeded random sample
of up to 5,000 projects. K is chosen from 8–64 by silhouette score on 800 of them, then
every project is assigned to its nearest centroid. Each cluster is labelled with the terms
(GitHub topics and repo-name words) most over-represented in it. It reruns every 6 hours.

Known limitations:

- The weights (0.4 / 0.6) and the cap are chosen for explainability, not fitted; there is no
  ground truth for "how unique is an idea" to fit them to.
- The near-duplicate threshold is a corpus percentile until M10 fits it on labelled pairs.
- "Unique" can mean "missing from our corpus"; `low_coverage` flags the clearest cases.
- Clusters are loose. On the live corpus (19.7k repos, nomic) the best silhouette was 0.11
  at K=16: project topics overlap heavily (a "RAG chatbot" is both a chatbot and an LLM
  app), so clusters are useful as labels for a broad space, not as crisp categories.
- k-means: K is picked from a fixed list, it assumes roughly round clusters, and it puts
  every project in some cluster (no outliers). HDBSCAN would handle all three, but has no
  maintained JS implementation; a Python sidecar is the documented fallback.

## Trend graph (M4)

`POST /trend` with `{ "idea": { ... } }`. Answers: is the idea's space emerging, saturated,
or declining?

1. **Which projects count as similar**: the idea's 500 nearest projects, keeping those at
   least as close as the corpus's median crowding value ("inside a typical project's
   neighbourhood"). Corpus-relative, like the score, so it holds for any model.
2. **Normalise per quarter**: similar projects per 1,000 corpus projects created in the
   same quarter. Raw counts would mislead: the crawl keeps repos with 5+ stars and new repos
   haven't had time to earn them, so recent quarters are undercounted for every topic.
3. **Fit a line** (least squares) through the last 8 complete quarters of that share.
   Growth of +25%/year or more is **emerging**, −25% or less **declining**; flat with 20+
   similar projects in the last year is **saturated**, otherwise **steady**.
4. **Refuse noisy calls**: fewer than 30 similar projects in the 8-quarter window gives
   `insufficient_data`. (In a live test, a space with 0–3 projects per quarter was labelled
   "declining, −89%/year" before this rule; that was noise.)

The current quarter is shown but marked partial and left out of the fit. The response also
says whether every candidate passed the cut-off (`capped`, counts are then a lower bound)
and lists the newest similar projects as evidence.

Known limitations:

- The share is relative to **our corpus** (35 crawled topics), not all of GitHub. A boom in
  one crawled topic (e.g. AI agents in 2025–26) shrinks every other topic's share, so a flat
  space can read as declining. A topic-neutral denominator (GitHub-wide counts per quarter)
  would fix this, but GitHub's search totals proved unreliable (see the crawl section).
- Counts are small for niche ideas, which is why the minimum-data rule exists.

## Report UI (M5)

Open http://localhost:3000/analyze, describe an idea, and read the report in four tabs
directly below the nav:

- **Similarity**: the uniqueness score with its band ("Very crowded" … "Open space"), the
  two percentile sub-scores, near-duplicates, flags, "how this was calculated", the cluster
  the idea falls into, and the 10 closest projects as links.
- **Graphs**: similar projects per 1,000 new corpus projects per quarter, with the fitted
  trend line, a data-table view, the trend label and the newest similar projects.
- **Interview value**: see M8 below.
- **Risk & cost**: see M7 below.

Details:

- An optional **GitHub link** is left out of its own comparison (otherwise a repo already in
  the corpus would match itself and score 0). With no README uploaded, the page fetches the
  repo's README from raw.githubusercontent.com to describe the idea.
- The browser calls the website's own `/api/report/{similar,uniqueness,trend,risk,interview}` proxy, which
  forwards to the API (`API_INTERNAL_URL`, read at request time). Responses are validated
  with the same zod schemas the API uses.
- Each tab loads independently with skeleton cards; errors show a retry button. The idea is
  embedded once (the API caches its vector), so the two sections don't double the work.
- The chart follows the dataviz rules: one measure on one axis, bars ≤ 24px with gaps, the
  trend line as a neutral dashed reference, a value-first tooltip, a table view, and bar
  colours validated for contrast and colour-blind separation in both themes.

End-to-end test (needs the stack running with a crawled corpus):

```bash
pnpm e2e   # Playwright: fills the form, checks both tabs, keyboard tab navigation,
           # validation errors, and saves light/dark screenshots to e2e/.artifacts/
```

## Tracking a project you're building (M6)

**Mark as my project** (on the analyze page, after a report appears) saves the idea to your
profile. A GitHub repo link is optional:

- Without one, the project keeps its uniqueness, interview value and risk, time and cost
  reports, and its page offers **Connect your repo** (`POST /me/projects/:id/repo`) at any time.
- With one (or once connected), it is also tracked for completion as described below.

Sign in with GitHub, analyze your idea with your repo link, then **Track this project**. The
project page estimates how complete your repo is compared with similar, finished repos from
the corpus, lists what they have that yours doesn't, and keeps a history as you re-analyse.
Design, alternatives and decisions: [docs/design/m6-completion.md](docs/design/m6-completion.md).

How the estimate is made:

1. **Your repo** is read from GitHub (file tree, `package.json` / `requirements.txt` /
   `pyproject.toml` dependencies, README, homepage, license, commit and release counts).
2. **References**: its 60 nearest corpus repos, keeping those with 30+ commits (counts the
   crawl already stored, so no API calls are spent on the rest), then fetching up to 30
   snapshots to find the first **15 that look finished** (a release, deployed site, CI or
   tests). Snapshots are cached for 30 days; fewer than 5 references is "low confidence".
3. **Components** are detected with plain rules: engineering ones (tests, CI, Docker, deploy
   config, env template, lint, types, migrations, README setup and screenshots, docs,
   license, live demo) and dependency **roles** (vector store, LLM SDK, document parsing,
   database, auth, realtime, …), so faiss and chromadb both count as "a vector store".
4. **Completion** = Σ share·has / Σ share over components at least half of the references
   have, where share is the fraction of references with it. Missing ones are listed with
   their counts ("10 of 13 similar finished projects have automated tests").
5. Shown separately, never blended in: commits vs the references' median, a re-measured
   uniqueness score, top-level folders most references use, and fixed hygiene checks
   (committed `.env`, committed `node_modules`/virtualenv, no `.gitignore`, no README, cache
   files).

Analyses run on their own BullMQ queue (`projects`), so they never wait behind the crawl.
The first analysis of a new neighbourhood takes a few minutes (GitHub fetches); later ones
take seconds.

### Setting up sign-in (one-time)

1. GitHub → Settings → Developer settings → **OAuth Apps** → New OAuth App:
   Homepage URL `http://localhost:3000`, callback URL
   `http://localhost:3000/api/auth/callback/github`.
2. Put its Client ID and a generated Client secret in `.env` as `GITHUB_CLIENT_ID` /
   `GITHUB_CLIENT_SECRET`. `INTERNAL_API_SECRET` and `NEXTAUTH_SECRET` must be set too
   (random 32+ characters; `.env.example` shows a command).
3. `docker compose up -d --build web api`.

Security notes: the app asks GitHub only for `read:user` (your public profile), never for
access to your code. The browser never calls user routes on the API directly: the website's
server checks your session and calls the API with a shared secret, compared in constant
time. Every project lookup includes the user id, so other users' projects are a 404.
Post-login redirects only accept same-site paths.

Known limitations:

- Breadth, not depth: a file's presence counts as the component. For JS/TS repos, M9's code
  analysis checks tests properly (test files with no test cases don't count); for other
  languages, a placeholder test file still counts.
- Only public repos; very large repos may have a truncated file list (shown as a note).
- References come from our corpus, so niche projects get few of them (low confidence).
- Dependencies are read from `package.json`, `requirements.txt` and `pyproject.toml` only.

Signed-in end-to-end tests need a session cookie for an existing test user (real GitHub
sign-in can't run in a test). Mint one with the local `NEXTAUTH_SECRET` and pass it in:

```bash
# from apps/web, with NEXTAUTH_SECRET exported
node -e "require('next-auth/jwt').encode({token:{sub:'1',userId:1,login:'e2e-test'},secret:process.env.NEXTAUTH_SECRET}).then(console.log)"
E2E_SESSION_TOKEN=<token> pnpm e2e
```

## Risk, time and cost (M7)

`POST /risk` with `{ "idea": { ... } }`, optionally with corrected `capabilities` and
`services` lists. Shown in the **Risk & cost** tab and on tracked projects. Design,
alternatives and decisions: [docs/design/m7-risk-time-cost.md](docs/design/m7-risk-time-cost.md).

1. **Detection**: a versioned keyword catalogue (`packages/core/src/estimation-catalogue.ts`)
   maps words in the title, description, features and stack to **capabilities** (auth,
   payments, realtime, LLM calls, model training, scraping, mobile, …) and **services**
   (OpenAI, Anthropic, Stripe, X API, Reddit API, …). The README is left out because it
   mentions too much in passing. The tab shows the result as chips the user can remove or
   add before re-estimating. Tracked projects also use the repo's real dependencies.
2. **Risks**: five named components, each low / medium / high (or "not enough data") with
   its evidence and rule. No blended score; the highest ones are highlighted.
   - **Completion risk**: share of similar projects that went quiet within a month (≤ 10
     commits, no push after day 30), against the corpus rate. The only risk measured from
     outcomes rather than keywords. Needs 20+ similar projects old enough to judge.
   - **Scope size**: sum of capability weights (1–3); medium from 4, high from 8.
   - **Third-party APIs**: high if any service is paid-only or needs approval, medium if any
     is usage-billed or there are 3+.
   - **Deployment complexity**: separately hosted pieces implied (frontend, API, database,
     Redis, worker, WebSocket server, file storage, GPU, app store); medium from 3, high from
     5 or with a GPU.
   - **Data availability**: scraping (terms/blocking), model training without a named
     dataset, recommendations (cold start).
3. **Time**: days from repo creation to first release among similar projects that shipped
   (releases within 7 days are templates and dropped), reported as the 25th–75th percentile
   with the median. With fewer than 8, it falls back to **commits ÷ pace**: the commits of
   similar projects with 30+ commits divided by the median commits per week of similar
   projects built in one burst (whole history under 26 weeks, so the pace is build pace, not
   a maintenance tail). In the live corpus most spaces need the fallback: of the 100 projects
   most similar to a "chat with your PDFs" idea, only 1 tagged a usable release.
4. **COCOMO baseline**: basic COCOMO, organic mode (effort = 2.4·KLOC^1.05, schedule =
   2.5·effort^0.38), on the median code size of the 15 nearest similar finished projects.
   Code size comes from GitHub's per-language byte counts (non-code languages excluded,
   35 bytes per line measured on real source files), cached for 30 days. Labelled as a
   textbook baseline: it was fitted on 1970s industrial projects and usually overshoots.
   Needs `GITHUB_TOKEN` on the API; without it the baseline is left out.
5. **Cost**: two scenarios (Demo: 50 users × 20 requests/month; Small launch: 1,000 × 30)
   priced from the catalogue: hosting, database, Redis commands, LLM tokens (2,000 input +
   500 output per request), per-unit APIs. Lines without a known price are listed as "Not
   priced" and the total becomes "at least". Every price records its source and how it was
   checked (official page, third-party summary, or unverified).

"Similar" means the idea's 100 nearest GitHub projects with similarity at or above the
model's **evaluated cut-off** (0.617 for nomic, 0.61 for bge): the best-F1 threshold on the
labelled pairs under leave-one-idea-out cross-validation (see Evaluation below). It is much
looser than the trend graph's cut-off, because these estimates ask how projects of a kind
went, not how crowded an exact space is. If the
embedding model is down or the corpus isn't calibrated yet, the keyword-based parts still
come back, with a note saying what's missing.

Known limitations:

- Keyword detection misses unusual phrasing (the chips are the safety net) and can match
  words used in another sense ("map" the function vs maps).
- Time comes from projects that shipped and tag releases (survivorship): optimistic, so
  part-time builders should expect the upper end.
- Thresholds and weights are judgement calls chosen to be explainable, not fitted; M10
  backtests the time estimates (T1 and COCOMO) against repos with known release dates.
- Prices change. The catalogue is dated (`CATALOGUE_CHECKED_AT`) and must be refreshed by
  hand; several entries are marked unverified.

## Interview value (M8)

`POST /interview` (same body as `/risk`, so corrected chips apply to both tabs). A rubric,
not a prediction: there is no data on interview outcomes, and a trained predictor is a
non-goal. Design, alternatives and decisions:
[docs/design/m8-interview-value.md](docs/design/m8-interview-value.md).

| Sub-score       | From                                                                 | Weight |
| --------------- | -------------------------------------------------------------------- | ------ |
| Uniqueness      | the M3 score                                                         | 30%    |
| Technical depth | interview-depth points of the detected capabilities, 10 points = 100 | 35%    |
| Feasibility     | 100 − 25 per high and − 10 per medium M7 risk                        | 15%    |
| Completion      | M6 completion (tracked projects only)                                | 20%    |

The score is the weighted mean of the sub-scores that exist; missing ones (completion for
an idea, uniqueness before calibration) are left out and the other weights rescaled, and the
page shows the formula actually used. Depth and feasibility pull against each other on
purpose: more hard features give more to talk about and less chance of finishing.

Questions come from a versioned bank in `packages/core/src/interview.ts`: one per
capability, a few per service and high risk, an evidence question naming the closest
existing project, and generic ones (trade-offs, scale, testing, what you'd redo). Each has
"why it's asked" and "what a good answer covers". Talking points are rule-based (sub-score ≥ 70
is a strength, ≤ 40 a weak spot). No LLM is involved; an LLM pass that only rephrases bank
questions is a possible later addition.

Known limitations: the weights are judgement, not fitted; depth inherits keyword
detection's misses; questions are typical rather than tailored.

## Code structure (M9, JS/TS only)

When a tracked project is analysed, up to 200 of its JS/TS source files (at most 60 of them
tests; shallow paths first; files over 300 KB skipped) are downloaded from
raw.githubusercontent.com, which doesn't use the GitHub API quota, and parsed with ts-morph
in memory (`packages/analysis`). No type checking, no `node_modules`, no code is run.

Features, all hand-extracted and shown on the project page:

- **Size**: files, code lines (non-blank, non-comment), functions.
- **Cyclomatic complexity** per function (1 + each if, loop, case, catch, `?:`, `&&`, `||`,
  `??`; nested functions counted separately), with the count above McCabe's threshold of 10
  and the most complex function as evidence.
- **Module graph**: relative imports that resolve to other analysed files (including
  `./x.js` → `x.ts` and `./dir` → `dir/index`), import cycles found with Tarjan's
  algorithm, and the most imported file.
- **Tests**: test files, test cases (`it`/`test` calls with a name, including `.each`) and
  assertions (`expect`/`assert` calls).
- **Explicit `any`**.

What it changes: if test files exist but contain **no test cases**, the "automated tests"
component no longer counts towards completion (`verifyTestsComponent` in core). That was
M6's main weakness.

Time-boxed limitations: path aliases (`@/lib/x`) and package imports aren't resolved, so
the module graph only covers relative imports; no call graph (it would need type checking,
which needs the repo's dependencies installed); analysis covers the user's repo only, not the
references, so structure isn't compared against similar projects yet.

## Preparing for hosting

The Compose file is for local development. Use the [deployment checklist](docs/deployment.md)
when preparing a hosted environment.

- **Private API.** With `INTERNAL_API_SECRET` set, every API route except `/health` and
  `/health/ready` needs the `x-internal-secret` header. Only the website's server has the
  secret, so the API can't be called directly even if its address leaks.
- **Rate limits** per visitor (`apps/api/src/guard.ts`): 40 requests a minute on the routes that
  embed and search, 240 on the rest. The website forwards the visitor's IP; the API trusts it only
  on requests that carry the secret.
- **No Redis needed.** Leave `REDIS_URL` unset and the API runs project analyses itself, one at
  a time, using the database as the queue (`packages/jobs`). The worker is then only needed
  for crawling, which can run on your own machine against the hosted database.
- **One embedding model.** For hosts without Ollama, set `EMBEDDING_MODEL=bge-small-en-v1.5`
  (runs inside the API). Its evaluated cut-offs are already in core (see Evaluation).
- **A database that fits a free plan.** `scripts/export-slim.sh` copies the local database into
  a scratch database, keeps only the bge vectors, trims README text to the 2,000 characters bge
  reads, removes user accounts, projects and cached repo snapshots, and writes a dump (579 MB
  restored, 233 MB file, on 2026-10-30). The local database is never changed. The script's header
  shows how to restore it.
- **Privacy.** `/privacy` describes what is stored; the profile's **Delete account** removes a
  user and everything tied to them.

## Evaluation (M10)

Full write-up: [docs/evaluation.md](docs/evaluation.md). Scripts and labelled data in `eval/`.

- **99 labelled idea/repo pairs** (51 similar, 28 hard negatives, 20 easy), candidates from
  keyword search so the model isn't graded on its own picks. Labels were made from repo
  descriptions by the assistant and should be spot-checked.
- **Similarity ranks well:** average precision 0.92 (nomic) and 0.91 (bge); cross-validated
  F1 0.90 and 0.85. nomic stays the default.
- **The trend graph's cut-off is high-precision, low-recall:** 100% precision, 14% recall, so
  its counts are lower bounds. The estimates now use the evaluated cut-off instead.
- **Time backtest on 40 real repos:** T1's p25–p75 range contains the real release time 45%
  of the time (50% is ideal), typically within a factor of ~2.8; COCOMO overestimates ~5×.
- **Failure cases:** platform confusion (Discord vs Telegram bots), libraries matching
  products (a bot SDK vs a bot), shared words across domains (habit vs expense tracker),
  and short template READMEs scoring low.

## Health endpoints

- `GET /health`: liveness. Only says the process is up; never touches dependencies.
- `GET /health/ready`: readiness. Checks Postgres, the pgvector extension and Redis when configured
  (2s timeout each), returning 200 or 503 with a per-dependency breakdown.
