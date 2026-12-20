'use client';

import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatShare, type TrendChartRow } from '../../lib/report';

export function TrendChart({ rows }: { rows: TrendChartRow[] }) {
  const byLabel = new Map(rows.map((r) => [r.label, r]));

  return (
    <figure className="m-0">
      <div
        className="h-72 w-full"
        role="img"
        aria-label="Bar chart of similar projects per 1,000 new projects in our corpus, by quarter"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={rows}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            barCategoryGap="20%"
          >
            <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
            <XAxis
              dataKey="label"
              interval="preserveStartEnd"
              minTickGap={28}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              tick={{ fill: 'var(--muted)', fontSize: 12 }}
            />
            <YAxis
              width={40}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--muted)', fontSize: 12 }}
              tickFormatter={(v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
            />
            <Tooltip
              cursor={{ fill: 'var(--surface-muted)' }}
              content={({ active, label }) => {
                const row = active && typeof label === 'string' ? byLabel.get(label) : undefined;
                return row ? <ChartTooltip row={row} /> : null;
              }}
            />
            <Bar dataKey="share" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.quarter} fill="var(--chart-bar)" fillOpacity={r.partial ? 0.35 : 1} />
              ))}
            </Bar>
            <Line
              dataKey="fit"
              stroke="var(--chart-ref)"
              strokeWidth={2}
              strokeDasharray="6 4"
              strokeLinecap="round"
              dot={false}
              activeDot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
        <span className="inline-flex items-center gap-2">
          <svg width="18" height="6" aria-hidden>
            <line
              x1="1"
              y1="3"
              x2="17"
              y2="3"
              stroke="var(--chart-ref)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
          </svg>
          Trend line (last 8 complete quarters)
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-sm bg-chart-bar opacity-35" aria-hidden />
          Current quarter, still in progress
        </span>
      </figcaption>
    </figure>
  );
}

function ChartTooltip({ row }: { row: TrendChartRow }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm shadow-sm">
      <div className="font-semibold text-foreground">
        {formatShare(row.share)} <span className="font-normal text-muted">per 1,000</span>
      </div>
      <div className="text-muted">
        {row.similar} similar of {row.corpusTotal.toLocaleString()} new projects
      </div>
      {row.fit !== null && (
        <div className="mt-1 flex items-center gap-2 text-muted">
          <svg width="14" height="4" aria-hidden>
            <line
              x1="1"
              y1="2"
              x2="13"
              y2="2"
              stroke="var(--chart-ref)"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
          </svg>
          trend {formatShare(row.fit)}
        </div>
      )}
      <div className="mt-1 text-xs text-muted">
        {row.quarter}
        {row.partial ? ' (in progress)' : ''}
      </div>
    </div>
  );
}

export function TrendTable({ rows }: { rows: TrendChartRow[] }) {
  return (
    <details className="mt-4 rounded-lg border border-border">
      <summary className="cursor-pointer px-4 py-2 text-sm text-muted transition-colors duration-150 hover:text-foreground">
        Show as table
      </summary>
      <div className="max-h-72 overflow-auto px-4 pb-3">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium">Quarter</th>
              <th className="py-1 text-right font-medium">Similar</th>
              <th className="py-1 text-right font-medium">Corpus</th>
              <th className="py-1 text-right font-medium">Per 1,000</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.quarter} className="border-t border-border">
                <td className="py-1">
                  {r.quarter}
                  {r.partial ? ' (in progress)' : ''}
                </td>
                <td className="py-1 text-right">{r.similar}</td>
                <td className="py-1 text-right">{r.corpusTotal.toLocaleString()}</td>
                <td className="py-1 text-right">{formatShare(r.share)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
