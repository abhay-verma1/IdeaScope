import type { RepoSnapshot } from '@ideascope/core';
import type {
  AnalysisSummary,
  IdeaInput,
  ProjectAnalysisResult,
  ProjectDetail,
  ProjectSummary,
  RiskEstimate,
  UpsertUserRequest,
} from '@ideascope/shared';
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyDb } from './client';
import { githubRepos, projectAnalyses, projects, repoSnapshots, users } from './schema';

export async function upsertUser(db: AnyDb, input: UpsertUserRequest): Promise<number> {
  const [row] = await db
    .insert(users)
    .values(input)
    .onConflictDoUpdate({
      target: users.githubId,
      set: {
        login: input.login,
        name: input.name,
        avatarUrl: input.avatarUrl,
        lastLoginAt: sql`now()`,
      },
    })
    .returning({ id: users.id });
  if (!row) throw new Error('user upsert returned no row');
  return row.id;
}

type AnalysisRow = typeof projectAnalyses.$inferSelect;

export function toAnalysisSummary(row: AnalysisRow): AnalysisSummary {
  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    completion: row.result?.completion?.value ?? null,
    uniqueness: row.result?.uniqueness.score ?? null,
    commits: row.result?.repo?.commitCount ?? null,
    estimate: estimateSummary(row.result?.estimate),
    interviewScore: row.result?.interview?.score ?? null,
    error: row.error,
  };
}

const LEVEL_ORDER = ['unknown', 'low', 'medium', 'high'] as const;

function timeSummary(time: RiskEstimate['report']['time']) {
  if (time.daysToFirstRelease) {
    return { timeDays: time.daysToFirstRelease, timeMethod: 'release' as const };
  }
  const pace = time.paceBased ?? null;
  if (pace) {
    const { p25, median, p75 } = pace.weeks;
    return {
      timeDays: { p25: p25 * 7, median: median * 7, p75: p75 * 7 },
      timeMethod: 'pace' as const,
    };
  }
  return { timeDays: null, timeMethod: null };
}

export function estimateSummary(estimate: RiskEstimate | undefined): AnalysisSummary['estimate'] {
  if (!estimate) return null;
  const { components, highest, time, costs } = estimate.report;
  const riskLevel = components.reduce<(typeof LEVEL_ORDER)[number]>(
    (top, c) => (LEVEL_ORDER.indexOf(c.level) > LEVEL_ORDER.indexOf(top) ? c.level : top),
    'unknown',
  );
  const launch = costs.find((c) => c.id === 'small_launch');
  return {
    riskLevel,
    highestRisks: components.filter((c) => highest.includes(c.id)).map((c) => c.label),
    ...timeSummary(time),
    launchCostUsd: launch?.knownTotalUsd ?? 0,
    launchCostAtLeast: launch?.hasUnpriced ?? false,
  };
}

export async function createProject(
  db: AnyDb,
  input: { userId: number; idea: IdeaInput; repoFullName: string | null },
): Promise<{ id: number; created: boolean }> {
  if (input.repoFullName === null) {
    const [row] = await db
      .insert(projects)
      .values({
        userId: input.userId,
        title: input.idea.title,
        idea: input.idea,
        repoFullName: null,
      })
      .returning({ id: projects.id });
    if (!row) throw new Error('project insert returned no row');
    return { id: row.id, created: true };
  }
  const repoFullName = input.repoFullName;
  const [inserted] = await db
    .insert(projects)
    .values({
      userId: input.userId,
      title: input.idea.title,
      idea: input.idea,
      repoFullName,
    })
    .onConflictDoNothing({ target: [projects.userId, projects.repoFullName] })
    .returning({ id: projects.id });
  if (inserted) return { id: inserted.id, created: true };

  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.userId, input.userId), eq(projects.repoFullName, repoFullName)));
  if (!existing) throw new Error('project insert conflicted but no row was found');
  return { id: existing.id, created: false };
}

