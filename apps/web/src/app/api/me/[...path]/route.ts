import { currentUser } from '../../../../lib/auth';
import { apiBase, clientIp, internalHeaders } from '../../../../lib/server-api';

const ALLOWED: readonly RegExp[] = [
  /^projects$/,
  /^projects\/\d+$/,
  /^projects\/\d+\/analyses$/,
  /^projects\/\d+\/repo$/,
  /^analyses\/\d+$/,
  /^account$/,
];
const MAX_BODY_BYTES = 256 * 1024;

async function forward(
  request: Request,
  params: Promise<{ path: string[] }>,
  method: 'GET' | 'POST' | 'DELETE',
): Promise<Response> {
  const user = await currentUser();
  if (!user) {
    return Response.json({ error: 'unauthorized', message: 'Sign in first.' }, { status: 401 });
  }
  const path = (await params).path.join('/');
  if (!ALLOWED.some((re) => re.test(path))) {
    return Response.json({ error: 'not_found', message: 'Unknown endpoint.' }, { status: 404 });
  }
  if ((method === 'DELETE') !== (path === 'account')) {
    return Response.json({ error: 'not_found', message: 'Unknown endpoint.' }, { status: 404 });
  }

  const body = method === 'POST' ? await request.text() : undefined;
  if (body && body.length > MAX_BODY_BYTES) {
    return Response.json({ error: 'too_large', message: 'Request too large.' }, { status: 413 });
  }

  try {
    const upstream = await fetch(`${apiBase()}/me/${path}`, {
      method,
      headers: internalHeaders(user.id, clientIp(request.headers)),
      ...(body ? { body } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json' },
    });
  } catch {
    return Response.json(
      { error: 'api_unreachable', message: 'The service is not reachable right now.' },
      { status: 502 },
    );
  }
}

export function GET(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return forward(request, params, 'GET');
}

export function POST(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return forward(request, params, 'POST');
}

export function DELETE(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return forward(request, params, 'DELETE');
}
