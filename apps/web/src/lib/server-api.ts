import 'server-only';
import { headers } from 'next/headers';
import type { z } from 'zod';

export function apiBase(): string {
  return process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
}

export function internalSecret(): string | null {
  const secret = process.env.INTERNAL_API_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip') || null;
}

export function internalHeaders(
  userId: number | null,
  client: string | null = null,
): Record<string, string> {
  const secret = internalSecret();
  return {
    'Content-Type': 'application/json',
    ...(secret ? { 'x-internal-secret': secret } : {}),
    ...(userId !== null ? { 'x-user-id': String(userId) } : {}),
    ...(client ? { 'x-client-ip': client } : {}),
  };
}

export async function apiAsUser<T>(
  userId: number,
  path: string,
  schema: z.ZodType<T>,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<T | null> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: init.method ?? 'GET',
    headers: internalHeaders(userId, clientIp(await headers())),
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${path} answered HTTP ${res.status}`);
  return schema.parse(await res.json());
}
