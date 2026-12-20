import { apiBase, clientIp, internalHeaders } from '../../../../lib/server-api';

const ALLOWED = new Set(['similar', 'uniqueness', 'trend', 'risk', 'interview']);
const MAX_BODY_BYTES = 256 * 1024;
const TIMEOUT_MS = 60_000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ endpoint: string }> },
): Promise<Response> {
  const { endpoint } = await params;
  if (!ALLOWED.has(endpoint)) {
    return Response.json({ error: 'not_found', message: 'Unknown endpoint.' }, { status: 404 });
  }

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return Response.json(
      { error: 'too_large', message: 'The idea is too long. Shorten the README and try again.' },
      { status: 413 },
    );
  }

  try {
    const upstream = await fetch(`${apiBase()}/${endpoint}`, {
      method: 'POST',
      headers: internalHeaders(null, clientIp(request.headers)),
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json' },
    });
  } catch {
    return Response.json(
      { error: 'api_unreachable', message: 'The analysis service is not reachable right now.' },
      { status: 502 },
    );
  }
}
