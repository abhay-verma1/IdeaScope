import { buildRiskReport, CATALOGUE_CHECKED_AT } from '@ideascope/core';
import {
  interviewResponseSchema,
  type InterviewRequest,
  type RiskResponse,
  type UniquenessResponse,
} from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { interviewForIdea, type InterviewDeps } from './interview';
import { EmbeddingUnavailableError } from './similar';

const request: InterviewRequest = {
  idea: {
    title: 'Live trivia',
    description: 'A realtime multiplayer trivia game where an LLM writes the questions.',
    features: [],
    techStack: [],
  },
};

const risk: RiskResponse = {
  model: 'nomic-embed-text',
  detected: { capabilities: [], services: [], mentionsDataset: false },
  used: { capabilities: ['realtime', 'llm'], services: [] },
  report: buildRiskReport({
    capabilities: ['realtime', 'llm'],
    services: [],
    mentionsDataset: false,
    similar: [],
    corpusEarlyStop: null,
    klocSamples: [],
    now: new Date('2026-10-28Z'),
  }),
  similarProjects: 0,
  notes: ['risk note'],
  catalogueCheckedAt: CATALOGUE_CHECKED_AT,
};

function uniqueness(score: number | null): UniquenessResponse {
  return {
    model: 'nomic-embed-text',
    uniqueness:
      score === null
        ? null
        : {
            score,
            closestMatch: { similarity: 0.8, percentile: 0.5 },
            crowding: { meanSimilarity: 0.7, percentile: 0.5, neighbours: 10 },
            nearDuplicates: { count: 0, threshold: 0.95 },
            cappedByNearDuplicates: false,
            flags: [],
            explanation: [],
          },
    unavailableReason: score === null ? 'still indexing' : null,
    calibratedOn: 100,
    space: null,
    neighbours: [
      {
        documentId: 1,
        source: 'github',
        title: 'someone/trivia-live',
        url: 'https://github.com/someone/trivia-live',
        summary: null,
        similarity: 0.8,
        createdAt: '2025-01-01T00:00:00.000Z',
        stars: 3,
        subreddit: null,
      },
    ],
  };
}

const deps = (over: Partial<InterviewDeps> = {}): InterviewDeps => ({
  uniqueness: () => Promise.resolve(uniqueness(70)),
  risk: () => Promise.resolve(risk),
  ...over,
});

describe('interviewForIdea', () => {
  it('combines uniqueness and the risk estimate', async () => {
    const res = await interviewForIdea(request, deps());
    expect(res.interview.subScores.find((s) => s.id === 'uniqueness')?.value).toBe(70);
    expect(res.interview.potential).toBe(true);
    expect(res.interview.questions[0]?.question).toContain('someone/trivia-live');
    expect(res.used).toEqual(risk.used);
    expect(res.notes).toEqual(['risk note']);
    expect(() => interviewResponseSchema.parse(res)).not.toThrow();
  });

  it('leaves uniqueness out, with a note, when it is unavailable', async () => {
    const res = await interviewForIdea(
      request,
      deps({ uniqueness: () => Promise.resolve(uniqueness(null)) }),
    );
    expect(res.interview.subScores.find((s) => s.id === 'uniqueness')?.value).toBeNull();
    expect(res.notes[0]).toContain('still indexing');
  });

  it('survives the embedding model being down, but not other errors', async () => {
    const down = await interviewForIdea(
      request,
      deps({ uniqueness: () => Promise.reject(new EmbeddingUnavailableError(new Error('x'))) }),
    );
    expect(down.notes[0]).toContain('not reachable');
    await expect(
      interviewForIdea(request, deps({ uniqueness: () => Promise.reject(new Error('db down')) })),
    ).rejects.toThrow('db down');
  });
});
