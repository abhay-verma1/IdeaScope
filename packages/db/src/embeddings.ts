import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { AnyDb } from './client';
import { documents, embeddings, githubRepos, redditPosts } from './schema';

const MODEL_NAME = /^[a-z0-9][a-z0-9.-]{0,63}$/;

function modelLiteral(model: string) {
  if (!MODEL_NAME.test(model)) throw new RangeError(`invalid model name: ${model}`);
  return sql.raw(`'${model}'`);
}

function dimensionsLiteral(dimensions: number) {
  if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > 16_000) {
    throw new RangeError(`invalid dimensions: ${dimensions}`);
  }
  return sql.raw(String(dimensions));
}

function vectorLiteral(v: readonly number[]): string {
  if (v.some((x) => !Number.isFinite(x))) throw new RangeError('vector contains NaN/Infinity');
  return `[${v.join(',')}]`;
}

export interface DocumentToEmbed {
  id: number;
  source: 'github' | 'reddit';
  title: string;
  summary: string | null;
  bodyText: string;
  topics: string[] | null;
  currentTextHash: string | null;
}

export async function listDocumentsToEmbed(
  db: AnyDb,
  options: { model: string; limit: number },
): Promise<DocumentToEmbed[]> {
  return db
    .select({
      id: documents.id,
      source: documents.source,
      title: documents.title,
      summary: documents.summary,
      bodyText: documents.bodyText,
      topics: githubRepos.topics,
      currentTextHash: embeddings.textHash,
    })
    .from(documents)
    .leftJoin(githubRepos, eq(githubRepos.documentId, documents.id))
    .leftJoin(
      embeddings,
      and(eq(embeddings.documentId, documents.id), eq(embeddings.model, options.model)),
    )
    .where(
      and(
        isNull(documents.duplicateOfId),
        or(isNull(embeddings.documentId), lt(embeddings.embeddedAt, documents.lastSeenAt)),
      ),
    )
    .orderBy(asc(documents.id))
    .limit(options.limit);
}

export interface NewEmbedding {
  documentId: number;
  model: string;
  embedding: number[];
  textHash: string;
}

export async function upsertEmbeddings(db: AnyDb, rows: NewEmbedding[]): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(embeddings)
    .values(rows.map((r) => ({ ...r, dimensions: r.embedding.length })))
    .onConflictDoUpdate({
      target: [embeddings.documentId, embeddings.model],
      set: {
        embedding: sql`excluded.embedding`,
        dimensions: sql`excluded.dimensions`,
        textHash: sql`excluded.text_hash`,
        embeddedAt: sql`now()`,
      },
    });
}

export async function touchEmbeddings(
  db: AnyDb,
  model: string,
  documentIds: number[],
): Promise<void> {
  if (documentIds.length === 0) return;
  await db
    .update(embeddings)
    .set({ embeddedAt: sql`now()` })
    .where(and(eq(embeddings.model, model), inArray(embeddings.documentId, documentIds)));
}

export interface SimilarDocumentRow {
  documentId: number;
  source: 'github' | 'reddit';
  title: string;
  url: string;
  summary: string | null;
  similarity: number;
  createdAt: Date;
  stars: number | null;
  subreddit: string | null;
}

export const HNSW_EF_SEARCH = 100;

export async function findSimilarDocuments(
  db: AnyDb,
  options: {
    model: string;
    dimensions: number;
    vector: readonly number[];
    limit: number;
    sources?: ('github' | 'reddit')[];
  },
): Promise<SimilarDocumentRow[]> {
  if (options.vector.length !== options.dimensions) {
    throw new RangeError(
      `query vector has ${options.vector.length} dimensions, model expects ${options.dimensions}`,
    );
  }
  const dims = dimensionsLiteral(options.dimensions);
  const distance = sql<number>`(${embeddings.embedding}::vector(${dims}) <=> ${vectorLiteral(options.vector)}::vector(${dims}))`;

  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1000) {
    throw new RangeError(`invalid limit: ${options.limit}`);
  }
  const efSearch = Math.max(HNSW_EF_SEARCH, options.limit);

  const rows = await db.transaction(async (tx) => {
    await tx.execute(sql.raw(`set local hnsw.ef_search = ${efSearch}`));
    await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);
    return tx
      .select({
        documentId: documents.id,
        source: documents.source,
        title: documents.title,
        url: documents.url,
        summary: documents.summary,
        distance: distance.mapWith(Number),
        createdAt: documents.sourceCreatedAt,
        stars: githubRepos.stars,
        subreddit: redditPosts.subreddit,
      })
      .from(embeddings)
      .innerJoin(documents, eq(documents.id, embeddings.documentId))
      .leftJoin(githubRepos, eq(githubRepos.documentId, documents.id))
      .leftJoin(redditPosts, eq(redditPosts.documentId, documents.id))
      .where(
        and(
          sql`${embeddings.model} = ${modelLiteral(options.model)}`,
          isNull(documents.duplicateOfId),
          options.sources ? inArray(documents.source, options.sources) : undefined,
        ),
      )
      .orderBy(distance)
      .limit(options.limit);
  });

  return rows
    .map(({ distance: d, ...rest }) => ({ ...rest, similarity: 1 - d }))
    .sort((a, b) => b.similarity - a.similarity);
}

export async function countEmbeddingsByModel(
  db: AnyDb,
): Promise<{ model: string; count: number }[]> {
  return db
    .select({ model: embeddings.model, count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(embeddings)
    .innerJoin(documents, eq(documents.id, embeddings.documentId))
    .where(isNull(documents.duplicateOfId))
    .groupBy(embeddings.model)
    .orderBy(embeddings.model);
}

export async function countEmbeddedByQuarter(
  db: AnyDb,
  model: string,
): Promise<Map<string, number>> {
  const quarter = sql<string>`extract(year from ${documents.sourceCreatedAt})::int || '-Q' || extract(quarter from ${documents.sourceCreatedAt})::int`;
  const rows = await db
    .select({ quarter, count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(embeddings)
    .innerJoin(documents, eq(documents.id, embeddings.documentId))
    .where(and(eq(embeddings.model, model), isNull(documents.duplicateOfId)))
    .groupBy(quarter);
  return new Map(rows.map((r) => [r.quarter, r.count]));
}

export async function getRepoEmbeddings(
  db: AnyDb,
  model: string,
  fullNames: string[],
): Promise<Map<string, number[]>> {
  if (fullNames.length === 0) return new Map();
  const rows = await db
    .select({ fullName: githubRepos.fullName, embedding: embeddings.embedding })
    .from(githubRepos)
    .innerJoin(
      embeddings,
      and(eq(embeddings.documentId, githubRepos.documentId), eq(embeddings.model, model)),
    )
    .where(
      inArray(
        sql`lower(${githubRepos.fullName})`,
        fullNames.map((n) => n.toLowerCase()),
      ),
    );
  return new Map(rows.map((r) => [r.fullName.toLowerCase(), r.embedding]));
}
