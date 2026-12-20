import type { AnalysisSummary, ProjectDetail } from '@ideascope/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app';
import { secretsMatch, type ProjectsDeps } from './projects';

const SECRET = 'x'.repeat(40);
const idea = {
  title: 'Realtime kanban',
  description: 'A kanban board with live multi-user sync.',
  features: [],
  techStack: [],
  githubUrl: 'https://github.com/Alice/Kanban',
};

const summary: AnalysisSummary = {
  id: 9,
  status: 'queued',
  createdAt: '2026-10-28T00:00:00.000Z',
  finishedAt: null,
  completion: null,
  uniqueness: null,
  commits: null,
  estimate: null,
  interviewScore: null,
  error: null,
};

function deps() {
  const calls: string[] = [];
  const project: ProjectDetail = {
    id: 1,
    title: idea.title,
    repoFullName: 'alice/kanban',
    createdAt: '2026-10-28T00:00:00.000Z',
    idea,
    latest: summary,
    history: [summary],
    latestResult: null,
  };
  const d: ProjectsDeps = {
    upsertUser: (u) => {
      calls.push(`upsert:${u.login}`);
      return Promise.resolve(7);
    },
    listProjects: (userId) => Promise.resolve(userId === 7 ? [project] : []),
    getProject: (userId, id) => Promise.resolve(userId === 7 && id === 1 ? project : null),
    createProject: (input) => {
      calls.push(`create:${input.userId}:${input.repoFullName}`);
      return Promise.resolve({ id: 1 });
    },
    connectRepo: (input) => {
      calls.push(`connect:${input.userId}:${input.projectId}:${input.repoFullName}`);
      if (input.userId !== 7 || input.projectId !== 1) return Promise.resolve('not_found');
      return Promise.resolve(input.repoFullName === 'alice/taken' ? 'repo_in_use' : 'connected');
    },
    requestAnalysis: (projectId) => {
      calls.push(`analyze:${projectId}`);
      return Promise.resolve({ id: 9 });
    },
    getAnalysis: (userId, id) => Promise.resolve(userId === 7 && id === 9 ? summary : null),
    deleteUser: (userId) => {
      calls.push(`delete:${userId}`);
      return Promise.resolve(userId === 7);
    },
  };
  return { d, calls };
}

function app(projects: ProjectsDeps | null = deps().d, internalSecret: string | null = SECRET) {
  return buildApp({
    corsOrigin: '*',
    checks: {
      database: () => Promise.resolve({ pgvectorVersion: '0.8.7' }),
      redis: () => Promise.resolve(),
    },
    corpusStats: () => Promise.reject(new Error('unused')),
    similar: () => Promise.reject(new Error('unused')),
    uniqueness: () => Promise.reject(new Error('unused')),
    trend: () => Promise.reject(new Error('unused')),
    risk: () => Promise.reject(new Error('unused')),
    interview: () => Promise.reject(new Error('unused')),
    projects,
    internalSecret,
  });
}

const as = (userId: number | null, secret: string | null = SECRET) => ({
  ...(secret ? { 'x-internal-secret': secret } : {}),
  ...(userId !== null ? { 'x-user-id': String(userId) } : {}),
});

describe('secretsMatch', () => {
  it('accepts only the exact secret', () => {
    expect(secretsMatch(SECRET, SECRET)).toBe(true);
    expect(secretsMatch(`${SECRET}y`, SECRET)).toBe(false);
    expect(secretsMatch('x'.repeat(39) + 'y', SECRET)).toBe(false);
    expect(secretsMatch(undefined, SECRET)).toBe(false);
  });
});

