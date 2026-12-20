import { and, asc, eq, isNull } from 'drizzle-orm';
import type { AnyDb } from './client';
import { clusters, documentClusters, documents, embeddings, githubRepos } from './schema';

export interface ClusteringInput {
  documentId: number;
  embedding: number[];
  title: string;
  topics: string[] | null;
}

export async function loadClusteringInput(db: AnyDb, model: string): Promise<ClusteringInput[]> {
  return db
    .select({
      documentId: embeddings.documentId,
      embedding: embeddings.embedding,
      title: documents.title,
      topics: githubRepos.topics,
    })
    .from(embeddings)
    .innerJoin(documents, eq(documents.id, embeddings.documentId))
    .leftJoin(githubRepos, eq(githubRepos.documentId, documents.id))
    .where(and(eq(embeddings.model, model), isNull(documents.duplicateOfId)))
    .orderBy(asc(embeddings.documentId));
}

export interface ClusterRow {
  clusterId: number;
  size: number;
  labelTerms: string[];
  centroid: number[];
}

const INSERT_CHUNK = 1_000;

export async function replaceClusters(
  db: AnyDb,
  model: string,
  rows: ClusterRow[],
  assignments: { documentId: number; clusterId: number }[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(documentClusters).where(eq(documentClusters.model, model));
    await tx.delete(clusters).where(eq(clusters.model, model));
    if (rows.length > 0) await tx.insert(clusters).values(rows.map((r) => ({ ...r, model })));
    for (let i = 0; i < assignments.length; i += INSERT_CHUNK) {
      await tx
        .insert(documentClusters)
        .values(assignments.slice(i, i + INSERT_CHUNK).map((a) => ({ ...a, model })));
    }
  });
}

export async function loadClusters(db: AnyDb, model: string): Promise<ClusterRow[]> {
  return db
    .select({
      clusterId: clusters.clusterId,
      size: clusters.size,
      labelTerms: clusters.labelTerms,
      centroid: clusters.centroid,
    })
    .from(clusters)
    .where(eq(clusters.model, model))
    .orderBy(asc(clusters.clusterId));
}
