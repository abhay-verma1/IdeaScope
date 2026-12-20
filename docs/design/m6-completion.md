# M6 design: repo completion tracking

Implemented on 2026-10-28. See [final decisions](#decisions-final).

## What the feature has to do

From the brief: the user marks that they are building an idea and connects their repo. We
then:

1. estimate how complete it is by comparing its structure and features with **similar,
   finished repos from the same corpus**,
2. report what's likely missing,
3. suggest architecture / folder-structure improvements,
4. re-run the comparison (including uniqueness) as the project evolves.

Non-goal reminder: no free-form "suggested improvements" generator. Every suggestion here
must be derived from the comparison data or a small fixed rule list, so it can be traced
back to evidence.

## The core idea in one paragraph

"Complete" has no universal definition, but finished projects **like this one** do. Take
the user's repo, find its nearest neighbours in the corpus, keep the ones that look
finished, and look at what those finished projects have in common: tests, CI, a Dockerfile,
a vector-store library, a `migrations/` folder, a "Usage" section in the README. Each
thing most of them have becomes an **expected component**. Completion is the share of
expected components the user's repo already has, weighted by how common each one is. The
missing ones are the report: "14 of the 17 finished projects most like yours have
automated tests; yours doesn't."

## Data we need, and where it comes from

M1 stored README text, stars, topics, commit and release counts, but **not file trees or
dependency lists**. Completion needs both, for the user's repo and for its references.

Per repo, from the GitHub REST API (public repos, our token):

| Call                                                | Gives                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------- |
| `GET /repos/{o}/{r}`                                | default branch, homepage (deployed URL), size, license                    |
| `GET /repos/{o}/{r}/git/trees/{branch}?recursive=1` | every file path (GitHub truncates huge trees; we flag that)               |
| raw manifest files found in the tree                | dependencies from `package.json`, `requirements.txt`, `pyproject.toml`, … |

About 3–5 calls per repo. Results go into a `repo_snapshots` table (paths, dependencies,
detected components, fetched_at), so each reference repo is fetched at most once a month.

### Option 1: fetch on demand and cache (recommended)

When a project is analysed, fetch the user's repo plus its ~15 references that aren't
cached yet. Cold: ~60–80 calls, a few seconds. Warm: only the user's repo. Popular
neighbourhoods warm up quickly.

### Option 2: precompute every corpus repo

~36k repos × 4 calls ≈ 145k calls ≈ 30 hours of GitHub rate limit, mostly for repos nobody
will ever be compared with. Rejected for v1; the cache from option 1 converges toward it
where it matters.

## What counts as a "finished" reference repo

The corpus has plenty of half-built repos, and comparing against them would set the bar
too low. A neighbour qualifies as a reference if it is mature by transparent signals:

- at least `MIN_REFERENCE_COMMITS` = 30 commits, **and**
- at least one of: a release, a deployed homepage URL, CI config, or tests.

Take the user's **15 nearest** mature neighbours (by embedding similarity of README /
description, the same machinery as M2). Fewer than 5 qualifying → the result is flagged
low-confidence, and the report says so instead of pretending.

## Detecting components (the checklist)

Components are detected from file paths and dependency names with plain, testable rules
(in `packages/core`, pure functions):

**Generic engineering components** (any language):

| Component         | Detected by (examples)                                                    |
| ----------------- | ------------------------------------------------------------------------- |
| Tests             | `test/`, `tests/`, `__tests__/`, `*.test.*`, `*_test.py`, `pytest.ini`    |
| CI                | `.github/workflows/*.yml`, `.gitlab-ci.yml`                               |
| Containerisation  | `Dockerfile`, `docker-compose.yml`                                        |
| Deployment config | `vercel.json`, `netlify.toml`, `Procfile`, `fly.toml`, `render.yaml`, k8s |
| Env template      | `.env.example`                                                            |
| Lint / format     | eslint, prettier, ruff, flake8, black configs                             |
| Type checking     | `tsconfig.json`, mypy config                                              |
| DB migrations     | `migrations/`, `prisma/`, `alembic/`, `drizzle/`                          |
| Docs              | `docs/`, `CONTRIBUTING.md`, README "Usage"/"Installation" sections        |
| License           | `LICENSE*`                                                                |
| Deployed demo     | homepage URL set                                                          |

**Domain components**, learned from the references rather than hand-listed: dependencies
(e.g. `langchain`, `faiss-cpu`, `chromadb`, `pypdf`, `socket.io`, `next-auth`) that are
common among the references. These make the checklist specific: a RAG chatbot is expected
to have a vector store and a document loader, a kanban app a realtime layer and auth.
Dependencies that appear in almost every repo of a language (`react`, `numpy`) are
skipped, because they say nothing about this kind of project.

