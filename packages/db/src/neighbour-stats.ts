import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { AnyDb } from './client';
import { documents, embeddings, githubRepos, neighbourStats } from './schema';

export interface DocumentForStats {
  documentId: number;
  source: 'github' | 'reddit';
  title: string;
  summary: string | null;
  topics: string[] | null;
  bodyText: string;
}

export async function listDocumentsForNeighbourStats(
  db: AnyDb,
  options: { model: string; staleBefore: Date; limit: number },
): Promise<DocumentForStats[]> {
  return db
    .select({
      documentId: embeddings.documentId,
      source: documents.source,
      title: documents.title,
      summary: documents.summary,
      topics: githubRepos.topics,
      bodyText: documents.bodyText,
    })
    .from(embeddings)
    .innerJoin(documents, eq(documents.id, embeddings.documentId))
    .leftJoin(githubRepos, eq(githubRepos.documentId, documents.id))
    .leftJoin(
      neighbourStats,
      and(
        eq(neighbourStats.documentId, embeddings.documentId),
        eq(neighbourStats.model, embeddings.model),
      ),
    )
    .where(
      and(
        eq(embeddings.model, options.model),
        isNull(documents.duplicateOfId),
        or(
          isNull(neighbourStats.documentId),
          lt(neighbourStats.computedAt, embeddings.embeddedAt),
          lt(neighbourStats.computedAt, options.staleBefore),
        ),
      ),
    )
    .orderBy(asc(neighbourStats.computedAt), asc(embeddings.documentId))
    .limit(options.limit);
}

export interface NewNeighbourStats {
  documentId: number;
  model: string;
  k: number;
  top1: number;
  meanTopK: number;
}

export async function upsertNeighbourStats(db: AnyDb, rows: NewNeighbourStats[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(neighbourStats)
    .values(rows)
    .onConflictDoUpdate({
      target: [neighbourStats.documentId, neighbourStats.model],
      set: {
        k: sql`excluded.k`,
        top1: sql`excluded.top1`,
        meanTopK: sql`excluded.mean_top_k`,
        computedAt: sql`now()`,
      },
    });
}

export async function loadNeighbourStats(
  db: AnyDb,
  model: string,
): Promise<{ top1: number; meanTopK: number }[]> {
  return db
    .select({ top1: neighbourStats.top1, meanTopK: neighbourStats.meanTopK })
    .from(neighbourStats)
    .innerJoin(documents, eq(documents.id, neighbourStats.documentId))
    .where(and(eq(neighbourStats.model, model), isNull(documents.duplicateOfId)));
}
