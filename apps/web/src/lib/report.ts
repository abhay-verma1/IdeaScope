import { normalizeGithubRepoUrl } from '@ideascope/shared';
import type { TrendResponse } from '@ideascope/shared';
import type { z } from 'zod';

export const MAX_LIST_ITEMS = 30;
export const MAX_README_CHARS = 50_000;

export function parseList(text: string): string[] {
  const out: string[] = [];
  const lower = new Set<string>();
  for (const part of text.split(/[\n,]/)) {
    const item = part.trim().slice(0, 200);
    if (!item || lower.has(item.toLowerCase())) continue;
    lower.add(item.toLowerCase());
    out.push(item);
    if (out.length === MAX_LIST_ITEMS) break;
  }
  return out;
}

export function quarterLabel(quarter: string): string {
  const [year, q] = quarter.split('-');
  return `${q ?? ''} '${(year ?? '').slice(2)}`;
}

export const formatPercent = (p: number) => `${Math.round(p * 100)}%`;
export const formatSimilarity = (s: number) => s.toFixed(2);
export const formatShare = (s: number) => (s >= 10 ? s.toFixed(0) : s.toFixed(1));

export interface TrendChartRow {
  quarter: string;
  label: string;
  share: number;
  similar: number;
  corpusTotal: number;
  partial: boolean;
  fit: number | null;
}

export function toChartRows(trend: NonNullable<TrendResponse['trend']>): TrendChartRow[] {
  const fit = new Map((trend.fit ?? []).map((p) => [p.quarter, p.sharePerThousand]));
  return trend.series.map((p) => ({
    quarter: p.quarter,
    label: quarterLabel(p.quarter),
    share: p.sharePerThousand,
    similar: p.similar,
    corpusTotal: p.corpusTotal,
    partial: p.partial,
    fit: fit.get(p.quarter) ?? null,
  }));
}

export const TREND_LABELS: Record<
  NonNullable<TrendResponse['trend']>['classification'],
  { label: string; summary: string }
> = {
  emerging: { label: 'Emerging', summary: 'Similar projects are a growing share of new work.' },
  saturated: {
    label: 'Saturated',
    summary: 'Busy and not growing: many projects to stand out from.',
  },
  declining: { label: 'Declining', summary: 'Similar projects are a shrinking share of new work.' },
  steady: { label: 'Steady', summary: 'Moderate activity, roughly flat.' },
  insufficient_data: {
    label: 'Not enough data',
    summary: 'Too few similar projects to call a trend.',
  },
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export async function postReport<T>(
  endpoint: 'similar' | 'uniqueness' | 'trend' | 'risk' | 'interview',
  body: unknown,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`/api/report/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch {
    return { ok: false, status: 0, message: 'Network error. Check your connection and try again.' };
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      json && typeof json === 'object' && 'message' in json && typeof json.message === 'string'
        ? json.message
        : `The request failed (HTTP ${res.status}).`;
    return { ok: false, status: res.status, message };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    return { ok: false, status: res.status, message: 'The server sent an unexpected response.' };
  }
  return { ok: true, data: parsed.data };
}

const README_NAMES = ['README.md', 'readme.md', 'Readme.md', 'README'] as const;

export async function fetchGithubReadme(repoUrl: string): Promise<string | null> {
  const canonical = normalizeGithubRepoUrl(repoUrl);
  if (!canonical) return null;
  const path = canonical.replace('https://github.com/', '');
  for (const name of README_NAMES) {
    try {
      const res = await fetch(`https://raw.githubusercontent.com/${path}/HEAD/${name}`);
      if (res.ok) return (await res.text()).slice(0, MAX_README_CHARS);
    } catch {
      return null;
    }
  }
  return null;
}

export function formatDays(days: number): string {
  if (days < 14) {
    const d = Math.max(1, Math.round(days));
    return `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  return `${Math.round(days / 7)} weeks`;
}

export function formatDayRange(range: { p25: number; p75: number }): string {
  if (range.p75 < 14) return `${Math.round(range.p25)}–${Math.round(range.p75)} days`;
  return `${Math.round(range.p25 / 7)}–${Math.round(range.p75 / 7)} weeks`;
}

export function formatUsd(usd: number): string {
  if (usd === 0) return '$0';
  if (usd < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd).toLocaleString('en-US')}`;
}

export const formatRounded = (x: number) => (x >= 20 ? Math.round(x).toString() : x.toFixed(1));
