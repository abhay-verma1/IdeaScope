/**
 * A tiny job queue that runs project analyses inside the API process, for hosting without
 * Redis or a separate worker. The database is the queue: analyses are claimed from
 * project_analyses (status 'queued'), one at a time.
 *
 * Trade-offs against BullMQ, accepted for a single small server:
 *  - one analysis at a time, in the API process (it shares CPU with requests);
 *  - no automatic retries: a failed analysis is recorded and the user can press Re-analyse;
 *  - single runner only: interrupted analyses are requeued at startup, which would be wrong
 *    if two processes ran this queue.
 */

/** How often the queue checks for work it wasn't told about (e.g. after a restart). */
export const IN_PROCESS_POLL_MS = 30_000;

export interface InProcessQueueDeps {
  /** Atomically takes the oldest queued analysis and marks it running; null if none. */
  claimNext: () => Promise<number | null>;
  /** Runs one analysis; records its own result or failure, and rethrows errors. */
  run: (analysisId: number, options: { finalAttempt: boolean }) => Promise<unknown>;
  /** Puts analyses left running by a stopped process back in the queue. */
  requeueInterrupted: () => Promise<number>;
  log: (message: string) => void;
  pollMs?: number;
}

export interface InProcessQueue {
  /** Start working now (call after queueing an analysis). Safe to call any time. */
  kick: () => void;
  /** Stop polling and wait for the current analysis to finish. */
  stop: () => Promise<void>;
}

export function startInProcessQueue(deps: InProcessQueueDeps): InProcessQueue {
  let draining: Promise<void> | null = null;
  let stopped = false;

  async function drain(): Promise<void> {
    for (;;) {
      if (stopped) return;
      const id = await deps.claimNext();
      if (id === null) return;
      try {
        await deps.run(id, { finalAttempt: true });
      } catch (error: unknown) {
        // Already recorded on the analysis by run(); logged here, then the next one runs.
        deps.log(
          `analysis ${id} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  function kick(): void {
    if (stopped || draining) return;
    draining = drain()
      .catch((error: unknown) => {
        // claimNext itself failed (e.g. the database was unreachable); the next poll retries.
        deps.log(`analysis queue error: ${error instanceof Error ? error.message : String(error)}`);
      })
      .finally(() => {
        draining = null;
      });
  }

  const ready = deps
    .requeueInterrupted()
    .then((n) => {
      if (n > 0) deps.log(`requeued ${n} interrupted analyses`);
    })
    .catch((error: unknown) =>
      deps.log(
        `could not requeue analyses: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
    .then(() => kick());
  const timer = setInterval(kick, deps.pollMs ?? IN_PROCESS_POLL_MS);

  return {
    kick: () => void ready.then(kick),
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      await ready;
      await draining;
    },
  };
}
