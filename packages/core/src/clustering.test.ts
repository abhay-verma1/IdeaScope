import { describe, expect, it } from 'vitest';
import {
  clusterLabels,
  nearestCentroid,
  projectTerms,
  sampleIndices,
  seededRandom,
  silhouetteScore,
} from './clustering';

describe('nearestCentroid', () => {
  it('picks the centroid with the highest cosine similarity', () => {
    const r = nearestCentroid(
      [1, 0.1],
      [
        [0, 1],
        [5, 0], 
        [-1, 0],
      ],
    );
    expect(r.index).toBe(1);
    expect(r.similarity).toBeCloseTo(0.995, 3);
  });

  it('throws without centroids', () => {
    expect(() => nearestCentroid([1], [])).toThrow(RangeError);
  });
});

describe('silhouetteScore', () => {
  const tight = [
    [1, 0],
    [0.99, 0.05],
    [0, 1],
    [0.05, 0.99],
  ];

  it('is close to 1 for well-separated clusters', () => {
    expect(silhouetteScore(tight, [0, 0, 1, 1])).toBeGreaterThan(0.9);
  });

  it('is negative when points are assigned to the wrong clusters', () => {
    expect(silhouetteScore(tight, [0, 1, 0, 1])).toBeLessThan(0);
  });

  it('is 0 with a single cluster or fewer than two points', () => {
    expect(silhouetteScore(tight, [0, 0, 0, 0])).toBe(0);
    expect(silhouetteScore([[1, 0]], [0])).toBe(0);
  });

  it('rejects mismatched inputs', () => {
    expect(() => silhouetteScore(tight, [0])).toThrow(RangeError);
  });
});

describe('seededRandom / sampleIndices', () => {
  it('is reproducible for a seed and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const xs = Array.from({ length: 100 }, () => a());
    expect(Array.from({ length: 100 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });

  it('samples distinct indices within range', () => {
    const s = sampleIndices(1000, 50, 7);
    expect(s).toHaveLength(50);
    expect(new Set(s).size).toBe(50);
    expect(s.every((i) => i >= 0 && i < 1000)).toBe(true);
    expect(sampleIndices(1000, 50, 7)).toEqual(s);
  });

  it('returns everything when the sample is larger than n', () => {
    expect(sampleIndices(5, 50, 1).sort()).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('projectTerms', () => {
  it('combines topics and repo-name words, dropping generic ones', () => {
    expect(projectTerms(['RAG', 'llm'], 'alice/pdf-chat-app')).toEqual([
      'rag',
      'llm',
      'pdf',
      'chat',
    ]);
    expect(projectTerms(null, 'bob/myKanbanBoard')).toEqual(['kanban', 'board']);
  });
});

describe('clusterLabels', () => {
  it('prefers terms over-represented in the cluster to terms common everywhere', () => {
    const projects = [
      ...Array.from({ length: 10 }, () => ['react', 'rag', 'llm']),
      ...Array.from({ length: 10 }, () => ['react', 'kanban']),
    ];
    const labels = [...new Array<number>(10).fill(0), ...new Array<number>(10).fill(1)];
    const [c0, c1] = clusterLabels(projects, labels, 2);
    expect(c0!.slice(0, 2).sort()).toEqual(['llm', 'rag']);
    expect(c0!.at(-1)).toBe('react'); 
    expect(c1![0]).toBe('kanban');
  });

  it('ignores rare terms that would win on lift alone', () => {
    const projects = [['rare'], ...Array.from({ length: 19 }, () => ['chatbot'])];
    const labels = new Array<number>(20).fill(0);
    expect(clusterLabels(projects, labels, 1)[0]).toEqual(['chatbot']);
  });

  it('returns an empty label for an empty cluster', () => {
    expect(clusterLabels([['a', 'b']], [0], 2)[1]).toEqual([]);
  });
});
