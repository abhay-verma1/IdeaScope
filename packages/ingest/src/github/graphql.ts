import { z } from 'zod';

/** GitHub's GraphQL search returns at most 1,000 results per query, however you paginate. */
export const GITHUB_SEARCH_RESULT_CAP = 1000;

/**
 * README file names tried, in order. GraphQL can't ask "give me the README", so we ask
 * for a few common paths as aliases in one request, which avoids an extra REST call per repo.
 */
export const README_ALIASES = {
  readme1: 'README.md',
  readme2: 'readme.md',
  readme3: 'Readme.md',
  readme4: 'README.MD',
  readme5: 'README',
  readme6: 'README.rst',
} as const;

const readmeFields = Object.entries(README_ALIASES)
  .map(([alias, path]) => `${alias}: object(expression: "HEAD:${path}") { ... on Blob { text } }`)
  .join('\n        ');

const REPO_FIELDS = `
        databaseId
        nameWithOwner
        name
        url
        description
        createdAt
        pushedAt
        stargazerCount
        forkCount
        isFork
        isMirror
        isTemplate
        isArchived
        diskUsage
        primaryLanguage { name }
        licenseInfo { spdxId }
        repositoryTopics(first: 20) { nodes { topic { name } } }
        defaultBranchRef { name target { ... on Commit { history { totalCount } } } }
        releases(first: 1, orderBy: { field: CREATED_AT, direction: ASC }) {
          totalCount
          nodes { createdAt }
        }
        ${readmeFields}`;

/** Cheap query (about 1 point) used to decide whether a slice must be split. */
export const COUNT_QUERY = `
  query CountRepos($q: String!) {
    rateLimit { cost remaining resetAt }
    search(query: $q, type: REPOSITORY, first: 1) { repositoryCount }
  }`;

export const SEARCH_QUERY = `
  query SearchRepos($q: String!, $first: Int!, $after: String) {
    rateLimit { cost remaining resetAt }
    search(query: $q, type: REPOSITORY, first: $first, after: $after) {
      repositoryCount
      pageInfo { hasNextPage endCursor }
      nodes {
        ... on Repository {${REPO_FIELDS}
        }
      }
    }
  }`;

// ---- Response schemas. Everything from GitHub is parsed, never trusted. ----

const dateTime = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export const rateLimitSchema = z.object({
  cost: z.number().int(),
  remaining: z.number().int(),
  resetAt: dateTime,
});
export type RateLimit = z.infer<typeof rateLimitSchema>;

export const countResponseSchema = z.object({
  rateLimit: rateLimitSchema,
  search: z.object({ repositoryCount: z.number().int().nonnegative() }),
});

export const searchResponseSchema = z.object({
  rateLimit: rateLimitSchema,
  search: z.object({
    repositoryCount: z.number().int().nonnegative(),
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
    // Nodes are validated one by one later, so one odd repo can't fail the whole page.
    nodes: z.array(z.unknown()),
  }),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

// `object(expression:)` returns null if the path is missing, or `{}` if it's not a Blob.
const blob = z.object({ text: z.string().nullable().optional() }).nullable().optional();

export const repoNodeSchema = z.object({
  databaseId: z.number().int(),
  nameWithOwner: z.string(),
  name: z.string(),
  url: z.url(),
  description: z.string().nullable(),
  createdAt: dateTime,
  pushedAt: dateTime.nullable(),
  stargazerCount: z.number().int().nonnegative(),
  forkCount: z.number().int().nonnegative(),
  isFork: z.boolean(),
  isMirror: z.boolean(),
  isTemplate: z.boolean(),
  isArchived: z.boolean(),
  diskUsage: z.number().int().nonnegative().nullable(),
  primaryLanguage: z.object({ name: z.string() }).nullable(),
  licenseInfo: z.object({ spdxId: z.string().nullable() }).nullable(),
  repositoryTopics: z.object({
    nodes: z.array(z.object({ topic: z.object({ name: z.string() }) })),
  }),
  // target or history can be null when GitHub times out counting commits on huge repos.
  defaultBranchRef: z
    .object({
      name: z.string(),
      target: z
        .object({ history: z.object({ totalCount: z.number().int() }).optional() })
        .nullable(),
    })
    .nullable(),
  releases: z.object({
    totalCount: z.number().int().nonnegative(),
    nodes: z.array(z.object({ createdAt: dateTime })),
  }),
  readme1: blob,
  readme2: blob,
  readme3: blob,
  readme4: blob,
  readme5: blob,
  readme6: blob,
});
export type RepoNode = z.infer<typeof repoNodeSchema>;

export function pickReadme(node: RepoNode): string | null {
  for (const alias of Object.keys(README_ALIASES) as (keyof typeof README_ALIASES)[]) {
    const text = node[alias]?.text;
    if (typeof text === 'string' && text.trim() !== '') return text;
  }
  return null;
}
