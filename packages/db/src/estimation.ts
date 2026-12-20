import { EARLY_STOP_DAYS, EARLY_STOP_MAX_COMMITS, type EarlyStopRate } from '@ideascope/core';
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyDb } from './client';
import { documents, githubRepos, repoLanguages } from './schema';

export interface EstimationStats {
  fullName: string;
  createdAt: Date;
  firstReleaseAt: Date | null;
  releaseCount: number;
  commitCount: number | null;
  pushedAt: Date | null;
}

export async function getEstimationStats(
  db: AnyDb,
  documentIds: number[],
): Promise<Map<number, EstimationStats>> {
  if (documentIds.length === 0) return new Map();
  const rows = await db
    .select({
      documentId: githubRepos.documentId,
      fullName: githubRepos.fullName,
      createdAt: documents.sourceCreatedAt,
      firstReleaseAt: githubRepos.firstReleaseAt,
      releaseCount: githubRepos.releaseCount,
      commitCount: githubRepos.commitCount,
      pushedAt: githubRepos.pushedAt,
    })
    .from(githubRepos)
    .innerJoin(documents, eq(documents.id, githubRepos.documentId))
    .where(inArray(githubRepos.documentId, documentIds));
  return new Map(rows.map(({ documentId, ...rest }) => [documentId, rest]));
}

export async function getCorpusEarlyStopRate(db: AnyDb, now: Date): Promise<EarlyStopRate> {
  const window = sql.raw(`interval '${EARLY_STOP_DAYS} days'`);
  const [row] = await db
    .select({
      judged: sql<number>`count(*)::int`,
      quiet: sql<number>`count(*) filter (where ${githubRepos.commitCount} <= ${EARLY_STOP_MAX_COMMITS}
        and ${githubRepos.pushedAt} <= ${documents.sourceCreatedAt} + ${window})::int`,
    })
    .from(githubRepos)
    .innerJoin(documents, eq(documents.id, githubRepos.documentId))
    .where(
      and(
        isNull(documents.duplicateOfId),
        sql`${githubRepos.commitCount} is not null`,
        sql`${githubRepos.pushedAt} is not null`,
        sql`${documents.sourceCreatedAt} <= ${now.toISOString()}::timestamptz - ${window}`,
      ),
    );
  return { judged: row?.judged ?? 0, quiet: row?.quiet ?? 0 };
}

export async function getCachedLanguages(
  db: AnyDb,
  fullNames: string[],
  freshAfter: Date,
): Promise<Map<string, Record<string, number>>> {
  if (fullNames.length === 0) return new Map();
  const rows = await db
    .select()
    .from(repoLanguages)
    .where(
      and(
        inArray(
          repoLanguages.fullName,
          fullNames.map((n) => n.toLowerCase()),
        ),
        gte(repoLanguages.fetchedAt, freshAfter),
      ),
    );
  return new Map(rows.map((r) => [r.fullName, r.bytes]));
}

export async function saveLanguages(
  db: AnyDb,
  fullName: string,
  bytes: Record<string, number>,
): Promise<void> {
  const key = fullName.toLowerCase();
  await db
    .insert(repoLanguages)
    .values({ fullName: key, bytes })
    .onConflictDoUpdate({ target: repoLanguages.fullName, set: { bytes, fetchedAt: sql`now()` } });
}
