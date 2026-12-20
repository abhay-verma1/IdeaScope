import {
  analysisSummarySchema,
  connectRepoRequestSchema,
  createProjectRequestSchema,
  projectDetailSchema,
  projectSummarySchema,
  repoFullNameFromUrl,
  upsertUserRequestSchema,
  type AnalysisSummary,
  type IdeaInput,
  type ProjectDetail,
  type ProjectSummary,
  type UpsertUserRequest,
} from '@ideascope/shared';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

export interface ProjectsDeps {
  upsertUser: (input: UpsertUserRequest) => Promise<number>;
  listProjects: (userId: number) => Promise<ProjectSummary[]>;
  getProject: (userId: number, projectId: number) => Promise<ProjectDetail | null>;
  createProject: (input: {
    userId: number;
    idea: IdeaInput;
    repoFullName: string | null;
  }) => Promise<{ id: number }>;
  connectRepo: (input: {
    userId: number;
    projectId: number;
    repoFullName: string;
    githubUrl: string;
  }) => Promise<'connected' | 'not_found' | 'already_connected' | 'repo_in_use'>;
  requestAnalysis: (projectId: number) => Promise<{ id: number }>;
  getAnalysis: (userId: number, analysisId: number) => Promise<AnalysisSummary | null>;
  deleteUser: (userId: number) => Promise<boolean>;
}

const errorSchema = z.object({ error: z.string(), message: z.string() });
const idParams = z.object({ id: z.coerce.number().int().positive() });

export function secretsMatch(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerProjectRoutes(
  app: FastifyInstance,
  options: { deps: ProjectsDeps | null; internalSecret: string | null },
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  function authorize(request: FastifyRequest, reply: FastifyReply): number | null {
    if (!options.deps || !options.internalSecret) {
      void reply.code(503).send({
        error: 'accounts_disabled',
        message: 'Accounts are not configured on this server.',
      });
      return null;
    }
    const secret = request.headers['x-internal-secret'];
    if (!secretsMatch(typeof secret === 'string' ? secret : undefined, options.internalSecret)) {
      void reply.code(401).send({ error: 'unauthorized', message: 'Not allowed.' });
      return null;
    }
    const userId = Number(request.headers['x-user-id']);
    return Number.isInteger(userId) && userId > 0 ? userId : 0;
  }

  function requireUser(request: FastifyRequest, reply: FastifyReply): number | null {
    const userId = authorize(request, reply);
    if (userId === 0) {
      void reply.code(401).send({ error: 'unauthorized', message: 'Sign in first.' });
      return null;
    }
    return userId;
  }

  routes.post(
    '/internal/users',
    {
      schema: {
        body: upsertUserRequestSchema,
        response: {
          200: z.object({ userId: z.number().int() }),
          401: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      if (authorize(request, reply) === null) return reply;
      return { userId: await options.deps!.upsertUser(request.body) };
    },
  );

  routes.delete(
    '/me/account',
    {
      schema: {
        response: { 200: z.object({ deleted: z.boolean() }), 401: errorSchema, 503: errorSchema },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      return { deleted: await options.deps!.deleteUser(userId) };
    },
  );

  routes.get(
    '/me/projects',
    {
      schema: {
        response: { 200: z.array(projectSummarySchema), 401: errorSchema, 503: errorSchema },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      return options.deps!.listProjects(userId);
    },
  );

  routes.post(
    '/me/projects',
    {
      schema: {
        body: createProjectRequestSchema,
        response: {
          200: z.object({ projectId: z.number().int(), analysisId: z.number().int() }),
          401: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      const { idea } = request.body;
      const repoFullName = idea.githubUrl ? repoFullNameFromUrl(idea.githubUrl) : null;
      const project = await options.deps!.createProject({ userId, idea, repoFullName });
      const analysis = await options.deps!.requestAnalysis(project.id);
      return { projectId: project.id, analysisId: analysis.id };
    },
  );

  routes.get(
    '/me/projects/:id',
    {
      schema: {
        params: idParams,
        response: {
          200: projectDetailSchema,
          401: errorSchema,
          404: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      const project = await options.deps!.getProject(userId, request.params.id);
      if (!project)
        return reply.code(404).send({ error: 'not_found', message: 'Project not found.' });
      return project;
    },
  );

  routes.post(
    '/me/projects/:id/repo',
    {
      schema: {
        params: idParams,
        body: connectRepoRequestSchema,
        response: {
          200: z.object({ analysisId: z.number().int() }),
          401: errorSchema,
          404: errorSchema,
          409: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      const { githubUrl } = request.body;
      const outcome = await options.deps!.connectRepo({
        userId,
        projectId: request.params.id,
        repoFullName: repoFullNameFromUrl(githubUrl)!,
        githubUrl,
      });
      if (outcome === 'not_found') {
        return reply.code(404).send({ error: 'not_found', message: 'Project not found.' });
      }
      if (outcome !== 'connected') {
        return reply.code(409).send({
          error: outcome,
          message:
            outcome === 'already_connected'
              ? 'This project already has a repo.'
              : 'You already track this repo in another project.',
        });
      }
      const analysis = await options.deps!.requestAnalysis(request.params.id);
      return { analysisId: analysis.id };
    },
  );

  routes.post(
    '/me/projects/:id/analyses',
    {
      schema: {
        params: idParams,
        response: {
          200: z.object({ analysisId: z.number().int() }),
          401: errorSchema,
          404: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      const project = await options.deps!.getProject(userId, request.params.id);
      if (!project)
        return reply.code(404).send({ error: 'not_found', message: 'Project not found.' });
      const analysis = await options.deps!.requestAnalysis(project.id);
      return { analysisId: analysis.id };
    },
  );

  routes.get(
    '/me/analyses/:id',
    {
      schema: {
        params: idParams,
        response: {
          200: analysisSummarySchema,
          401: errorSchema,
          404: errorSchema,
          503: errorSchema,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUser(request, reply);
      if (userId === null) return reply;
      const analysis = await options.deps!.getAnalysis(userId, request.params.id);
      if (!analysis)
        return reply.code(404).send({ error: 'not_found', message: 'Analysis not found.' });
      return analysis;
    },
  );
}
