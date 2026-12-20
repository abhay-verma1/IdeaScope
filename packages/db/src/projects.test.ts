import type { RepoSnapshot } from '@ideascope/core';
import type { ProjectAnalysisResult } from '@ideascope/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyDb } from './client';
import {
  completeAnalysis,
  claimNextQueuedAnalysis,
  connectRepo,
  requeueRunningAnalyses,
  deleteUser,
  createProject,
  failAnalysis,
  getAnalysisForUser,
  getAnalysisJob,
  getProjectForUser,
  getSnapshots,
  listProjects,
  markAnalysisRunning,
  requestAnalysis,
  saveSnapshot,
  upsertUser,
} from './projects';
import { useTestDb } from './test-hooks';

const idea = {
  title: 'Realtime kanban',
  description: 'A kanban board with live sync.',
  features: [],
  techStack: [],
  githubUrl: 'https://github.com/alice/kanban',
};

function result(completion: number): ProjectAnalysisResult {
  return {
    repo: { fullName: 'alice/kanban', commitCount: 42, treeTruncated: false },
    completion: { value: completion, confidence: 'normal', expected: [], missing: [] },
    effort: { commits: 42, referenceMedian: 120 },
    references: [],
    layout: [],
    hygiene: [],
    uniqueness: { score: 31 },
  };
}

const testDb = useTestDb();
let db: AnyDb;
let alice: number;
let bob: number;
beforeEach(async () => {
  db = testDb();
  alice = await upsertUser(db, { githubId: '1', login: 'alice', name: 'Alice', avatarUrl: null });
  bob = await upsertUser(db, { githubId: '2', login: 'bob', name: null, avatarUrl: null });
});

describe('users', () => {
  it('updates the profile on later sign-ins instead of creating a new user', async () => {
    const again = await upsertUser(db, {
      githubId: '1',
      login: 'alice-renamed',
      name: 'Alice',
      avatarUrl: 'https://avatars.githubusercontent.com/u/1',
    });
    expect(again).toBe(alice);
  });
});

describe('projects', () => {
  it('creates once per user and repo, returning the existing project afterwards', async () => {
    const first = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    const second = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    expect(first.created).toBe(true);
    expect(second).toEqual({ id: first.id, created: false });
    expect(
      (await createProject(db, { userId: bob, idea, repoFullName: 'alice/kanban' })).created,
    ).toBe(true);
  });

  it("lists only the user's projects, each with its latest analysis", async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    await createProject(db, { userId: bob, idea, repoFullName: 'bob/x' });
    const a1 = await requestAnalysis(db, p.id);
    await completeAnalysis(db, a1.id, result(0.4));
    const a2 = await requestAnalysis(db, p.id);

    const list = await listProjects(db, alice);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: p.id,
      title: 'Realtime kanban',
      repoFullName: 'alice/kanban',
    });
    expect(list[0]!.latest).toMatchObject({ id: a2.id, status: 'queued', completion: null });
  });

  it("hides other users' projects", async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    expect(await getProjectForUser(db, bob, p.id)).toBeNull();
    expect(await getProjectForUser(db, alice, p.id)).not.toBeNull();
  });

  it('returns history oldest first and the latest finished result', async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    const a1 = await requestAnalysis(db, p.id);
    await completeAnalysis(db, a1.id, result(0.4));
    const a2 = await requestAnalysis(db, p.id);
    await failAnalysis(db, a2.id, 'GitHub is down');

    const detail = await getProjectForUser(db, alice, p.id);
    expect(detail?.history.map((h) => [h.status, h.completion])).toEqual([
      ['done', 0.4],
      ['failed', null],
    ]);
    expect(detail?.latestResult?.completion?.value).toBe(0.4);
    expect(detail?.idea.title).toBe('Realtime kanban');
  });
});

describe('projects without a repo', () => {
  const { githubUrl: _url, ...ideaOnly } = idea;

  it('marks an idea without a repo, as often as the user likes', async () => {
    const a = await createProject(db, { userId: alice, idea: ideaOnly, repoFullName: null });
    const b = await createProject(db, { userId: alice, idea: ideaOnly, repoFullName: null });
    expect(a.created && b.created).toBe(true);
    expect(a.id).not.toBe(b.id);
    expect((await listProjects(db, alice)).map((p) => p.repoFullName)).toEqual([null, null]);
  });

  it('connects a repo later, once, and records it in the idea', async () => {
    const p = await createProject(db, { userId: alice, idea: ideaOnly, repoFullName: null });
    const input = {
      userId: alice,
      projectId: p.id,
      repoFullName: 'alice/new',
      githubUrl: 'https://github.com/alice/new',
    };
    expect(await connectRepo(db, { ...input, userId: bob })).toBe('not_found');
    expect(await connectRepo(db, input)).toBe('connected');
    expect(await connectRepo(db, input)).toBe('already_connected');
    const detail = await getProjectForUser(db, alice, p.id);
    expect(detail?.repoFullName).toBe('alice/new');
    expect(detail?.idea.githubUrl).toBe('https://github.com/alice/new');
    const job = await getAnalysisJob(db, (await requestAnalysis(db, p.id)).id);
    expect(job?.repoFullName).toBe('alice/new');
  });

  it('refuses a repo the user already tracks in another project', async () => {
    await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    const p = await createProject(db, { userId: alice, idea: ideaOnly, repoFullName: null });
    expect(
      await connectRepo(db, {
        userId: alice,
        projectId: p.id,
        repoFullName: 'alice/kanban',
        githubUrl: 'https://github.com/alice/kanban',
      }),
    ).toBe('repo_in_use');
  });
});

