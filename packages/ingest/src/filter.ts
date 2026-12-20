import type { NormalizedGithubRepo } from '@ideascope/shared';
import { pickReadme, repoNodeSchema, type RepoNode } from './github/graphql';
import { contentHash } from './text/hash';
import { looksEnglish } from './text/language';
import { cleanReadme, stripBoilerplate } from '@ideascope/core';

/** A README shorter than this (after cleaning) says too little to embed meaningfully. */
export const MIN_README_CHARS = 300;

export const REJECT_REASONS = [
  'invalid_payload',
  'fork',
  'mirror',
  'template',
  'awesome_list',
  'no_readme',
  'boilerplate_readme',
  'readme_too_short',
  'not_english',
] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];

export type PrepareResult =
  | { ok: true; repo: NormalizedGithubRepo }
  | { ok: false; reason: RejectReason; fullName: string | null };

const AWESOME_NAME = /^awesome[-_.]/i;
const CURATED_LIST = /\bcurated list\b/i;

/**
 * Validates, filters and normalises one search result. Checks run cheapest-first and
 * the first failing check names the reason, so the reject counts in each job's result
 * show exactly why repos were dropped.
 */
export function prepareRepo(raw: unknown): PrepareResult {
  const parsed = repoNodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid_payload', fullName: null };
  const node = parsed.data;
  const reject = (reason: RejectReason): PrepareResult => ({
    ok: false,
    reason,
    fullName: node.nameWithOwner,
  });

  if (node.isFork) return reject('fork');
  if (node.isMirror) return reject('mirror');
  if (node.isTemplate) return reject('template');
  if (AWESOME_NAME.test(node.name) || CURATED_LIST.test(node.description ?? '')) {
    return reject('awesome_list');
  }

  const rawReadme = pickReadme(node);
  if (rawReadme === null) return reject('no_readme');

  const { text, hadBoilerplate } = stripBoilerplate(cleanReadme(rawReadme));
  if (text.length < MIN_README_CHARS) {
    return reject(hadBoilerplate ? 'boilerplate_readme' : 'readme_too_short');
  }
  if (!looksEnglish(text)) return reject('not_english');

  return { ok: true, repo: normalize(node, text) };
}

function normalize(node: RepoNode, readmeText: string): NormalizedGithubRepo {
  return {
    externalId: String(node.databaseId),
    fullName: node.nameWithOwner,
    url: node.url,
    // Same NUL issue as READMEs (see cleanReadme): Postgres rejects it in text.
    description: node.description?.replaceAll('\u0000', '') ?? null,
    readmeText,
    contentHash: contentHash(readmeText),
    topics: node.repositoryTopics.nodes.map((n) => n.topic.name),
    primaryLanguage: node.primaryLanguage?.name ?? null,
    licenseSpdx: node.licenseInfo?.spdxId ?? null,
    stars: node.stargazerCount,
    forks: node.forkCount,
    isArchived: node.isArchived,
    diskUsageKb: node.diskUsage,
    defaultBranch: node.defaultBranchRef?.name ?? null,
    commitCount: node.defaultBranchRef?.target?.history?.totalCount ?? null,
    releaseCount: node.releases.totalCount,
    firstReleaseAt: node.releases.nodes[0]?.createdAt ?? null,
    createdAt: node.createdAt,
    pushedAt: node.pushedAt,
  };
}
