import { describe, expect, it } from 'vitest';
import { fetchRepoSnapshot, MAX_MANIFESTS, type RepoApi } from './snapshot';

function meta(overrides: Record<string, unknown> = {}) {
  return {
    repository: {
      isPrivate: false,
      homepageUrl: 'https://kanban.example.com',
      licenseInfo: { spdxId: 'MIT' },
      releases: { totalCount: 2 },
      defaultBranchRef: { name: 'main', target: { history: { totalCount: 87 } } },
      ...overrides,
    },
  };
}

function fakeApi(opts: {
  meta?: unknown;
  paths?: string[];
  truncated?: boolean;
  files?: Record<string, string>;
  readme?: string | null;
}) {
  const calls: string[] = [];
  const api: RepoApi = {
    meta: () => Promise.resolve(opts.meta ?? meta()),
    tree: (_o, _n, ref) => {
      calls.push(`tree:${ref}`);
      return Promise.resolve({
        truncated: opts.truncated ?? false,
        tree: [
          ...(opts.paths ?? []).map((path) => ({ path, type: 'blob' })),
          { path: 'src', type: 'tree' },
        ],
      });
    },
    rawFile: (_o, _n, path) => {
      calls.push(`raw:${path}`);
      return Promise.resolve(opts.files?.[path] ?? null);
    },
    readme: () => Promise.resolve(opts.readme === undefined ? '# Kanban' : opts.readme),
  };
  return { api, calls };
}

describe('fetchRepoSnapshot', () => {
  it('assembles paths, dependencies from every manifest, and metadata', async () => {
    const { api, calls } = fakeApi({
      paths: ['package.json', 'backend/requirements.txt', 'src/index.ts'],
      files: {
        'package.json': JSON.stringify({ dependencies: { 'socket.io': '4' } }),
        'backend/requirements.txt': 'fastapi\nSQLAlchemy==2\n',
      },
    });
    const snap = await fetchRepoSnapshot(api, 'alice/kanban');

    expect(snap).toEqual({
      fullName: 'alice/kanban',
      defaultBranch: 'main',
      paths: ['package.json', 'backend/requirements.txt', 'src/index.ts'],
      dependencies: ['fastapi', 'socket.io', 'sqlalchemy'],
      readme: '# Kanban',
      homepage: 'https://kanban.example.com',
      hasLicense: true,
      commitCount: 87,
      releaseCount: 2,
      treeTruncated: false,
    });
    expect(calls).toContain('tree:main');
  });

  it('returns null for missing, private or empty repos', async () => {
    expect(await fetchRepoSnapshot(fakeApi({ meta: { repository: null } }).api, 'a/b')).toBeNull();
    expect(
      await fetchRepoSnapshot(fakeApi({ meta: meta({ isPrivate: true }) }).api, 'a/b'),
    ).toBeNull();
    expect(
      await fetchRepoSnapshot(fakeApi({ meta: meta({ defaultBranchRef: null }) }).api, 'a/b'),
    ).toBeNull();
  });

  it('caps the number of manifest files read', async () => {
    const paths = Array.from({ length: 10 }, (_, i) => `pkg${i}/package.json`);
    const { api, calls } = fakeApi({ paths });
    await fetchRepoSnapshot(api, 'a/b');
    expect(calls.filter((c) => c.startsWith('raw:'))).toHaveLength(MAX_MANIFESTS);
  });

  it('treats NOASSERTION as no license, blank homepage as none, and passes truncation on', async () => {
    const { api } = fakeApi({
      meta: meta({ licenseInfo: { spdxId: 'NOASSERTION' }, homepageUrl: '  ' }),
      truncated: true,
      readme: null,
    });
    expect(await fetchRepoSnapshot(api, 'a/b')).toMatchObject({
      hasLicense: false,
      homepage: null,
      readme: null,
      treeTruncated: true,
    });
  });

  it('rejects a name that is not owner/repo', async () => {
    await expect(fetchRepoSnapshot(fakeApi({}).api, 'nope')).rejects.toThrow(RangeError);
  });
});
