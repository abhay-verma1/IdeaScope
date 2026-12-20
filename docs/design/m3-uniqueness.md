# Uniqueness scoring

## What we have to work with

For any idea we can get its vector `q` and its k nearest corpus projects with
cosine similarity (1 = same direction, 0 = unrelated). We also have every project's vector,
creation date, stars and source.

## The core problem: raw similarity numbers mean nothing on their own

"Your nearest neighbour has similarity 0.71." Is that close? It depends on the model and
the corpus. Embedding models squeeze texts into a narrow band: with nomic, two random
software READMEs often score 0.4–0.5 and close copies 0.85+; with bge-small the whole
range shifts upward. A fixed rule like "above 0.8 = duplicate" would be a guess, and it
would silently change meaning if we switched models.

**Proposal: calibrate against the corpus itself.** For every project already in the
corpus, we precompute the same statistics we compute for an idea (its own nearest-neighbour
similarities, leaving itself out). That gives a distribution: "what crowding looks like for
a typical existing project." An idea's statistic is then reported as a **percentile** of
that distribution:

> "Your idea's closest match is closer than the closest match of 92% of projects in our
> corpus."

This is model-agnostic (each model is calibrated against its own vectors), needs no labels,
and is easy to explain. It's also cheap at query time: the distribution is a sorted array,
and a percentile is a binary search, O(log n).

## Signals

All computed per embedding model, over canonical documents only.

| #   | Signal                          | What it measures                                                | How                                                                 |
| --- | ------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| S1  | **Closest match**               | Is there a near-copy of this idea?                              | similarity to the single nearest neighbour, as a corpus percentile  |
| S2  | **Neighbourhood crowding**      | How crowded is the space around the idea?                       | mean similarity of the k nearest neighbours, as a corpus percentile |
| S3  | **Near-duplicate count**        | How many projects are essentially this idea?                    | number of neighbours above a "near-duplicate" threshold τ           |
| S4  | **Relative density** (optional) | Is the idea in a sparser spot than its neighbours are?          | LOF-style ratio, see below                                          |
| S5  | **Cluster**                     | Which broad space does it belong to, and how big is that space? | k-means cluster of the idea, cluster size percentile                |

S1 and S2 look similar but catch different cases. One copy-paste twin in an empty area has
high S1 and low S2. A busy area with no exact twin has moderate S1 and high S2. Both
matter to a student.

### S3: where τ comes from

τ is the similarity above which two projects count as "the same idea." Until we have
labelled pairs (M10), set it from the corpus: τ = the 99th percentile of nearest-neighbour
similarities (the closest 1% of pairs in our own data). In M10 we replace it with the
threshold that maximises F1 on the labelled similar/dissimilar pairs, and document both.

### S4: relative density (Local Outlier Factor idea)

kNN distance alone can't tell "the edge of a crowded area" from "the middle of a medium
one." LOF (Breunig et al., 2000) compares a point's local density with the local density
of its neighbours: a ratio above 1 means the point sits in a sparser spot than the projects
around it, which is a decent signal of a novel angle on a known theme. It needs each
neighbour's own k-distance, which we precompute anyway for calibration, so it costs one
extra lookup, not k extra kNN queries.

Cost: one more concept to explain, and the ratio is noisy for small k.

### S5: clustering (k-means)

`ml-kmeans` on L2-normalised vectors. On unit vectors, Euclidean k-means groups by angle,
which approximates spherical k-means, i.e. clustering by cosine. Run as a batch job after
crawls, not per request; the idea is assigned to the nearest centroid at query time.

Honest limits, which the README will state: k-means needs k chosen up front (we'd pick it
by silhouette score over a small range), assumes roughly round, similar-sized clusters,
and forces every point into a cluster (no "noise" label). HDBSCAN handles all three
better, but there is no maintained JS implementation. The documented fallback is a small
Python sidecar running HDBSCAN on the same vectors.

## Turning signals into one score

### Option A: single signal

`uniqueness = 100 − percentile(S2)`. One number, one sentence to explain. It misses the
"one exact twin in an empty space" case (S1).

### Option B: transparent weighted composite (recommended)

```
crowding = w1·P(S1) + w2·P(S2) [+ w4·P(S4 inverted)]     (each P in 0..1, weights sum to 1)
uniqueness = round(100 × (1 − crowding))
if S3 ≥ NEAR_DUP_CAP_COUNT: uniqueness = min(uniqueness, NEAR_DUP_CAP_SCORE)
```

Initial scoring parameters
`w1 = 0.4` (closest match), `w2 = 0.6` (crowding); near-duplicate cap: 3 or more
near-duplicates caps the score at 25.

