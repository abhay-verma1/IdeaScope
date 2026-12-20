import type { DependencyStatus, ReadinessResponse } from '@ideascope/shared';

export interface DependencyChecks {
  database: () => Promise<{ pgvectorVersion: string | null }>;
  redis: (() => Promise<void>) | null;
}

const CHECK_TIMEOUT_MS = 2_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function failure(error: unknown): DependencyStatus {
  return { ok: false, detail: error instanceof Error ? error.message : 'unknown error' };
}

export async function checkReadiness(checks: DependencyChecks): Promise<ReadinessResponse> {
  const [db, redis] = await Promise.allSettled([
    withTimeout(checks.database(), CHECK_TIMEOUT_MS),
    checks.redis ? withTimeout(checks.redis(), CHECK_TIMEOUT_MS) : Promise.resolve(),
  ]);

  const database: DependencyStatus = db.status === 'fulfilled' ? { ok: true } : failure(db.reason);

  let pgvector: DependencyStatus;
  if (db.status === 'rejected') {
    pgvector = { ok: false, detail: 'database unreachable' };
  } else if (db.value.pgvectorVersion === null) {
    pgvector = { ok: false, detail: 'extension "vector" is not installed' };
  } else {
    pgvector = { ok: true, detail: db.value.pgvectorVersion };
  }

  const redisStatus: DependencyStatus = !checks.redis
    ? { ok: true, detail: 'not used: analyses run in the API process' }
    : redis.status === 'fulfilled'
      ? { ok: true }
      : failure(redis.reason);

  const allOk = database.ok && pgvector.ok && redisStatus.ok;
  return {
    status: allOk ? 'ready' : 'not_ready',
    checks: { database, pgvector, redis: redisStatus },
  };
}