export async function listProjects(db: AnyDb, userId: number): Promise<ProjectSummary[]> {
  const rows = await db
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(desc(projects.createdAt));
  if (rows.length === 0) return [];

  const analyses = await db
    .select()
    .from(projectAnalyses)
    .where(
      inArray(
        projectAnalyses.projectId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(desc(projectAnalyses.createdAt), desc(projectAnalyses.id));
  const latest = new Map<number, AnalysisRow>();
  for (const a of analyses) if (!latest.has(a.projectId)) latest.set(a.projectId, a);

  return rows.map((p) => {
    const a = latest.get(p.id);
    return {
      id: p.id,
      title: p.title,
      repoFullName: p.repoFullName,
      createdAt: p.createdAt.toISOString(),
      latest: a ? toAnalysisSummary(a) : null,
    };
  });
}

export async function getProjectForUser(
  db: AnyDb,
  userId: number,
  projectId: number,
): Promise<ProjectDetail | null> {
  const [p] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
  if (!p) return null;

  const history = await db
    .select()
    .from(projectAnalyses)
    .where(eq(projectAnalyses.projectId, p.id))
    .orderBy(asc(projectAnalyses.createdAt), asc(projectAnalyses.id));
  const lastDone = [...history].reverse().find((a) => a.status === 'done' && a.result);

  return {
    id: p.id,
    title: p.title,
    repoFullName: p.repoFullName,
    createdAt: p.createdAt.toISOString(),
    idea: p.idea,
    latest: history.length > 0 ? toAnalysisSummary(history.at(-1)!) : null,
    history: history.map(toAnalysisSummary),
    latestResult: lastDone?.result ?? null,
  };
}

export type ConnectRepoOutcome = 'connected' | 'not_found' | 'already_connected' | 'repo_in_use';

export async function connectRepo(
  db: AnyDb,
  input: { userId: number; projectId: number; repoFullName: string; githubUrl: string },
): Promise<ConnectRepoOutcome> {
  const [p] = await db
    .select({ repoFullName: projects.repoFullName, idea: projects.idea })
    .from(projects)
    .where(and(eq(projects.id, input.projectId), eq(projects.userId, input.userId)));
  if (!p) return 'not_found';
  if (p.repoFullName !== null) return 'already_connected';
  const [clash] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.userId, input.userId), eq(projects.repoFullName, input.repoFullName)));
  if (clash) return 'repo_in_use';
  await db
    .update(projects)
    .set({ repoFullName: input.repoFullName, idea: { ...p.idea, githubUrl: input.githubUrl } })
    .where(and(eq(projects.id, input.projectId), isNull(projects.repoFullName)));
  return 'connected';
}

export async function requestAnalysis(
  db: AnyDb,
  projectId: number,
): Promise<{ id: number; created: boolean }> {
  return db.transaction(async (tx) => {
    const [active] = await tx
      .select({ id: projectAnalyses.id })
      .from(projectAnalyses)
      .where(
        and(
          eq(projectAnalyses.projectId, projectId),
          inArray(projectAnalyses.status, ['queued', 'running']),
        ),
      );
    if (active) return { id: active.id, created: false };
    const [row] = await tx
      .insert(projectAnalyses)
      .values({ projectId })
      .returning({ id: projectAnalyses.id });
    if (!row) throw new Error('analysis insert returned no row');
    return { id: row.id, created: true };
  });
}

export async function getAnalysisForUser(
  db: AnyDb,
  userId: number,
  analysisId: number,
): Promise<AnalysisSummary | null> {
  const [row] = await db
    .select({ analysis: projectAnalyses })
    .from(projectAnalyses)
    .innerJoin(projects, eq(projects.id, projectAnalyses.projectId))
    .where(and(eq(projectAnalyses.id, analysisId), eq(projects.userId, userId)));
  return row ? toAnalysisSummary(row.analysis) : null;
}

export async function getAnalysisJob(
  db: AnyDb,
  analysisId: number,
): Promise<{
  analysisId: number;
  status: AnalysisRow['status'];
  idea: IdeaInput;
  repoFullName: string | null;
} | null> {
  const [row] = await db
    .select({
      analysisId: projectAnalyses.id,
      status: projectAnalyses.status,
      idea: projects.idea,
      repoFullName: projects.repoFullName,
    })
    .from(projectAnalyses)
    .innerJoin(projects, eq(projects.id, projectAnalyses.projectId))
    .where(eq(projectAnalyses.id, analysisId));
  return row ?? null;
}

