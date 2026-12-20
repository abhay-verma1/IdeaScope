import { describe, expect, it } from 'vitest';
import { CAPABILITY_IDS } from './estimation-catalogue';
import type { RiskComponent } from './estimation';
import {
  CAPABILITY_QUESTIONS,
  depthScore,
  feasibilityScore,
  INTERVIEW_WEIGHTS,
  interviewValue,
  lowerFirst,
  MAX_QUESTIONS,
  selectQuestions,
  type InterviewInput,
} from './interview';

const risk = (id: RiskComponent['id'], level: RiskComponent['level']): RiskComponent => ({
  id,
  label: id,
  level,
  summary: '',
  evidence: [],
});

const base: InterviewInput = {
  uniqueness: 60,
  closestProject: 'someone/chatpdf',
  capabilities: ['llm', 'search', 'file_upload'],
  services: [],
  risks: [risk('scope', 'medium'), risk('completion', 'high'), risk('data', 'low')],
  completion: null,
};

describe('weights and bank', () => {
  it('weights sum to 1', () => {
    const sum = Object.values(INTERVIEW_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('every capability has a question', () => {
    for (const id of CAPABILITY_IDS) expect(CAPABILITY_QUESTIONS[id].question).toBeTruthy();
  });
});

describe('depthScore', () => {
  it.each([
    [[], 0],
    [['database'], 10],
    [['llm', 'search', 'file_upload'], 60],
    [['realtime', 'search', 'media', 'recommendations'], 100], // 12 points, capped
  ] as const)('%j -> %i', (caps, value) => {
    expect(depthScore(caps).value).toBe(value);
  });
});

describe('feasibilityScore', () => {
  it.each([
    [[], 100],
    [[risk('scope', 'medium')], 90],
    [[risk('scope', 'high'), risk('deployment', 'high'), risk('data', 'medium')], 40],
    [[risk('completion', 'unknown'), risk('scope', 'low')], 100],
    [Array.from({ length: 5 }, () => risk('scope', 'high')), 0], // floored
  ])('%#', (risks, value) => {
    expect(feasibilityScore(risks).value).toBe(value);
  });
});

describe('interviewValue', () => {
  it('is the weighted mean of available sub-scores, rescaled without completion', () => {
    const v = interviewValue(base);
    // uniqueness 60, depth 60, feasibility 100 - 25 - 10 = 65; weights .3/.35/.15 over .8
    const expected = (60 * 0.3 + 60 * 0.35 + 65 * 0.15) / 0.8;
    expect(v.score).toBe(Math.round(expected));
    expect(v.potential).toBe(true);
    const completion = v.subScores.find((s) => s.id === 'completion');
    expect(completion).toMatchObject({ value: null, effectiveWeight: 0, contribution: 0 });
    const total = v.subScores.reduce((s, x) => s + x.effectiveWeight, 0);
    expect(total).toBeCloseTo(1, 10);
    expect(v.formula).toBe('38% × uniqueness + 44% × technical depth + 19% × feasibility');
  });

  it('uses every weight when the project is tracked', () => {
    const v = interviewValue({ ...base, completion: 0.5 });
    expect(v.potential).toBe(false);
    expect(v.score).toBe(Math.round(60 * 0.3 + 60 * 0.35 + 65 * 0.15 + 50 * 0.2));
  });

  it('leaves uniqueness out before calibration', () => {
    const v = interviewValue({ ...base, uniqueness: null, closestProject: null });
    expect(v.subScores.find((s) => s.id === 'uniqueness')?.effectiveWeight).toBe(0);
    expect(v.score).toBe(Math.round((60 * 0.35 + 65 * 0.15) / 0.5));
  });

  it('a bare idea with nothing detected still gets a score', () => {
    const v = interviewValue({
      uniqueness: null,
      closestProject: null,
      capabilities: [],
      services: [],
      risks: [],
      completion: null,
    });
    expect(v.score).toBe(Math.round((0 * 0.35 + 100 * 0.15) / 0.5));
    expect(v.questions.length).toBe(4); // the generic ones
  });

  it('talking points mark strengths and weak spots', () => {
    const v = interviewValue({ ...base, uniqueness: 20, completion: 0.9 });
    expect(v.talkingPoints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'weak_spot', subScore: 'uniqueness' }),
        expect.objectContaining({ kind: 'strength', subScore: 'completion' }),
      ]),
    );
    expect(v.talkingPoints.find((t) => t.subScore === 'uniqueness')?.text).toContain(
      'someone/chatpdf',
    );
  });
});

describe('selectQuestions', () => {
  it('starts with the evidence question, then deep capabilities, and keeps two generic ones', () => {
    const qs = selectQuestions({
      ...base,
      capabilities: ['auth', 'realtime', 'search', 'llm', 'payments', 'background_jobs', 'media'],
      services: ['stripe', 'x_api'],
      risks: [risk('deployment', 'high')],
    });
    expect(qs).toHaveLength(MAX_QUESTIONS);
    expect(qs[0]?.id).toBe('evidence:closest');
    expect(qs[0]?.question).toContain('someone/chatpdf');
    expect(qs[1]?.trigger).toMatch(/capability:(realtime|search|media)/);
    expect(qs.filter((q) => q.trigger === 'generic')).toHaveLength(2);
    expect(new Set(qs.map((q) => q.id)).size).toBe(qs.length);
  });

  it('adds risk questions only for high risks', () => {
    const qs = selectQuestions({ ...base, capabilities: [], risks: [risk('completion', 'high')] });
    expect(qs.map((q) => q.id)).toContain('risk:completion');
    const none = selectQuestions({
      ...base,
      capabilities: [],
      risks: [risk('completion', 'medium')],
    });
    expect(none.map((q) => q.id)).not.toContain('risk:completion');
  });
});

describe('lowerFirst', () => {
  it.each([
    ['Realtime updates', 'realtime updates'],
    ['LLM calls', 'LLM calls'],
    ['', ''],
  ])('%s -> %s', (a, b) => {
    expect(lowerFirst(a)).toBe(b);
  });
});
