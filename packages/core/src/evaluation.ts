/**
 * Evaluation metrics: how well similarity separates labelled pairs, and how far time
 * estimates land from real release dates. Pure functions; the scripts in eval/ feed them.
 */
import { quantile, sortedAscending } from './percentile';

export interface ScoredPair {
  /** Cosine similarity. */
  score: number;
  /** Reference label independent of the predicted score. See docs/evaluation.md for provenance. */
  similar: boolean;
}

export interface Confusion {
  threshold: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  trueNegatives: number;
  precision: number;
  recall: number;
  f1: number;
}

/** Predict "similar" when score >= threshold, and compare with the labels. */
export function confusionAt(pairs: readonly ScoredPair[], threshold: number): Confusion {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (const p of pairs) {
    const predicted = p.score >= threshold;
    if (predicted && p.similar) tp++;
    else if (predicted) fp++;
    else if (p.similar) fn++;
    else tn++;
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    threshold,
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    trueNegatives: tn,
    precision,
    recall,
    f1,
  };
}

/** One point per distinct score, from the strictest threshold to the loosest. */
export function precisionRecallCurve(pairs: readonly ScoredPair[]): Confusion[] {
  const thresholds = [...new Set(pairs.map((p) => p.score))].sort((a, b) => b - a);
  return thresholds.map((t) => confusionAt(pairs, t));
}

/**
 * Average precision: the area under the step-wise PR curve, Σ (Rₙ − Rₙ₋₁) · Pₙ over the
 * curve's points. 1 = every similar pair outranks every dissimilar one. The chance level
 * is the share of similar pairs.
 */
export function averagePrecision(pairs: readonly ScoredPair[]): number {
  let previousRecall = 0;
  let ap = 0;
  for (const point of precisionRecallCurve(pairs)) {
    ap += (point.recall - previousRecall) * point.precision;
    previousRecall = point.recall;
  }
  return ap;
}

/**
 * The threshold with the highest F1 on these pairs. In-sample: it's fitted to the same
 * pairs it's scored on, so its F1 is optimistic. Ties go to the stricter threshold.
 */
export function bestF1(pairs: readonly ScoredPair[]): Confusion | null {
  let best: Confusion | null = null;
  for (const point of precisionRecallCurve(pairs)) {
    if (!best || point.f1 > best.f1) best = point;
  }
  return best;
}

export interface TimePrediction {
  /** Real days from repo creation to first release. */
  actualDays: number;
  /** Predicted range in days (p25 / median / p75), or null when the method gave none. */
  predicted: { p25: number; median: number; p75: number } | null;
}

export interface BacktestSummary {
  repos: number;
  /** Repos the method produced an estimate for. */
  answered: number;
  /** Share of answered repos whose actual time fell inside the predicted p25-p75 range. */
  coverage: number | null;
  /** Median of |ln(predicted median / actual)|: 0.69 means typically off by a factor of 2. */
  medianAbsLogError: number | null;
  /** Median of predicted / actual: above 1 means the method overestimates. */
  medianRatio: number | null;
}

export function summariseBacktest(predictions: readonly TimePrediction[]): BacktestSummary {
  const answered = predictions.filter(
    (p): p is TimePrediction & { predicted: NonNullable<TimePrediction['predicted']> } =>
      p.predicted !== null && p.actualDays > 0 && p.predicted.median > 0,
  );
  if (answered.length === 0) {
    return {
      repos: predictions.length,
      answered: 0,
      coverage: null,
      medianAbsLogError: null,
      medianRatio: null,
    };
  }
  const inside = answered.filter(
    (p) => p.actualDays >= p.predicted.p25 && p.actualDays <= p.predicted.p75,
  ).length;
  const ratios = answered.map((p) => p.predicted.median / p.actualDays);
  return {
    repos: predictions.length,
    answered: answered.length,
    coverage: inside / answered.length,
    medianAbsLogError: quantile(sortedAscending(ratios.map((r) => Math.abs(Math.log(r)))), 0.5),
    medianRatio: quantile(sortedAscending(ratios), 0.5),
  };
}

export interface GroupedPair extends ScoredPair {
  /** Pairs sharing a group (e.g. the same idea) are held out together. */
  group: string;
}

/**
 * Leave-one-group-out estimate of the best-F1 threshold's real performance: for each group,
 * the threshold is fitted (best F1) on all other groups and applied to the held-out one;
 * the held-out predictions are pooled into one confusion. Unlike bestF1, no pair is scored
 * with a threshold that was fitted on it. `threshold` in the result is the mean of the
 * per-fold thresholds.
 */
export function crossValidatedF1(pairs: readonly GroupedPair[]): Confusion | null {
  const groups = [...new Set(pairs.map((p) => p.group))];
  if (groups.length < 2) return null;
  const pooled: ScoredPair[] = [];
  const thresholds: number[] = [];
  for (const g of groups) {
    const fitted = bestF1(pairs.filter((p) => p.group !== g));
    if (!fitted) continue;
    thresholds.push(fitted.threshold);
    // Re-express each held-out pair as "predicted similar or not" against the fold's
    // threshold, so one pooled confusion at 0.5 counts them all.
    for (const p of pairs.filter((x) => x.group === g)) {
      pooled.push({ score: p.score >= fitted.threshold ? 1 : 0, similar: p.similar });
    }
  }
  if (thresholds.length === 0) return null;
  const mean = thresholds.reduce((a, b) => a + b, 0) / thresholds.length;
  return { ...confusionAt(pooled, 0.5), threshold: mean };
}