Why a cap instead of a third weight: if several projects are essentially your idea, no
amount of empty space nearby should make it look unique. A cap encodes that rule directly
and is easier to defend than a weight.

The report shows every sub-score next to the total, so nothing is hidden.

### Option C: learned weights

Fit weights on labelled data. **Rejected:** we have no ground truth for "how unique is
this idea." Fitting would just bake in whatever we labelled.

## Confidence: "unique" might just mean "not in our corpus"

A high score can mean a novel idea, or a space our crawl didn't cover. Two cheap guards:

- **Coverage warning**: if even the best match is below the 5th-percentile
  nearest-neighbour similarity, say so explicitly ("we found little related work; this may
  be a gap in our data").
- **Short-input warning**: ideas under ~40 words embed poorly; ask for more detail.

## Edge cases the tests will pin down

- Corpus smaller than k: use what exists, mark low confidence.
- Exact duplicate (similarity 1.0): closest-match percentile 1.0 → score near 0.
- Ties in the calibration array: percentile = share of values strictly below plus half the
  equal ones (mid-rank), so ties don't bias the result.
- Zero or invalid vectors are rejected before scoring (already enforced in M2).
- A model with no calibration data yet: score unavailable, not a made-up number.

## Where the code goes

- `packages/core/src/uniqueness.ts`: pure. Takes neighbour similarities plus calibration
  arrays and returns sub-scores, total, flags and reasons. Table-driven tests.
- `packages/core/src/percentile.ts`: binary-search percentile rank with mid-rank ties.
- `packages/db`: a `knn_stats` table (document, model, top-1 sim, mean top-k sim,
  k-distance), filled by a worker batch job after embedding; plus a `clusters` table.
- `apps/api`: `POST /uniqueness` (or extend `/similar`) returning the score breakdown and
  the neighbours as evidence.

## Decisions (final)

| #   | Decision                   | Chosen                                                                                                      | Why                                                                                                                     |
| --- | -------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 1   | Score formula              | **B**: 0.4 × closest-match percentile + 0.6 × crowding percentile, plus a near-duplicate cap. No LOF in v1. | Two signals cover both failure cases (one twin, busy space). LOF is the hardest part to explain and adds little on top. |
| 2   | Near-duplicate threshold τ | Corpus 99th percentile of nearest-neighbour similarity; re-fit on labelled pairs in M10.                    | No labels yet; a corpus-relative value stays meaningful if the model changes.                                           |
| 3   | k                          | 10                                                                                                          | Enough neighbours for a stable mean; cheap to precompute for every project.                                             |
| 4   | Clustering                 | Labels the idea's space and groups the trend graph (M4); not part of the score.                             | Cluster size repeats what crowding already measures, with k-means' extra assumptions on top.                            |
| 5   | Recency                    | Not weighted in v1.                                                                                         | The trend graph shows time separately; mixing them hides which effect drove the score.                                  |
| 6   | Weights / cap              | 0.4 / 0.6; 3 or more near-duplicates cap the score at 25.                                                   | Crowding gets more weight because it averages 10 neighbours, so it is less noisy than a single closest match.           |

## Measuring like with like (added during M4, after live testing)

The calibration has to measure corpus projects **the same way** an idea is measured, or
the percentiles compare different things. The first version did not:

- Corpus projects were measured by their **full README** vector against the corpus.
- An idea is a **short paragraph** compared against those same full READMEs.

A short text is always a bit less similar to a long document than two long documents are
to each other. Measured on 200 random repos (nomic, top-1 similarity):

| How a project was measured                  | p10   | median    | p90   |
| ------------------------------------------- | ----- | --------- | ----- |
| A. Full README vs corpus (first version)    | 0.789 | **0.845** | 0.912 |
| B. Short description, document prefix (now) | 0.761 | **0.832** | 0.890 |
| C. Short description, search-query prefix   | 0.746 | **0.819** | 0.881 |

On a scale this compressed, a 0.013 shift at the median moves percentiles a lot. Under
version A every idea looked less crowded than it was, so uniqueness was overstated.

**Fix:** each project is now represented by a short, idea-like description (name, one-line
summary, topics; the start of the README if it has no summary), embedded exactly like a
user's idea, and its neighbours are found among the full documents. Ideas use the same
document-style prefix (`embedIdea`), because they are compared with projects as peers, not
used as search queries. Old stats were cleared by migration `0007` and recomputed.

Remaining gap, stated honestly: a user may write a longer idea (features, stack, pasted
README) than a typical repo summary, which pushes its similarities slightly up. That makes
the score slightly conservative (less unique), which is the safer direction.
