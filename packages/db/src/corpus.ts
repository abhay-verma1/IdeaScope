import type { CorpusStats, NormalizedGithubRepo, NormalizedRedditPost } from '@ideascope/shared';
import { and, asc, count, eq, inArray, isNull, lt, max, sql } from 'drizzle-orm';
import type { AnyDb } from './client';
import { countEmbeddingsByModel } from './embeddings';
import { documents, githubRepos, redditPosts } from './schema';

export interface UpsertResult {
  documentId: number;
  inserted: boolean;
}

type Tx = Parameters<Parameters<AnyDb['transaction']>[0]>[0];
type NewDocument = Omit<typeof documents.$inferInsert, 'id' | 'firstSeenAt' | 'lastSeenAt'>;

async function upsertDocument(tx: Tx, values: NewDocument): Promise<UpsertResult> {
  const [doc] = await tx
    .insert(documents)
    .values(values)
    .onConflictDoUpdate({
      target: [documents.source, documents.externalId],
      set: { ...values, lastSeenAt: sql`now()` },
    })
    .returning({ id: documents.id, inserted: sql<boolean>`(xmax = 0)` });

  if (!doc) throw new Error(`upsert of ${values.source}/${values.externalId} returned no row`);
  return { documentId: doc.id, inserted: doc.inserted };
}

export async function upsertGithubRepo(
  db: AnyDb,
  repo: NormalizedGithubRepo,
): Promise<UpsertResult> {
  return db.transaction(async (tx) => {
    const doc = await upsertDocument(tx, {
      source: 'github',
      externalId: repo.externalId,
      url: repo.url,
      title: repo.fullName,
      summary: repo.description,
      bodyText: repo.readmeText,
      contentHash: repo.contentHash,
      sourceCreatedAt: repo.createdAt,
    });

    const repoValues = {
      documentId: doc.documentId,
      fullName: repo.fullName,
      topics: repo.topics,
      primaryLanguage: repo.primaryLanguage,
      licenseSpdx: repo.licenseSpdx,
      stars: repo.stars,
      forks: repo.forks,
      isArchived: repo.isArchived,
      diskUsageKb: repo.diskUsageKb,
      defaultBranch: repo.defaultBranch,
      commitCount: repo.commitCount,
      releaseCount: repo.releaseCount,
      firstReleaseAt: repo.firstReleaseAt,
      pushedAt: repo.pushedAt,
    };

    await tx
      .insert(githubRepos)
      .values(repoValues)
      .onConflictDoUpdate({ target: githubRepos.documentId, set: repoValues });

    return doc;
  });
}

export async function upsertRedditPost(
  db: AnyDb,
  post: NormalizedRedditPost,
): Promise<UpsertResult> {
  return db.transaction(async (tx) => {
    const doc = await upsertDocument(tx, {
      source: 'reddit',
      externalId: post.externalId,
      url: post.url,
      title: post.title,
      summary: null,
      bodyText: post.bodyText,
      contentHash: post.contentHash,
      sourceCreatedAt: post.createdAt,
    });

    const postValues = {
      documentId: doc.documentId,
      subreddit: post.subreddit,
      score: post.score,
      numComments: post.numComments,
      linkUrl: post.linkUrl,
      lastCheckedAt: new Date(),
    };
    await tx
      .insert(redditPosts)
      .values(postValues)
      .onConflictDoUpdate({ target: redditPosts.documentId, set: postValues });

    return doc;
  });
}

export async function listRedditPostsToRefresh(
  db: AnyDb,
  options: { checkedBefore: Date; limit: number },
): Promise<string[]> {
  const rows = await db
    .select({ externalId: documents.externalId })
    .from(redditPosts)
    .innerJoin(documents, eq(documents.id, redditPosts.documentId))
    .where(lt(redditPosts.lastCheckedAt, options.checkedBefore))
    .orderBy(asc(redditPosts.lastCheckedAt))
    .limit(options.limit);
  return rows.map((r) => r.externalId);
}

export async function markRedditPostsChecked(db: AnyDb, externalIds: string[]): Promise<void> {
  if (externalIds.length === 0) return;
  await db
    .update(redditPosts)
    .set({ lastCheckedAt: new Date() })
    .where(
      inArray(
        redditPosts.documentId,
        db
          .select({ id: documents.id })
          .from(documents)
          .where(and(eq(documents.source, 'reddit'), inArray(documents.externalId, externalIds))),
      ),
    );
}

export async function deleteDocuments(
  db: AnyDb,
  source: 'github' | 'reddit',
  externalIds: string[],
): Promise<number> {
  if (externalIds.length === 0) return 0;
  const deleted = await db
    .delete(documents)
    .where(and(eq(documents.source, source), inArray(documents.externalId, externalIds)))
    .returning({ id: documents.id });
  if (deleted.length > 0) await recomputeDuplicates(db);
  return deleted.length;
}

export async function recomputeDuplicates(db: AnyDb): Promise<void> {
  await db.execute(sql`
    with ranked as (
      select
        id,
        first_value(id) over (
          partition by content_hash
          order by source_created_at, id
        ) as canonical_id
      from documents
    )
    update documents d
    set duplicate_of_id = nullif(r.canonical_id, d.id)
    from ranked r
    where d.id = r.id
      and d.duplicate_of_id is distinct from nullif(r.canonical_id, d.id)
  `);
}

export async function getCorpusStats(db: AnyDb): Promise<CorpusStats> {
  const [totals] = await db
    .select({
      total: count(),
      canonical: sql<number>`count(*) filter (where ${documents.duplicateOfId} is null)`.mapWith(
        Number,
      ),
      lastIngestedAt: max(documents.lastSeenAt),
    })
    .from(documents);

  const bySource = await db
    .select({ source: documents.source, count: count() })
    .from(documents)
    .groupBy(documents.source)
    .orderBy(documents.source);

  const yearExpr = sql<number>`extract(year from ${documents.sourceCreatedAt})::int`.mapWith(
    Number,
  );
  const byYear = await db
    .select({ year: yearExpr, count: count() })
    .from(documents)
    .where(isNull(documents.duplicateOfId))
    .groupBy(yearExpr)
    .orderBy(yearExpr);

  return {
    totalDocuments: totals?.total ?? 0,
    canonicalDocuments: totals?.canonical ?? 0,
    bySource,
    byYear,
    lastIngestedAt: totals?.lastIngestedAt?.toISOString() ?? null,
    embeddings: await countEmbeddingsByModel(db),
  };
}