export async function markAnalysisRunning(db: AnyDb, analysisId: number): Promise<void> {
  await db
    .update(projectAnalyses)
    .set({ status: 'running', error: null })
    .where(eq(projectAnalyses.id, analysisId));
}

export async function completeAnalysis(
  db: AnyDb,
  analysisId: number,
  result: ProjectAnalysisResult,
): Promise<void> {
  await db
    .update(projectAnalyses)
    .set({ status: 'done', result, error: null, finishedAt: sql`now()` })
    .where(eq(projectAnalyses.id, analysisId));
}

export async function failAnalysis(db: AnyDb, analysisId: number, error: string): Promise<void> {
  await db
    .update(projectAnalyses)
    .set({ status: 'failed', error: error.slice(0, 500), finishedAt: sql`now()` })
    .where(eq(projectAnalyses.id, analysisId));
}

export async function getSnapshots(
  db: AnyDb,
  fullNames: string[],
  freshAfter: Date,
): Promise<Map<string, RepoSnapshot>> {
  if (fullNames.length === 0) return new Map();
  const rows = await db
    .select()
    .from(repoSnapshots)
    .where(
      and(
        inArray(
          repoSnapshots.fullName,
          fullNames.map((n) => n.toLowerCase()),
        ),
        gte(repoSnapshots.fetchedAt, freshAfter),
      ),
    );
  return new Map(rows.map((r) => [r.fullName, r.data]));
}

export async function saveSnapshot(db: AnyDb, fullName: string, data: RepoSnapshot): Promise<void> {
  const key = fullName.toLowerCase();
  await db
    .insert(repoSnapshots)
    .values({ fullName: key, data })
    .onConflictDoUpdate({ target: repoSnapshots.fullName, set: { data, fetchedAt: sql`now()` } });
}

export async function getGithubRepoStats(
  db: AnyDb,
  documentIds: number[],
): Promise<Map<number, { fullName: string; commitCount: number | null; releaseCount: number }>> {
  if (documentIds.length === 0) return new Map();
  const rows = await db
    .select({
      documentId: githubRepos.documentId,
      fullName: githubRepos.fullName,
      commitCount: githubRepos.commitCount,
      releaseCount: githubRepos.releaseCount,
    })
    .from(githubRepos)
    .where(inArray(githubRepos.documentId, documentIds));
  return new Map(rows.map((r) => [r.documentId, r]));
}

export async function deleteUser(db: AnyDb, userId: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const own = await tx
      .select({ repo: projects.repoFullName })
      .from(projects)
      .where(eq(projects.userId, userId));
    const deleted = await tx.delete(users).where(eq(users.id, userId)).returning({ id: users.id });
    if (deleted.length === 0) return false;
    const repos = own.flatMap((p) => (p.repo ? [p.repo] : []));
    if (repos.length > 0) {
      const stillTracked = await tx
        .select({ repo: projects.repoFullName })
        .from(projects)
        .where(inArray(projects.repoFullName, repos));
      const keep = new Set(stillTracked.map((r) => r.repo));
      const drop = repos.filter((r) => !keep.has(r));
      if (drop.length > 0) {
        await tx.delete(repoSnapshots).where(inArray(repoSnapshots.fullName, drop));
      }
    }
    return true;
  });
}

export async function claimNextQueuedAnalysis(db: AnyDb): Promise<number | null> {
  const oldestQueued = db
    .select({ id: projectAnalyses.id })
    .from(projectAnalyses)
    .where(eq(projectAnalyses.status, 'queued'))
    .orderBy(asc(projectAnalyses.id))
    .limit(1)
    .for('update', { skipLocked: true });
  const [row] = await db
    .update(projectAnalyses)
    .set({ status: 'running', error: null })
    .where(inArray(projectAnalyses.id, oldestQueued))
    .returning({ id: projectAnalyses.id });
  return row?.id ?? null;
}

export async function requeueRunningAnalyses(db: AnyDb): Promise<number> {
  const rows = await db
    .update(projectAnalyses)
    .set({ status: 'queued' })
    .where(eq(projectAnalyses.status, 'running'))
    .returning({ id: projectAnalyses.id });
  return rows.length;
}
