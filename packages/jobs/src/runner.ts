import { analyzeSources, MAX_SOURCE_BYTES, selectSourcePaths } from '@ideascope/analysis';
import { buildCalibration, type Calibration } from '@ideascope/core';
import {
  completeAnalysis,
  failAnalysis,
  findSimilarDocuments,
  getAnalysisJob,
  getCachedLanguages,
  getCorpusEarlyStopRate,
  getEstimationStats,
  getGithubRepoStats,
  getSnapshots,
  loadNeighbourStats,
  markAnalysisRunning,
  saveLanguages,
  saveSnapshot,
  type AnyDb,
} from '@ideascope/db';
import type { EmbeddingProvider } from '@ideascope/embeddings';
import {
  createOctokit,
  createRepoApi,
  fetchRepoLanguages,
  fetchRepoSnapshot,
  fetchSourceTexts,
  loadKlocSamples,
} from '@ideascope/ingest';
import { RepoUnavailableError, runProjectAnalysis } from './project-job';

/** The calibration (corpus similarity distribution) is rebuilt at most this often. */
export const CALIBRATION_CACHE_MS = 10 * 60_000;

/** A repo analysis was requested but the server has no GitHub token. Retrying won't help. */
export class MissingGithubAccessError extends Error {
  constructor() {
    super('GitHub access is not configured on the server.');
    this.name = 'MissingGithubAccessError';
  }
}

/** Errors a retry can't fix; queues should stop retrying (BullMQ: UnrecoverableError). */
export function isPermanentAnalysisError(error: unknown): boolean {
  return error instanceof RepoUnavailableError || error instanceof MissingGithubAccessError;
}

export type RunAnalysis = (
  analysisId: number,
  options: { finalAttempt: boolean },
) => Promise<'done' | 'skipped'>;

/**
 * Everything needed to run one queued project analysis end to end: load it, run it, store
 * the result or the failure. Shared by the worker (BullMQ, with retries) and the API's
 * in-process queue (no Redis), so both behave the same.
 *
 * Failure policy: a permanent error is recorded at once; a transient one only on the final
 * attempt, so a retry that succeeds leaves no error behind. The error is always rethrown,
 * so the caller can decide about retries; it is never swallowed.
 */
export function createAnalysisRunner(options: {
  db: AnyDb;
  provider: EmbeddingProvider;
  githubToken: string | null;
  log: (message: string) => void;
}): RunAnalysis {
  const { db, provider, log } = options;
  const octokit = options.githubToken ? createOctokit(options.githubToken, log) : null;
  const repoApi = octokit ? createRepoApi(octokit) : null;

  let calibrationCache: { at: number; value: Calibration | null } | null = null;
  async function calibration(): Promise<Calibration | null> {
    if (!calibrationCache || Date.now() - calibrationCache.at > CALIBRATION_CACHE_MS) {
      calibrationCache = {
        at: Date.now(),
        value: buildCalibration(await loadNeighbourStats(db, provider.model)),
      };
    }
    return calibrationCache.value;
  }

  return async function runAnalysis(analysisId, { finalAttempt }) {
    const analysis = await getAnalysisJob(db, analysisId);
    if (!analysis || analysis.status === 'done') return 'skipped';
    await markAnalysisRunning(db, analysisId);
    try {
      // Ideas without a repo need no GitHub access; repo analyses do.
      if (analysis.repoFullName !== null && !repoApi) throw new MissingGithubAccessError();
      const result = await runProjectAnalysis(analysis, {
        fetchSnapshot: (name) =>
          repoApi
            ? fetchRepoSnapshot(repoApi, name)
            : Promise.reject(new MissingGithubAccessError()),
        cachedSnapshots: (names, freshAfter) => getSnapshots(db, names, freshAfter),
        saveSnapshot: (name, snapshot) => saveSnapshot(db, name, snapshot),
        maxInputChars: provider.maxInputChars,
        model: provider.model,
        embedIdea: (text) => provider.embedIdea(text),
        nearest: (vector, limit) =>
          findSimilarDocuments(db, {
            model: provider.model,
            dimensions: provider.dimensions,
            vector,
            limit,
          }),
        repoStats: (ids) => getGithubRepoStats(db, ids),
        calibration,
        estimationStats: (ids) => getEstimationStats(db, ids),
        corpusEarlyStop: () => getCorpusEarlyStopRate(db, new Date()),
        // Without a token the COCOMO baseline is left out (no code sizes), as in the API.
        kloc: async (names) =>
          !octokit
            ? []
            : (
                await loadKlocSamples(names, {
                  cached: (n, freshAfter) => getCachedLanguages(db, n, freshAfter),
                  fetch: (name) => fetchRepoLanguages(octokit, name),
                  save: (name, bytes) => saveLanguages(db, name, bytes),
                  now: () => Date.now(),
                })
              ).kloc,
        now: () => Date.now(),
        log,
        structure: async (fullName, paths) => {
          const selected = selectSourcePaths(paths);
          if (selected.paths.length === 0) return null;
          const sources = await fetchSourceTexts(fullName, selected.paths, {
            maxBytes: MAX_SOURCE_BYTES,
          });
          return { ...analyzeSources(sources), truncated: selected.truncated };
        },
      });
      await completeAnalysis(db, analysisId, result);
      log(`analysis ${analysisId}: completion ${result.completion?.value ?? 'n/a'}`);
      return 'done';
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      const permanent = isPermanentAnalysisError(error);
      if (permanent || finalAttempt) {
        await failAnalysis(db, analysisId, permanent ? message : `Analysis failed: ${message}`);
      }
      throw error;
    }
  };
}
