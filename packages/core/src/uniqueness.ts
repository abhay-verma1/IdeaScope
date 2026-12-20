import { clamp } from './math';
import { percentileRank, quantile, sortedAscending } from './percentile';

/** Neighbours considered per project and per idea. */
export const UNIQUENESS_K = 10;
/** Weight of "how close is the single nearest project". */
export const CLOSEST_MATCH_WEIGHT = 0.4;
/** Weight of "how close are the k nearest projects on average". Higher: averaging 10 is less noisy. */
export const CROWDING_WEIGHT = 0.6;
/**
 * Near-duplicate threshold = this quantile of corpus closest-match similarities, i.e. a
 * pair counts as "the same idea" if it is as close as the closest 1% of pairs in the
 * corpus.
 */
export const NEAR_DUPLICATE_QUANTILE = 0.99;
/** With this many near-duplicates or more, the score can't exceed NEAR_DUPLICATE_CAP_SCORE. */
export const NEAR_DUPLICATE_CAP_COUNT = 3;
export const NEAR_DUPLICATE_CAP_SCORE = 25;
/**
 * If even the closest match is below this quantile of corpus closest-match similarities,
 * the idea is far from everything we have: possibly novel, possibly a gap in our data.
 */
export const LOW_COVERAGE_QUANTILE = 0.05;
/** Ideas described in fewer words embed poorly; the result is flagged. */
export const MIN_IDEA_WORDS = 40;
/** Below this many calibrated projects, percentiles are too coarse to report. */
export const MIN_CALIBRATION_SIZE = 50;

/** A project's (or idea's) view of its neighbourhood. */
export interface NeighbourStats {
  /** Cosine similarity to the nearest neighbour. */
  top1: number;
  /** Mean cosine similarity of the k nearest neighbours. */
  meanTopK: number;
}

/**
 * Summary statistics from k similarities (any order). Used both for corpus projects
 * (precomputed by the worker) and for the idea at request time, so both are measured
 * the same way.
 */
export function neighbourStats(similarities: readonly number[], k = UNIQUENESS_K): NeighbourStats {
  if (similarities.length === 0)
    throw new RangeError('neighbourStats needs at least one similarity');
  for (const s of similarities) {
    if (!(s >= -1 && s <= 1)) throw new RangeError(`similarity out of range: ${s}`);
  }
  const top = [...similarities].sort((a, b) => b - a).slice(0, k);
  return { top1: top[0]!, meanTopK: top.reduce((sum, s) => sum + s, 0) / top.length };
}

export interface Calibration {
  k: number;
  /** Number of corpus projects the distribution was built from. */
  size: number;
  top1Sorted: number[];
  meanTopKSorted: number[];
  nearDuplicateThreshold: number;
  lowCoverageThreshold: number;
}

/** Builds the reference distribution from every project's stats. Null if too few projects. */
export function buildCalibration(
  stats: readonly NeighbourStats[],
  k = UNIQUENESS_K,
): Calibration | null {
  if (stats.length < MIN_CALIBRATION_SIZE) return null;
  const top1Sorted = sortedAscending(stats.map((s) => s.top1));
  return {
    k,
    size: stats.length,
    top1Sorted,
    meanTopKSorted: sortedAscending(stats.map((s) => s.meanTopK)),
    nearDuplicateThreshold: quantile(top1Sorted, NEAR_DUPLICATE_QUANTILE),
    lowCoverageThreshold: quantile(top1Sorted, LOW_COVERAGE_QUANTILE),
  };
}

export type UniquenessFlag = 'low_coverage' | 'short_input' | 'few_neighbours';

export interface UniquenessResult {
  /** 0 = essentially already built many times, 100 = nothing like it in the corpus. */
  score: number;
  closestMatch: { similarity: number; percentile: number };
  crowding: { meanSimilarity: number; percentile: number; neighbours: number };
  nearDuplicates: { count: number; threshold: number };
  cappedByNearDuplicates: boolean;
  flags: UniquenessFlag[];
  /** Deterministic plain-language reasons, one per signal. The LLM may rephrase, never change them. */
  explanation: string[];
}

