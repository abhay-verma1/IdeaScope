# M8 design: interview value

Implemented on 2026-10-28. See [final decisions](#decisions-final).

## What the brief asks for

"Interview value: a transparent heuristic composite with sub-scores and likely interviewer
questions." Non-goals that constrain it: no trained interview-value predictor, and the LLM
never produces a number.

There is no ground truth for "how well this project lands in interviews", so nothing can be
fitted or validated statistically. The honest version is a **rubric**: a few sub-scores
that each measure one thing an interviewer plausibly cares about, computed from data we
already have, with fixed weights that are stated and easy to argue with.

## Sub-scores

All 0–100, each from an earlier milestone, so every number traces to evidence:

| Sub-score           | Question it answers                                 | Computed from                                                     |
| ------------------- | --------------------------------------------------- | ----------------------------------------------------------------- |
| **Uniqueness**      | Will this stand out from the other 50 PDF chatbots? | The M3 uniqueness score, unchanged.                               |
| **Technical depth** | Are there real engineering problems to talk about?  | Depth points of the detected capabilities (M7 catalogue), capped. |
| **Feasibility**     | Can one student actually finish it?                 | 100 minus a penalty per M7 risk at medium or high.                |
| **Completion**      | Is there a finished, working thing to show?         | M6 completion (tracked projects only).                            |

### Technical depth

Each capability gets an **interview depth** weight, separate from its M7 scope weight,
because "hard to build" and "interesting to discuss" differ: payments are a large scope but
mostly integration; search and realtime raise design questions (consistency, ranking,
fan-out) worth a whole interview. Examples: realtime 3, search 3, ML training 3, model
serving 3, LLM calls 2, background jobs 2, payments 2, auth 1, file uploads 1, database 1.

```
depth = min(100, 100 × points / DEPTH_FULL_POINTS)      DEPTH_FULL_POINTS = 10
```

Linear and capped, so "two more capabilities = more depth" holds until there is plenty to
talk about, after which adding features stops helping (and Feasibility starts to fall).

Alternative: count deployment pieces too. Rejected: pieces are already in Feasibility, and
counting them twice would reward complexity in one score and punish it in another for the
same reason.

### Feasibility

```
feasibility = max(0, 100 − 25 × (#high risks) − 10 × (#medium risks))
```

"Not enough data" counts as neither. The deliberate tension with Depth is the point: a
project with payments, realtime and a GPU scores high on depth and low on feasibility, and
the report says so instead of hiding it in one blended number.

### Completion

Only for tracked projects, where M6 has measured it. For an idea that isn't started there is
nothing to measure, and inventing a value (e.g. 0) would just drag every idea down equally.

## The composite

Options:

- **A: weighted mean of available sub-scores (recommended).** Uniqueness 30%, Depth 35%,
  Feasibility 15%, Completion 20%. For an idea without a repo, Completion is left out and
  the other weights are scaled up to sum to 100% (the report labels this "potential").
- **B: geometric mean.** Punishes any weak sub-score hard (a 0 makes the total 0). More
  "a chain is as strong as its weakest link", but one missing signal zeroes everything, and
  it's harder to explain the number in an interview.
- **C: no composite, sub-scores only** (what M7 did for risk). The brief explicitly asks for
  a composite here, and a single headline is useful for comparing ideas.

Chosen: **A**, with the formula and each sub-score's contribution shown under the number.
Depth weighs most because what interviewers dig into is the engineering; uniqueness next
because it decides whether the project is remembered; completion over feasibility because a
finished project beats a feasible one.

A missing sub-score (uniqueness before the corpus is calibrated) is left out the same way
as Completion, and the report says so.

## Likely interviewer questions

Options:

- **Q1: versioned question bank (recommended).** Questions keyed to what was detected
  (capabilities, services, highest risks, deployment pieces) plus a few that use evidence
  directly: "The closest existing project is _ArmaanSeth/ChatPDF_. What does yours do that
  it doesn't?" Each question carries **why it's asked** and **what a good answer covers**.
  Deterministic, free, unit-tested, explainable.
- **Q2: LLM-generated questions.** More specific, but adds a paid API call per analysis,
  output that can't be tested, and a model making judgements about the project.
- **Q3: Q1 now, with an optional LLM pass later that only rephrases bank questions around
  the user's own description.** Keeps the bank as the source of truth.

Chosen: **Q1**, designed so Q3 can be added later without changing the rest. Up to 8
questions: specific ones first (by depth weight), then evidence-based ones, then generic
fall-backs (trade-offs, testing, what you'd do differently).

## Talking points

Short, rule-based lines from the sub-scores, e.g. "Strong: realtime sync and semantic search
give you two deep design topics" or "Weak spot: 14 similar projects; prepare to say how
yours differs". No free-form suggestions (a non-goal); each line points at a sub-score.

## Data flow

- **Analyze page:** `POST /interview` reuses the M3 score and the M7 risk estimate for the
  idea (the vector is cached, so it isn't embedded again) and accepts the same corrected
  capability and service lists as `POST /risk`, so chip edits apply to both tabs.
- **Tracked projects:** the analysis job computes it with Completion included; the profile
  card shows the composite.

## Limitations to state

- The weights are judgement, not fitted: there is no labelled data on interview outcomes, and
  training a predictor is a non-goal. Anyone can disagree with 35% for depth; the point is
  that the number is visible and easy to change.
- Depth comes from keyword detection, so it inherits M7's misses (the chips help).
- Questions come from a fixed bank: they are typical, not tailored to the user's exact design.

## Decisions (final)

| #   | Decision       | Chosen                                                                                       |
| --- | -------------- | -------------------------------------------------------------------------------------------- |
| 1   | Sub-scores     | Uniqueness (M3), Technical depth, Feasibility (from M7 risks), Completion (M6, if tracked).  |
| 2   | Composite      | A: weighted mean 30/35/15/20, renormalised over available sub-scores.                        |
| 3   | Questions      | Q1: versioned bank with why-asked and good-answer notes; Q3 (LLM rephrasing) possible later. |
| 4   | Talking points | Rule-based strengths and weak spots, each tied to a sub-score.                               |
