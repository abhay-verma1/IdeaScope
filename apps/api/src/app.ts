import cors from '@fastify/cors';
import {
  corpusStatsSchema,
  interviewRequestSchema,
  interviewResponseSchema,
  type InterviewRequest,
  type InterviewResponse,
  livenessResponseSchema,
  readinessResponseSchema,
  riskRequestSchema,
  riskResponseSchema,
  type RiskRequest,
  type RiskResponse,
  similarRequestSchema,
  similarResponseSchema,
  type CorpusStats,
  type SimilarRequest,
  type SimilarResponse,
  trendRequestSchema,
  trendResponseSchema,
  type TrendRequest,
  type TrendResponse,
  type UniquenessRequest,
  type UniquenessResponse,
  uniquenessRequestSchema,
  uniquenessResponseSchema,
} from '@ideascope/shared';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import { registerProjectRoutes, type ProjectsDeps } from './projects';
import { registerGuard } from './guard';
import { checkReadiness, type DependencyChecks } from './readiness';
import { EmbeddingUnavailableError } from './similar';

const errorResponseSchema = z.object({ error: z.string(), message: z.string() });

export interface AppOptions {
  checks: DependencyChecks;
  corpusStats: () => Promise<CorpusStats>;
  similar: (request: SimilarRequest) => Promise<SimilarResponse>;
  uniqueness: (request: UniquenessRequest) => Promise<UniquenessResponse>;
  trend: (request: TrendRequest) => Promise<TrendResponse>;
  risk: (request: RiskRequest) => Promise<RiskResponse>;
  interview: (request: InterviewRequest) => Promise<InterviewResponse>;
  projects?: ProjectsDeps | null;
  internalSecret?: string | null;
  corsOrigin: string;
  logger?: boolean;
}

export function buildApp(options: AppOptions) {
  const app = Fastify({ logger: options.logger ?? false }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  void app.register(cors, { origin: options.corsOrigin });
  registerGuard(app, { internalSecret: options.internalSecret ?? null });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof EmbeddingUnavailableError) {
      request.log.warn({ err: error.message }, 'embedding backend unavailable');
      return reply.code(503).send({
        error: 'embedding_unavailable',
        message: 'The embedding model is not reachable right now. Try again shortly.',
      });
    }
    return reply.send(error);
  });

  app.get('/health', { schema: { response: { 200: livenessResponseSchema } } }, () => ({
    status: 'ok' as const,
    uptimeSeconds: Math.floor(process.uptime()),
  }));

  app.get(
    '/health/ready',
    { schema: { response: { 200: readinessResponseSchema, 503: readinessResponseSchema } } },
    async (_request, reply) => {
      const readiness = await checkReadiness(options.checks);
      return reply.code(readiness.status === 'ready' ? 200 : 503).send(readiness);
    },
  );

  app.get('/corpus/stats', { schema: { response: { 200: corpusStatsSchema } } }, () =>
    options.corpusStats(),
  );

  app.post(
    '/similar',
    {
      schema: {
        body: similarRequestSchema,
        response: { 200: similarResponseSchema, 503: errorResponseSchema },
      },
    },
    (request) => options.similar(request.body),
  );

  app.post(
    '/uniqueness',
    {
      schema: {
        body: uniquenessRequestSchema,
        response: { 200: uniquenessResponseSchema, 503: errorResponseSchema },
      },
    },
    (request) => options.uniqueness(request.body),
  );

  app.post(
    '/trend',
    {
      schema: {
        body: trendRequestSchema,
        response: { 200: trendResponseSchema, 503: errorResponseSchema },
      },
    },
    (request) => options.trend(request.body),
  );

  app.post(
    '/risk',
    {
      schema: {
        body: riskRequestSchema,
        response: { 200: riskResponseSchema },
      },
    },
    (request) => options.risk(request.body),
  );

  app.post(
    '/interview',
    {
      schema: {
        body: interviewRequestSchema,
        response: { 200: interviewResponseSchema },
      },
    },
    (request) => options.interview(request.body),
  );

  void app.register((instance, _opts, done) => {
    registerProjectRoutes(instance, {
      deps: options.projects ?? null,
      internalSecret: options.internalSecret ?? null,
    });
    done();
  });

  return app;
}
