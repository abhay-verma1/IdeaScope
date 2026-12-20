import type { TrendResponse } from '@ideascope/shared';
import { TREND_LABELS, toChartRows } from '../../lib/report';
import { Card } from './states';
import { TrendChart, TrendTable } from './trend-chart';

export function TrendPanel({ data }: { data: TrendResponse }) {
  const trend = data.trend;
  if (!trend) {
    return (
      <Card title="Trend">
        <p className="text-sm text-muted">{data.unavailableReason}</p>
      </Card>
    );
  }

  const label = TREND_LABELS[trend.classification];
  const rows = toChartRows(trend);
  const growth =
    trend.growthPerYear === null
      ? null
      : `${trend.growthPerYear >= 0 ? '+' : ''}${Math.round(trend.growthPerYear * 100)}% per year`;

  return (
    <div className="grid gap-5">
      <Card>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
          <h2 className="text-lg font-semibold tracking-tight">
            Similar projects per 1,000 new projects in our corpus
          </h2>
          <span className="rounded-full bg-surface-muted px-3 py-1 text-sm font-medium">
            {label.label}
            {growth && <span className="font-normal text-muted"> · {growth}</span>}
          </span>
        </div>
        <p className="mt-1 mb-4 text-sm text-muted">
          {label.summary} {trend.totalSimilar} similar projects since {trend.series[0]?.quarter},{' '}
          {trend.recentSimilar} in the last four complete quarters
          {data.capped ? ' (lower bound: every candidate qualified)' : ''}.
        </p>
        <TrendChart rows={rows} />
        <TrendTable rows={rows} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="How to read this">
          <ul className="grid list-disc gap-1 pl-5 text-sm text-muted">
            {trend.explanation.map((e) => (
              <li key={e}>{e}</li>
            ))}
            <li>
              Shares are relative to the topics we crawl, not all of GitHub. A boom in one topic
              (like AI agents) can make other spaces look like they are shrinking.
            </li>
          </ul>
        </Card>
        <Card title="Newest similar projects">
          {data.recentExamples.length === 0 ? (
            <p className="text-sm text-muted">None found.</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {data.recentExamples.map((p) => (
                <li key={p.documentId} className="flex items-baseline justify-between gap-3">
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-primary hover:underline"
                  >
                    {p.title}
                  </a>
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {p.createdAt.slice(0, 7)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
