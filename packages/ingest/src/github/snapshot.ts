import { findManifestPaths, parseManifest, type RepoSnapshot } from '@ideascope/core';
import { z } from 'zod';
import type { GithubOctokit } from './client';

/** Manifest files read per repo (monorepos have several). Each costs one API call. */
export const MAX_MANIFESTS = 6;
/** File paths kept per repo. Enough for any normal project; giant repos are flagged truncated. */
export const MAX_PATHS = 20_000;

export interface FetchedRepo extends RepoSnapshot {
  fullName: string;
  defaultBranch: string;
}

/** The GitHub calls the snapshot needs. Production wraps Octokit; tests pass a fake. */
export interface RepoApi {
  /** GraphQL repository metadata, or null if the repo doesn't exist or isn't public. */
  meta(owner: string, name: string): Promise<unknown>;
  tree(owner: string, name: string, ref: string): Promise<unknown>;
  /** A file's raw text, or null if it doesn't exist. */
  rawFile(owner: string, name: string, path: string, ref: string): Promise<string | null>;
  readme(owner: string, name: string): Promise<string | null>;
}

const metaSchema = z.object({
  repository: z
    .object({
      isPrivate: z.boolean(),
      homepageUrl: z.string().nullable(),
      licenseInfo: z.object({ spdxId: z.string().nullable() }).nullable(),
      releases: z.object({ totalCount: z.number().int().nonnegative() }),
      defaultBranchRef: z
        .object({
          name: z.string(),
          target: z
            .object({ history: z.object({ totalCount: z.number().int() }).optional() })
            .nullable(),
        })
        .nullable(),
    })
    .nullable(),
});

const treeSchema = z.object({
  truncated: z.boolean(),
  tree: z.array(z.object({ path: z.string(), type: z.string() })),
});

export const REPO_META_QUERY = `
  query RepoMeta($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      isPrivate
      homepageUrl
      licenseInfo { spdxId }
      releases { totalCount }
      defaultBranchRef { name target { ... on Commit { history { totalCount } } } }
    }
  }`;

/**
 * Everything M6 needs about one public repo: file paths, dependencies from its manifests,
 * README, homepage, license, commit and release counts. 3 to 9 API calls.
 * Null when the repo is missing, private, or empty (no default branch).
 */
export async function fetchRepoSnapshot(
  api: RepoApi,
  fullName: string,
): Promise<FetchedRepo | null> {
  const [owner, name] = fullName.split('/');
  if (!owner || !name) throw new RangeError(`not an owner/name: ${fullName}`);

  const meta = metaSchema.parse(await api.meta(owner, name)).repository;
  if (!meta || meta.isPrivate || !meta.defaultBranchRef) return null;
  const branch = meta.defaultBranchRef.name;

  const tree = treeSchema.parse(await api.tree(owner, name, branch));
  const paths = tree.tree
    .filter((e) => e.type === 'blob')
    .map((e) => e.path)
    .slice(0, MAX_PATHS);

  const manifests = findManifestPaths(paths, MAX_MANIFESTS);
  const [readme, ...manifestTexts] = await Promise.all([
    api.readme(owner, name),
    ...manifests.map((p) => api.rawFile(owner, name, p, branch)),
  ]);
  const dependencies = new Set<string>();
  manifests.forEach((path, i) => {
    const text = manifestTexts[i];
    if (text) for (const dep of parseManifest(path, text)) dependencies.add(dep);
  });

  return {
    fullName: `${owner}/${name}`,
    defaultBranch: branch,
    paths,
    dependencies: [...dependencies].sort(),
    readme: readme ?? null,
    homepage: meta.homepageUrl?.trim() || null,
    hasLicense: Boolean(meta.licenseInfo?.spdxId && meta.licenseInfo.spdxId !== 'NOASSERTION'),
    commitCount: meta.defaultBranchRef.target?.history?.totalCount ?? null,
    releaseCount: meta.releases.totalCount,
    treeTruncated: tree.truncated || tree.tree.length > MAX_PATHS,
  };
}

export function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
}

/** RepoApi over a throttled Octokit (rate limits handled as in M1). */
export function createRepoApi(octokit: GithubOctokit): RepoApi {
  const raw = { accept: 'application/vnd.github.raw+json' };
  return {
    async meta(owner, name) {
      try {
        return await octokit.graphql<unknown>(REPO_META_QUERY, { owner, name });
      } catch (error: unknown) {
        // GraphQL answers "Could not resolve to a Repository" with errors and data.repository = null.
        if (error instanceof Error && error.name === 'GraphqlResponseError' && 'data' in error) {
          return error.data;
        }
        throw error;
      }
    },
    async tree(owner, name, ref) {
      const res = await octokit.request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
        owner,
        repo: name,
        tree_sha: ref,
        recursive: '1',
      });
      return res.data;
    },
    async rawFile(owner, name, path, ref) {
      try {
        const res = await octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
          owner,
          repo: name,
          path,
          ref,
          headers: raw,
        });
        return typeof res.data === 'string' ? res.data : null;
      } catch (error: unknown) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async readme(owner, name) {
      try {
        const res = await octokit.request('GET /repos/{owner}/{repo}/readme', {
          owner,
          repo: name,
          headers: raw,
        });
        return typeof res.data === 'string' ? res.data : null;
      } catch (error: unknown) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
  };
}
