# M7 design: risk, time and cost estimation

Implemented on 2026-10-28. See [final decisions](#decisions-final).

## What the brief asks for

- **Risk** broken into named, measurable components: deployment complexity, third-party
  API / rate-limit dependency, data availability, scope size.
- **Time** estimates grounded in corpus data (e.g. time to first release, commit counts of
  similarly scoped repos).
- **Cost**: infrastructure / API costs from the proposed stack.
- The LLM never guesses numbers.

Shown in the **Risk & cost** tab of the report and on each tracked project in the profile.

## What the corpus can and can't support (measured 2026-10-28, 48,734 canonical repos)

| Measure                               | Value                         | What it means for M7                                                    |
| ------------------------------------- | ----------------------------- | ----------------------------------------------------------------------- |
| Repos with at least one release       | 25% (12,165)                  | Time to first release exists for a quarter of repos: usable, but biased |
| Days from creation to first release   | p25 **2**, median 23, p75 148 | Many "release" on day one (templates, instant tags): must be filtered   |
| Commits                               | p25 12, median 39, p75 139    | Known for every repo: the best measure of effort we have                |
| Last push minus creation date         | median 240 days               | Includes maintenance tails: **not** a measure of build time             |
| Went quiet within 30 days of creation | 24% of repos                  | A real, measurable completion-risk signal                               |

## Time estimate: options

### Option T1: time to first release of similar projects (recommended)

Take the idea's nearest neighbours (same retrieval as M3/M4), keep those that published a
release at least `MIN_RELEASE_AGE_DAYS` = 7 days after creation (drops template / instant
releases), and report the 25th–75th percentile range with the median as the headline:

> "Similar projects that shipped took **3–19 weeks** to their first release (median 7,
> based on 31 projects)."

Shown alongside **effort**: the commit range of similar finished projects (from M6's
definition of finished). Fewer than `MIN_TIME_SAMPLES` = 8 qualifying projects → "not enough
data" instead of a number.

Biases, stated in the UI: only projects that shipped are measured (survivorship), and
release habits vary (some never tag releases).

### Option T2: commits ÷ observed pace

Effort (median commits of similar finished projects) divided by a pace (commits per week)
measured on similar short-burst projects. Covers projects without releases, but stacks two
estimates, and "commits per week" mixes very different commit habits. More to defend for
little gain.

### Option T3: active span (last push − creation)

Rejected: the median of 240 days is mostly maintenance time after the project was built.

### Option T4: KLOC + COCOMO (added after review; recommended as a labelled baseline)

Basic COCOMO (Boehm, 1981), "organic" mode for a small team on a familiar problem:

```
effort   = 2.4 × KLOC^1.05   person-months
schedule = 2.5 × effort^0.38 months
```

An idea has no code yet, so KLOC is grounded in the corpus: the median code size of the
similar **finished** references (the same set as M6), from GitHub's per-language byte
counts (one cached API call per repo). Non-code languages are excluded, and bytes are
converted to lines with an average line length measured on a sample.

Why it is a baseline and not the headline:

1. **Calibration**: fitted on 63 industrial projects from the 1970s (around 400 lines per
   person-month over the full lifecycle). For a typical 3 KLOC student project it gives
   ≈ 7.6 person-months and a 5.4-month schedule; students often build that in weeks.
2. **Stacked estimates**: an estimated size goes through a formula with fixed constants,
   so errors compound. T1 measures calendar time directly.
3. **Noisy KLOC** from GitHub: generated code, notebooks (JSON), vendored libraries.
4. **COCOMO II** fixes some of this but needs ~22 judgement-based cost drivers, which we
   would have to guess, against the "no guessed numbers" rule.

Plan: show T1 as the headline and COCOMO beside it as a clearly labelled textbook estimate
(formula, KLOC used). **M10 backtests both** against repos with known release dates and
reports each one's error, which decides how much the baseline is worth.

## Risk: named components

Each component gets a level (**low / medium / high**) plus the evidence behind it. All
rules and thresholds are named constants in `packages/core`, and each one is table-tested.

| Component                  | Measured from                                                                                                                                             | Example evidence shown                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Completion risk** (data) | Share of similar repos that went quiet early (≤ 10 commits and no push after day 30), compared with the corpus base rate (24%)                            | "41% of similar projects stopped within a month; the corpus average is 24%."      |
| **Scope size**             | Capabilities implied by the features and stack (auth, payments, realtime, ML training, LLM calls, scraping, mobile app, file upload…), each with a weight | "6 capabilities, including payments and realtime sync: large for a solo project." |
| **Third-party APIs**       | External services detected, from a catalogue with free-tier, rate-limit and approval notes                                                                | "Depends on the X API (paid tiers only) and OpenAI (usage-billed)."               |
| **Deployment complexity**  | Number of separately hosted pieces implied (frontend, API server, database, cache/queue, worker, model serving / GPU, websockets)                         | "4 pieces to host, including a GPU for model serving."                            |
| **Data availability**      | Whether the idea needs data it may not have: training a model, recommendations, or scraping (terms-of-service and blocking risk)                          | "Needs a labelled dataset; none is named in the idea."                            |

**Completion risk** is the one risk we can
measure directly from outcomes in the corpus rather than infer from keywords.

### One risk number, or components only?

