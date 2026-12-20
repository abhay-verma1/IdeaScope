import type { FastifyInstance, FastifyRequest } from 'fastify';
import { secretsMatch } from './projects';

export const EXPENSIVE_ROUTES: ReadonlySet<string> = new Set([
  '/similar',
  '/uniqueness',
  '/trend',
  '/risk',
  '/interview',
]);
export const OPEN_ROUTES: ReadonlySet<string> = new Set(['/health', '/health/ready']);
export const EXPENSIVE_LIMIT = { max: 40, windowMs: 60_000 } as const;
export const DEFAULT_LIMIT = { max: 240, windowMs: 60_000 } as const;
const SWEEP_MS = 5 * 60_000;

interface Window {
  start: number;
  count: number;
}

export function createRateLimiter(now: () => number = Date.now) {
  const windows = new Map<string, Window>();
  let lastSweep = now();

  return function hit(
    key: string,
    limit: { max: number; windowMs: number },
  ): { allowed: boolean; retryAfterSeconds: number } {
    const t = now();
    if (t - lastSweep > SWEEP_MS) {
      for (const [k, w] of windows) if (t - w.start > SWEEP_MS) windows.delete(k);
      lastSweep = t;
    }
    let w = windows.get(key);
    if (!w || t - w.start >= limit.windowMs) {
      w = { start: t, count: 0 };
      windows.set(key, w);
    }
    w.count++;
    return {
      allowed: w.count <= limit.max,
      retryAfterSeconds: Math.max(1, Math.ceil((w.start + limit.windowMs - t) / 1000)),
    };
  };
}

const pathOf = (request: FastifyRequest) => request.url.split('?')[0] ?? request.url;

export function registerGuard(
  app: FastifyInstance,
  options: { internalSecret: string | null; now?: () => number },
): void {
  const hit = createRateLimiter(options.now);

  app.addHook('onRequest', async (request, reply) => {
    const path = pathOf(request);
    const header = request.headers['x-internal-secret'];
    const trusted =
      options.internalSecret !== null &&
      secretsMatch(typeof header === 'string' ? header : undefined, options.internalSecret);

    if (options.internalSecret !== null && !trusted && !OPEN_ROUTES.has(path)) {
      return reply.code(401).send({ error: 'unauthorized', message: 'Not allowed.' });
    }

    // Only the authenticated web server can supply a visitor IP. Its ingress must
    // overwrite client-supplied forwarding headers before the web app reads them.
    const forwarded = request.headers['x-client-ip'];
    const client = trusted && typeof forwarded === 'string' && forwarded ? forwarded : request.ip;
    const expensive = EXPENSIVE_ROUTES.has(path);
    const result = hit(
      `${expensive ? 'x' : 'd'}|${client}`,
      expensive ? EXPENSIVE_LIMIT : DEFAULT_LIMIT,
    );
    if (!result.allowed) {
      return reply
        .code(429)
        .header('retry-after', String(result.retryAfterSeconds))
        .send({
          error: 'rate_limited',
          message: `Too many requests. Try again in ${result.retryAfterSeconds} seconds.`,
        });
    }
  });
}
