import { codeKloc } from '@ideascope/core';
import { z } from 'zod';
import type { GithubOctokit } from './client';
import { isNotFound } from './snapshot';

/** Cached language counts are reused for this long (code size changes slowly). */
export const LANGUAGES_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** At most this many uncached repos are fetched per estimate, so one request stays quick. */
export const MAX_LANGUAGE_FETCHES = 15;

const languagesSchema = z.record(z.string(), z.number().nonnegative());

/** GitHub's bytes per language for a public repo (one REST call), or null if it's gone. */
export async function fetchRepoLanguages(
  octokit: GithubOctokit,
  fullName: string,
): Promise<Record<string, number> | null> {
  const [owner, repo] = fullName.split('/');
  if (!owner || !repo) throw new RangeError(`not an owner/name: ${fullName}`);
  try {
    const res = await octokit.request('GET /repos/{owner}/{repo}/languages', { owner, repo });
    return languagesSchema.parse(res.data);
  } catch (error: unknown) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export interface LanguageDeps {
  cached: (fullNames: string[], freshAfter: Date) => Promise<Map<string, Record<string, number>>>;
  fetch: (fullName: string) => Promise<Record<string, number> | null>;
  save: (fullName: string, bytes: Record<string, number>) => Promise<void>;
  now: () => number;
}

/**
 * Code size (KLOC) of each repo, cache first, then GitHub for at most MAX_LANGUAGE_FETCHES
 * repos. Repos that are gone, or whose fetch fails, are skipped: the COCOMO baseline is
 * optional, so one bad call shouldn't fail the whole estimate.
 */
export async function loadKlocSamples(
  fullNames: readonly string[],
  deps: LanguageDeps,
): Promise<{ kloc: number[]; fetched: number; failed: number }> {
  const names = fullNames.map((n) => n.toLowerCase());
  const cached = await deps.cached(names, new Date(deps.now() - LANGUAGES_MAX_AGE_MS));
  const missing = names.filter((n) => !cached.has(n)).slice(0, MAX_LANGUAGE_FETCHES);
  let failed = 0;
  const fetched = await Promise.all(
    missing.map(async (name) => {
      try {
        const bytes = await deps.fetch(name);
        if (bytes) await deps.save(name, bytes);
        return [name, bytes] as const;
      } catch {
        failed++;
        return [name, null] as const;
      }
    }),
  );
  for (const [name, bytes] of fetched) if (bytes) cached.set(name, bytes);
  const kloc = names.flatMap((n) => {
    const bytes = cached.get(n);
    return bytes ? [codeKloc(bytes)] : [];
  });
  return { kloc, fetched: missing.length, failed };
}