Recommended: **components only**, with the highest one highlighted. A blended "risk score" would
need weights we can't justify (is a paid API riskier than a GPU?), and it would hide which risk
matters.

## How the stack and capabilities are detected

The idea is free text, so detection is the weak link. Options:

- **D1: keyword catalogue + user confirmation (recommended).** A versioned catalogue maps
  terms to capabilities and services ("stripe" → payments; "socket.io", "realtime",
  "live sync" → realtime; "gpt", "openai" → LLM API). Detected items appear as chips the user
  can remove or add before the estimate runs. For tracked projects, the repo's real
  dependencies (M6 roles) are used as well, so the result is more accurate.
- **D2: keyword catalogue only.** Zero friction, but synonyms are missed silently.
- **D3: LLM extraction.** Better recall, but it adds a paid API call to every analysis and a
  model in the loop. Extraction isn't a number, but it would still be a model judgement
  feeding the numbers.

## Cost estimate

Per detected service, the catalogue holds a free tier and a paid price, **dated, with a
source link**, as named constants that are easy to update. Costs are computed for two named
usage scenarios:

| Scenario     | Assumption (named constants)        |
| ------------ | ----------------------------------- |
| Demo         | 50 users/month, 20 requests each    |
| Small launch | 1,000 users/month, 30 requests each |

Output per scenario: whether it fits in free tiers, and a monthly total with a line per item
(hosting, database, cache, LLM tokens, paid APIs). LLM cost = requests × assumed tokens per
request × price per token (also named constants). Prices are checked against the providers'
pricing pages when the catalogue is built, and the page shows the date they were checked.

## Data flow

- **Analyze page:** detection runs on the idea, the user confirms the chips, then
  `POST /risk` returns time (from neighbours' release data), risk components and cost
  scenarios. Everything except completion risk and time is pure rule evaluation in `core`.
- **Tracked projects:** the same, plus the repo's actual dependencies; shown on the project
  page and as summary chips on the profile.

## Limitations to state

- Time ranges come from projects that shipped; students working part-time should expect the
  upper end. The page says this rather than inventing a "student factor".
- Keyword detection misses unusual phrasing; the confirmation chips are the safety net.
- Prices change; the catalogue is dated and must be refreshed.
- Risk levels use fixed thresholds chosen for explainability, not fitted (no ground truth).
  M10 backtests time estimates against known repos.

## Decisions (final)

| #   | Decision        | Chosen                                                                                                                      |
| --- | --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Time            | T1 (time to first release of similar shipped projects, p25–p75) as the headline; T4 (basic COCOMO) beside it as a baseline. |
| 2   | Risk components | The brief's four plus completion risk.                                                                                      |
| 3   | Overall risk    | Components only; the highest ones are highlighted.                                                                          |
| 4   | Detection       | D1: keyword catalogue with editable chips; tracked projects add the repo's dependencies.                                    |
| 5   | Cost scenarios  | Demo (50 users × 20 requests) and Small launch (1,000 × 30).                                                                |
| 6   | Prices          | A dated catalogue updated by hand; each price records its source and how it was checked.                                    |

### Built details worth defending

- **Similar projects** (final, after M10): the 100 nearest GitHub projects at or above the
  model's evaluated cut-off (0.617 for nomic; `SAME_KIND_THRESHOLDS`), the cross-validated
  best-F1 threshold on 99 labelled pairs. With it the backtest answers 40 of 40 repos instead
  of 6 (docs/evaluation.md). History: the second build used the 25th percentile of the
  corpus's crowding values (0.765 for nomic). The first build reused the
  trend graph's median (0.798), but live, three of four test ideas then had **no** similar
  projects: an "MCP server for Postgres" idea's nearest projects (0.78–0.80) were all MCP
  servers yet none passed. The trend asks how crowded an exact space is; time and
  completion risk ask how projects of a kind went, which needs more samples. Measured
  counts are in the comment on `ESTIMATION_SIMILARITY_QUANTILE`.
- **T2 added as a fallback after the live run** (decided 2026-10-28): T1 had too little data
  in practice (1 qualifying release among 100 PDF-chat neighbours; 0–2 for three other test
  ideas). When T1 has fewer than 8 samples, time = commit quartiles of similar projects with
  30+ commits ÷ median commits/week of similar projects whose whole history fits in 26 weeks.
  The burst rule answers the objection to T2 above: those histories are build time, not
  maintenance. It still stacks two estimates; M10 backtests it with T1 and COCOMO.
- **Finished** (for COCOMO and effort) uses corpus data only: 30+ commits and a release.
  M6's definition also accepts CI, tests or a deployed site, but those need a repo snapshot
  (several API calls each), which an analyze-page request shouldn't spend.
- **Bytes per line = 35**, measured on 400 random source files per language from this repo's
  dependencies: TypeScript 32.4 bytes/line (61.7k lines), TSX 33.5, JavaScript 44.2
  (inflated by bundled files). It includes blank and comment lines, so KLOC is slightly high.
- **Prices** checked 2026-10-28: Anthropic from Anthropic's docs; Neon and Upstash from
  their pricing pages; OpenAI, Render and X from third-party summaries (the providers' pages
  blocked automated reading); the rest marked unverified. The UI shows which is which.
- **Degrades instead of failing**: without the embedding model or a calibrated corpus, the
  keyword-based risks and costs still come back with a note; without a GitHub token, only
  the COCOMO baseline is missing.
