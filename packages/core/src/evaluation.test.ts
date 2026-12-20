import { describe, expect, it } from 'vitest';
import {
  averagePrecision,
  bestF1,
  confusionAt,
  crossValidatedF1,
  precisionRecallCurve,
  summariseBacktest,
  type ScoredPair,
} from './evaluation';

const pairs: ScoredPair[] = [
  { score: 0.9, similar: true },
  { score: 0.8, similar: true },
  { score: 0.7, similar: false },
  { score: 0.6, similar: true },
  { score: 0.5, similar: false },
];

describe('confusionAt', () => {
  it.each([
    [0.75, 2, 0, 1, 2, 1, 2 / 3],
    [0.55, 3, 1, 0, 1, 0.75, 1],
    [0.95, 0, 0, 3, 2, 1, 0],
  ])('threshold %s', (t, tp, fp, fn, tn, precision, recall) => {
    const c = confusionAt(pairs, t);
    expect([c.truePositives, c.falsePositives, c.falseNegatives, c.trueNegatives]).toEqual([
      tp,
      fp,
      fn,
      tn,
    ]);
    expect(c.precision).toBeCloseTo(precision, 10);
    expect(c.recall).toBeCloseTo(recall, 10);
  });

  it('F1 is 0, not NaN, when nothing is right', () => {
    expect(confusionAt([{ score: 0.1, similar: true }], 0.5).f1).toBe(0);
    expect(confusionAt([], 0.5)).toMatchObject({ precision: 1, recall: 0, f1: 0 });
  });
});

describe('precision-recall curve', () => {
  it('has one point per distinct score, strictest first', () => {
    const curve = precisionRecallCurve([...pairs, { score: 0.9, similar: false }]);
    expect(curve.map((p) => p.threshold)).toEqual([0.9, 0.8, 0.7, 0.6, 0.5]);
    expect(curve.at(-1)?.recall).toBe(1);
  });

  it('average precision is 1 for a perfect ranking and lower otherwise', () => {
    expect(
      averagePrecision([
        { score: 0.9, similar: true },
        { score: 0.1, similar: false },
      ]),
    ).toBe(1);
    // recall steps 1/3 at P=1, 2/3 at P=1, 1 at P=0.75
    expect(averagePrecision(pairs)).toBeCloseTo((1 + 1 + 0.75) / 3, 10);
    expect(averagePrecision([])).toBe(0);
  });

  it('best F1 finds the threshold with the highest F1', () => {
    const best = bestF1(pairs);
    expect(best?.threshold).toBe(0.6);
    expect(best?.f1).toBeCloseTo((2 * 0.75) / 1.75, 10);
    expect(bestF1([])).toBeNull();
  });
});

describe('summariseBacktest', () => {
  it('reports coverage, log error and bias over answered repos', () => {
    const s = summariseBacktest([
      { actualDays: 10, predicted: { p25: 5, median: 10, p75: 20 } }, // inside, ratio 1
      { actualDays: 100, predicted: { p25: 10, median: 50, p75: 60 } }, // outside, ratio 0.5
      { actualDays: 10, predicted: { p25: 15, median: 40, p75: 60 } }, // outside, ratio 4
      { actualDays: 30, predicted: null },
    ]);
    expect(s.repos).toBe(4);
    expect(s.answered).toBe(3);
    expect(s.coverage).toBeCloseTo(1 / 3, 10);
    expect(s.medianRatio).toBe(1);
    expect(s.medianAbsLogError).toBeCloseTo(Math.log(2), 10);
  });

  it('nothing answered gives nulls', () => {
    expect(summariseBacktest([{ actualDays: 5, predicted: null }])).toMatchObject({
      answered: 0,
      coverage: null,
      medianAbsLogError: null,
    });
  });
});

describe('crossValidatedF1', () => {
  it('scores each group with a threshold fitted on the others', () => {
    // Groups a and b separate cleanly at 0.6; group c's similar pair scores low.
    const pairs = [
      { group: 'a', score: 0.8, similar: true },
      { group: 'a', score: 0.4, similar: false },
      { group: 'b', score: 0.7, similar: true },
      { group: 'b', score: 0.5, similar: false },
      { group: 'c', score: 0.55, similar: true },
      { group: 'c', score: 0.3, similar: false },
    ];
    const cv = crossValidatedF1(pairs);
    expect(cv).not.toBeNull();
    expect(cv!.truePositives + cv!.falseNegatives).toBe(3);
    expect(cv!.trueNegatives + cv!.falsePositives).toBe(3);
    // In-sample best F1 is perfect (threshold 0.55); held out, group c's pair is missed.
    expect(bestF1(pairs)?.f1).toBe(1);
    expect(cv!.f1).toBeLessThan(1);
  });

  it('needs at least two groups', () => {
    expect(crossValidatedF1([{ group: 'a', score: 1, similar: true }])).toBeNull();
    expect(crossValidatedF1([])).toBeNull();
  });
});
