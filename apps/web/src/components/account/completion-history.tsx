'use client';

import type { AnalysisSummary } from '@ideascope/shared';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export function CompletionHistory({ history }: { history: AnalysisSummary[] }) {
  const points = history
    .filter((h) => h.status === 'done' && h.completion !== null && h.finishedAt)
    .map((h) => ({
      date: h.finishedAt!.slice(5, 16).replace('T', ' '),
      completion: Math.round(h.completion! * 100),
      commits: h.commits,
    }));

  if (points.length < 2) {
    return (
      <p className="text-sm text-muted">
        {points.length === 0
          ? 'No finished analyses yet.'
          : 'Re-analyse after you push more work to see progress over time.'}
      </p>
    );
  }

  const byDate = new Map(points.map((p) => [p.date, p]));
  return (
    <div className="h-56" role="img" aria-label="Line chart of estimated completion over time">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            tick={{ fill: 'var(--muted)', fontSize: 12 }}
            minTickGap={24}
          />
          <YAxis
            domain={[0, 100]}
            width={36}
            tickLine={false}
            axisLine={false}
            tick={{ fill: 'var(--muted)', fontSize: 12 }}
            tickFormatter={(v: number) => `${v}%`}
          />
          <Tooltip
            cursor={{ stroke: 'var(--border)' }}
            content={({ active, label }) => {
              const p = active && typeof label === 'string' ? byDate.get(label) : undefined;
              return p ? (
                <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-sm">
                  <div className="font-semibold">{p.completion}% complete</div>
                  <div className="text-muted">
                    {p.date}
                    {p.commits !== null ? ` · ${p.commits} commits` : ''}
                  </div>
                </div>
              ) : null;
            }}
          />
          <Line
            dataKey="completion"
            stroke="var(--chart-bar)"
            strokeWidth={2}
            dot={{ r: 4, fill: 'var(--chart-bar)', stroke: 'var(--surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