describe('in-process queue support', () => {
  it('claims queued analyses oldest first, one at a time, and requeues interrupted ones', async () => {
    const p1 = await createProject(db, { userId: alice, idea, repoFullName: 'alice/one' });
    const p2 = await createProject(db, { userId: alice, idea, repoFullName: 'alice/two' });
    const a1 = await requestAnalysis(db, p1.id);
    const a2 = await requestAnalysis(db, p2.id);
    expect(await claimNextQueuedAnalysis(db)).toBe(a1.id);
    expect(await claimNextQueuedAnalysis(db)).toBe(a2.id);
    expect(await claimNextQueuedAnalysis(db)).toBeNull();
    expect((await getAnalysisForUser(db, alice, a1.id))?.status).toBe('running');
    expect(await requeueRunningAnalyses(db)).toBe(2);
    expect(await claimNextQueuedAnalysis(db)).toBe(a1.id);
  });
});

describe('deleteUser', () => {
  it('removes the user, their projects and analyses, and unshared repo snapshots', async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    await requestAnalysis(db, p.id);
    await createProject(db, { userId: alice, idea, repoFullName: 'alice/shared' });
    await createProject(db, { userId: bob, idea, repoFullName: 'alice/shared' });
    const snap = {
      paths: [],
      dependencies: [],
      readme: null,
      homepage: null,
      hasLicense: false,
      commitCount: 1,
      releaseCount: 0,
      treeTruncated: false,
    };
    await saveSnapshot(db, 'alice/kanban', snap);
    await saveSnapshot(db, 'alice/shared', snap);

    expect(await deleteUser(db, alice)).toBe(true);
    expect(await listProjects(db, alice)).toEqual([]);
    expect(await getProjectForUser(db, alice, p.id)).toBeNull();
    const left = await getSnapshots(db, ['alice/kanban', 'alice/shared'], new Date(0));
    expect([...left.keys()]).toEqual(['alice/shared']); // bob still tracks it
    expect((await listProjects(db, bob)).length).toBe(1);
    expect(await deleteUser(db, alice)).toBe(false);
  });
});

describe('analyses', () => {
  it('does not stack duplicate analyses while one is queued or running', async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    const a = await requestAnalysis(db, p.id);
    expect(await requestAnalysis(db, p.id)).toEqual({ id: a.id, created: false });
    await markAnalysisRunning(db, a.id);
    expect(await requestAnalysis(db, p.id)).toEqual({ id: a.id, created: false });
    await completeAnalysis(db, a.id, result(0.9));
    expect((await requestAnalysis(db, p.id)).created).toBe(true);
  });

  it('gives the worker what it needs and lets only the owner poll status', async () => {
    const p = await createProject(db, { userId: alice, idea, repoFullName: 'alice/kanban' });
    const a = await requestAnalysis(db, p.id);
    expect(await getAnalysisJob(db, a.id)).toMatchObject({
      analysisId: a.id,
      status: 'queued',
      repoFullName: 'alice/kanban',
    });
    expect(await getAnalysisForUser(db, bob, a.id)).toBeNull();
    expect((await getAnalysisForUser(db, alice, a.id))?.status).toBe('queued');
  });
});

describe('snapshot cache', () => {
  const snap: RepoSnapshot = {
    paths: ['README.md'],
    dependencies: ['react'],
    readme: '# x',
    homepage: null,
    hasLicense: true,
    commitCount: 5,
    releaseCount: 0,
    treeTruncated: false,
  };

  it('returns only fresh snapshots, case-insensitively', async () => {
    await saveSnapshot(db, 'Alice/Kanban', snap);
    const hit = await getSnapshots(db, ['alice/kanban'], new Date(Date.now() - 60_000));
    expect(hit.get('alice/kanban')).toEqual(snap);
    const stale = await getSnapshots(db, ['alice/kanban'], new Date(Date.now() + 60_000));
    expect(stale.size).toBe(0);
  });
});