const pct = (p: number) => `${Math.round(p * 100)}%`;
const sim = (s: number) => s.toFixed(2);

export function scoreUniqueness(input: {
  /** Cosine similarities of the idea to its nearest corpus projects (any order). */
  neighbourSimilarities: readonly number[];
  calibration: Calibration;
  ideaWordCount: number;
}): UniquenessResult {
  const { calibration: cal } = input;
  const stats = neighbourStats(input.neighbourSimilarities, cal.k);
  const neighbours = Math.min(input.neighbourSimilarities.length, cal.k);

  const closestPct = percentileRank(cal.top1Sorted, stats.top1);
  const crowdingPct = percentileRank(cal.meanTopKSorted, stats.meanTopK);
  const crowding = CLOSEST_MATCH_WEIGHT * closestPct + CROWDING_WEIGHT * crowdingPct;
  let score = Math.round(clamp(100 * (1 - crowding), 0, 100));

  const nearDuplicateCount = input.neighbourSimilarities.filter(
    (s) => s >= cal.nearDuplicateThreshold,
  ).length;
  const capped = nearDuplicateCount >= NEAR_DUPLICATE_CAP_COUNT && score > NEAR_DUPLICATE_CAP_SCORE;
  if (capped) score = NEAR_DUPLICATE_CAP_SCORE;

  const flags: UniquenessFlag[] = [];
  if (stats.top1 < cal.lowCoverageThreshold) flags.push('low_coverage');
  if (input.ideaWordCount < MIN_IDEA_WORDS) flags.push('short_input');
  if (neighbours < cal.k) flags.push('few_neighbours');

  const explanation = [
    `Closest match: similarity ${sim(stats.top1)}, closer than ${pct(closestPct)} of existing projects' closest matches.`,
    `Crowding: the ${neighbours} nearest projects average ${sim(stats.meanTopK)}, more crowded than ${pct(crowdingPct)} of existing projects' neighbourhoods.`,
    nearDuplicateCount === 0
      ? `Near-duplicates: none (threshold ${sim(cal.nearDuplicateThreshold)}).`
      : `Near-duplicates: ${nearDuplicateCount} project${nearDuplicateCount === 1 ? '' : 's'} at or above ${sim(cal.nearDuplicateThreshold)}.`,
  ];
  if (capped) {
    explanation.push(
      `Score capped at ${NEAR_DUPLICATE_CAP_SCORE} because ${nearDuplicateCount} near-duplicates exist.`,
    );
  }
  if (flags.includes('low_coverage')) {
    explanation.push(
      'Little related work found. This may be a new idea, or a gap in our data; check the evidence.',
    );
  }
  if (flags.includes('short_input')) {
    explanation.push(
      `The description is short (under ${MIN_IDEA_WORDS} words); add detail for a more reliable score.`,
    );
  }

  return {
    score,
    closestMatch: { similarity: stats.top1, percentile: closestPct },
    crowding: { meanSimilarity: stats.meanTopK, percentile: crowdingPct, neighbours },
    nearDuplicates: { count: nearDuplicateCount, threshold: cal.nearDuplicateThreshold },
    cappedByNearDuplicates: capped,
    flags,
    explanation,
  };
}

/**
 * Plain-language bands for the score, shown next to the number. Display only: the score
 * itself is the number above, and these cut-offs are round quarters, not fitted.
 */
export const UNIQUENESS_BANDS = [
  { min: 75, label: 'Open space', summary: 'Few projects like this exist in our corpus.' },
  { min: 50, label: 'Some room', summary: 'Related work exists, but the space is not packed.' },
  {
    min: 25,
    label: 'Crowded',
    summary: 'Many similar projects exist; you will need a clear angle.',
  },
  { min: 0, label: 'Very crowded', summary: 'This idea has been built many times.' },
] as const;

export type UniquenessBand = (typeof UNIQUENESS_BANDS)[number];

export function uniquenessBand(score: number): UniquenessBand {
  return (
    UNIQUENESS_BANDS.find((b) => score >= b.min) ?? UNIQUENESS_BANDS[UNIQUENESS_BANDS.length - 1]!
  );
}