describe('project routes: access control', () => {
  it('rejects calls without the internal secret, even with a user id', async () => {
    const res = await app().inject({ method: 'GET', url: '/me/projects', headers: as(7, null) });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a wrong secret', async () => {
    const res = await app().inject({
      method: 'GET',
      url: '/me/projects',
      headers: as(7, 'y'.repeat(40)),
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects user routes without a user id', async () => {
    const res = await app().inject({ method: 'GET', url: '/me/projects', headers: as(null) });
    expect(res.statusCode).toBe(401);
  });

  it("returns 404 for another user's project and analysis", async () => {
    const a = app();
    expect(
      (await a.inject({ method: 'GET', url: '/me/projects/1', headers: as(8) })).statusCode,
    ).toBe(404);
    expect(
      (await a.inject({ method: 'POST', url: '/me/projects/1/analyses', headers: as(8) }))
        .statusCode,
    ).toBe(404);
    expect(
      (await a.inject({ method: 'GET', url: '/me/analyses/9', headers: as(8) })).statusCode,
    ).toBe(404);
  });

  it('answers 503 when accounts are not configured', async () => {
    const res = await app(null, null).inject({
      method: 'GET',
      url: '/me/projects',
      headers: as(7),
    });
    expect(res.statusCode).toBe(503);
  });
});

describe('project routes: behaviour', () => {
  it('upserts a user on sign-in', async () => {
    const { d, calls } = deps();
    const res = await app(d).inject({
      method: 'POST',
      url: '/internal/users',
      headers: as(null),
      payload: { githubId: '1', login: 'alice', name: null, avatarUrl: null },
    });
    expect(res.json()).toEqual({ userId: 7 });
    expect(calls).toEqual(['upsert:alice']);
  });

  it('creates a project from the normalised repo link and queues its first analysis', async () => {
    const { d, calls } = deps();
    const res = await app(d).inject({
      method: 'POST',
      url: '/me/projects',
      headers: as(7),
      payload: { idea },
    });
    expect(res.json()).toEqual({ projectId: 1, analysisId: 9 });
    expect(calls).toEqual(['create:7:alice/kanban', 'analyze:1']);
  });

  it('marks an idea without a repo link, and still rejects a bad link', async () => {
    const { githubUrl: _omit, ...noRepo } = idea;
    const { d, calls } = deps();
    const res = await app(d).inject({
      method: 'POST',
      url: '/me/projects',
      headers: as(7),
      payload: { idea: noRepo },
    });
    expect(res.statusCode).toBe(200);
    expect(calls).toContain('create:7:null');
    const bad = await app().inject({
      method: 'POST',
      url: '/me/projects',
      headers: as(7),
      payload: { idea: { ...noRepo, githubUrl: 'https://gitlab.com/a/b' } },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('deletes only the signed-in user, and needs a user', async () => {
    const { d, calls } = deps();
    const a = app(d);
    const res = await a.inject({ method: 'DELETE', url: '/me/account', headers: as(7) });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ deleted: true });
    expect(calls).toEqual(['delete:7']);
    expect(
      (await a.inject({ method: 'DELETE', url: '/me/account', headers: as(null) })).statusCode,
    ).toBe(401);
  });

  it('connects a repo later and re-analyses; conflicts are 409, strangers 404', async () => {
    const { d, calls } = deps();
    const a = app(d);
    const post = (userId: number, githubUrl: string) =>
      a.inject({
        method: 'POST',
        url: '/me/projects/1/repo',
        headers: as(userId),
        payload: { githubUrl },
      });
    const ok = await post(7, 'https://github.com/Alice/New');
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ analysisId: 9 });
    expect(calls).toEqual(expect.arrayContaining(['connect:7:1:alice/new', 'analyze:1']));
    expect((await post(7, 'https://github.com/alice/taken')).statusCode).toBe(409);
    expect((await post(8, 'https://github.com/alice/new')).statusCode).toBe(404);
    expect((await post(7, 'not a link')).statusCode).toBe(400);
  });

  it("lists, reads and re-analyses the owner's project", async () => {
    const a = app();
    expect(
      (await a.inject({ method: 'GET', url: '/me/projects', headers: as(7) })).json(),
    ).toHaveLength(1);
    expect(
      (await a.inject({ method: 'GET', url: '/me/projects/1', headers: as(7) })).json(),
    ).toMatchObject({
      id: 1,
      repoFullName: 'alice/kanban',
    });
    expect(
      (await a.inject({ method: 'POST', url: '/me/projects/1/analyses', headers: as(7) })).json(),
    ).toEqual({ analysisId: 9 });
    expect(
      (await a.inject({ method: 'GET', url: '/me/analyses/9', headers: as(7) })).json(),
    ).toMatchObject({
      status: 'queued',
    });
  });
});
