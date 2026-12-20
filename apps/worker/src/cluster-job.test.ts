import { l2Normalize, seededRandom } from '@ideascope/core';
import type { ClusteringInput, ClusterRow } from '@ideascope/db';
import { kmeans } from 'ml-kmeans';
import { describe, expect, it } from 'vitest';
import { MIN_CLUSTERING_CORPUS, runClustering, type ClusterDeps, type KMeans } from './cluster-job';

function corpus(perTheme: number): ClusteringInput[] {
  const random = seededRandom(1);
  const themes = [
    { axis: 0, topics: ['rag', 'llm'] },
    { axis: 5, topics: ['kanban', 'tasks'] },
    { axis: 10, topics: ['weather', 'forecast'] },
  ];
  let id = 0;
  return themes.flatMap((theme) =>
    Array.from({ length: perTheme }, () => {
      const v = Array.from({ length: 16 }, () => (random() - 0.5) * 0.2);
      v[theme.axis]! += 1;
      id += 1;
      return { documentId: id, embedding: l2Normalize(v), title: `u/p${id}`, topics: theme.topics };
    }),
  );
}

const realKMeans: KMeans = (data, k, seed) => {
  const r = kmeans(data, k, { seed, initialization: 'kmeans++', maxIterations: 50 });
  return { clusters: r.clusters, centroids: r.centroids };
};

function deps(input: ClusteringInput[], kmeansFn: KMeans = realKMeans) {
  const saved: { rows: ClusterRow[]; assignments: { documentId: number; clusterId: number }[] }[] =
    [];
  const d: ClusterDeps = {
    model: 'bge-small-en-v1.5',
    load: () => Promise.resolve(input),
    kmeans: kmeansFn,
    save: (rows, assignments) => {
      saved.push({ rows, assignments });
      return Promise.resolve();
    },
    log: () => {},
  };
  return { d, saved };
}

describe('runClustering', () => {
  it('skips a corpus that is too small', async () => {
    const { d, saved } = deps(corpus(10));
    expect(await runClustering(d)).toMatchObject({ kind: 'skipped' });
    expect(saved).toEqual([]);
    expect(MIN_CLUSTERING_CORPUS).toBeGreaterThan(30);
  });

  it('assigns every project, records sizes, and labels clusters with their themes', async () => {
    const input = corpus(100); // 300 projects
    const { d, saved } = deps(input);
    const outcome = await runClustering(d);

    expect(outcome).toMatchObject({ kind: 'clustered', documents: 300 });
    const { rows, assignments } = saved[0]!;
    expect(assignments).toHaveLength(300);
    expect(rows.reduce((sum, r) => sum + r.size, 0)).toBe(300);

    const clusterOf = new Map(assignments.map((a) => [a.documentId, a.clusterId]));
    const labelOf = new Map(rows.map((r) => [r.clusterId, r.labelTerms]));
    expect(labelOf.get(clusterOf.get(1)!)).toEqual(expect.arrayContaining(['rag', 'llm']));
    expect(labelOf.get(clusterOf.get(150)!)).toEqual(expect.arrayContaining(['kanban']));
    expect(labelOf.get(clusterOf.get(300)!)).toEqual(expect.arrayContaining(['weather']));
  });

  it('only tries K values that leave enough projects per cluster', async () => {
    const tried: number[] = [];
    const spy: KMeans = (data, k, seed) => {
      tried.push(k);
      return realKMeans(data, k, seed);
    };
    const { d } = deps(corpus(100), spy); 
    await runClustering(d);
    expect(tried).toEqual([8, 12]);
  });
});