## The completion score: options

### Option A: weighted coverage of expected components (recommended)

```
expected   = components present in >= 50% of the references
weight(c)  = share of references that have c          (0.5 .. 1.0)
completion = Σ weight(c) · has(c) / Σ weight(c)       over expected components
```

- The 50% cut-off (`EXPECTED_COMPONENT_SHARE`) and weights are named constants, as in M3.
- Missing list = expected components the repo lacks, sorted by weight: the strongest
  "everyone else has this" signals first.
- Easy to defend: every percentage point traces to a component and a count of references.

Weakness: it measures **breadth**, not depth. A repo with a placeholder test file gets
credit for "tests". (M9's AST analysis can later check that tests actually exist in code.)

### Option B: effort relative to references

`progress = min(1, commits / median commits of references)`. Simple, but commits measure
activity, not completeness: a long-running repo with no tests or deployment would score
100%.

### Option C: blend of A and B (e.g. 70 / 30)

More robust to the "placeholder file" case, but mixes two different questions into one
number and needs an arbitrary blend weight.

**Recommendation: A as the headline**, with B shown **separately** as context ("your repo
has 45 commits; similar finished projects have a median of 120"). Two honest numbers beat
one blended one.

## Architecture and folder-structure suggestions

Strictly comparison-derived, plus a short fixed hygiene list:

- **Layout**: top-level directories common among references but absent here
  ("12 of 15 similar projects keep code under `src/` and tests under `tests/`").
- **Hygiene rules** (fixed, documented, each with the reason):
  committed `.env` (secret leak risk), committed `node_modules/` or virtualenv, no
  `.gitignore`, a single source file over 1,000 lines, no README.

No LLM writes suggestions. In a later milestone the LLM may only rephrase these items.

## Tracking over time

Each analysis stores a snapshot (completion, components found, uniqueness score, commit
count, date). The profile page shows the history as a small chart, and "Re-analyse"
refreshes it. Uniqueness is re-run on the repo's current README, so it moves as the project
grows past its original idea.

## Accounts: needed now or later?

The brief's profile page (GitHub account, marked projects) needs users. Two ways to ship M6:

### Option 1: GitHub sign-in now (recommended)

Auth.js (NextAuth) in the web app with the GitHub provider; `users` and `projects` tables;
"Mark as building" requires sign-in. Scope: **public repos only** (`read:user`), not the
`repo` scope, which grants full read/write to private code. Asking for that would be a big
trust ask for a student tool, and it isn't needed for public repos. The API trusts the web
app through a shared secret on the internal network (the browser never calls the API
directly; the M5 proxy already enforces that).

### Option 2: no accounts yet

Projects saved under an unguessable link ("anyone with the link can view"). Faster to
build, but the profile page and "my projects" would need rework later.

## How it runs

Analysing a project takes seconds (GitHub calls on a cold cache), so it runs as a BullMQ
job; the page shows progress and polls for the result. This reuses the worker, queue,
retries and rate-limit pausing from M1.

## Limitations to state in the README

- Breadth, not depth: detected files are not proof the feature works (M9 helps for JS/TS).
- References are only as good as the corpus: niche ideas get few mature neighbours and a
  low-confidence result.
- Public repos only.
- GitHub truncates very large trees; detection may miss deep files there (flagged).

## Decisions (final)

| #   | Decision         | Chosen                                                                                       |
| --- | ---------------- | -------------------------------------------------------------------------------------------- |
| 1   | Completion score | A: weighted coverage of expected components; effort (commits vs median) shown separately.    |
| 2   | Data             | Fetch on demand, cache snapshots for 30 days; the user's repo is always re-fetched.          |
| 3   | References       | 15 nearest with 30+ commits and a release, deployed site, CI or tests; < 5 = low confidence. |
| 4   | Cut-off          | Expected = present in at least 50% of references.                                            |
| 5   | Accounts         | GitHub sign-in now (next-auth v4, `read:user` scope only), public repos only.                |
| 6   | Suggestions      | Comparison-derived plus fixed hygiene rules; no LLM.                                         |

### First live result

`ArmaanSeth/ChatPDF` (a public RAG/PDF-chat repo from the corpus) against 13 references:
68% complete. It has document parsing (12 of 13 references), an LLM SDK and a vector store
(11 of 13); it lacks automated tests (10 of 13), README screenshots (8 of 13) and extra docs
(7 of 13). 5 commits against a reference median of 162. First run 230 s (23 reference repos
fetched from GitHub); a re-analysis took 7 s with every reference cached.
