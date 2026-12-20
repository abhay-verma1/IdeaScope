import { uniquenessBand } from '@ideascope/core';
import type { SimilarDocument, UniquenessResponse } from '@ideascope/shared';
import { formatPercent, formatSimilarity } from '../../lib/report';
import { Card } from './states';

const FLAG_TEXT: Record<string, string> = {
  low_coverage: 'Little related work found: possibly new, possibly a gap in our data.',
  short_input: 'Short description: add detail for a more reliable score.',
  few_neighbours: 'Fewer than 10 projects to compare with.',
};

export function SimilarityPanel({ data }: { data: UniquenessResponse }) {
  const u = data.uniqueness;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="grid content-start gap-5">
        {u ? <ScoreCard data={data} /> : <Unavailable reason={data.unavailableReason} />}
        {data.space && (
          <Card title="The space it falls in">
            <div className="flex flex-wrap gap-2">
              {data.space.labelTerms.length > 0 ? (
                data.space.labelTerms.map((t) => (
                  <span key={t} className="rounded-full bg-surface-muted px-3 py-1 text-sm">
                    {t}
                  </span>
                ))
              ) : (
                <span className="text-sm text-muted">Mixed topics</span>
              )}
            </div>
            <p className="mt-3 text-sm text-muted">
              A cluster of {data.space.size.toLocaleString()} projects (
              {formatPercent(data.space.shareOfCorpus)} of our corpus), found by k-means over all
              project descriptions.
            </p>
          </Card>
        )}
      </div>

      <Card title={`Closest existing projects (${data.neighbours.length})`}>
        {data.neighbours.length === 0 ? (
          <p className="text-sm text-muted">No projects to compare with yet.</p>
        ) : (
          <ol className="grid gap-3">
            {data.neighbours.map((n) => (
              <Evidence key={n.documentId} doc={n} />
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

function ScoreCard({ data }: { data: UniquenessResponse }) {
  const u = data.uniqueness!;
  const band = uniquenessBand(u.score);
  return (
    <Card>
      <p className="text-sm font-medium text-muted">Uniqueness score</p>
      <div className="mt-1 flex items-baseline gap-3">
        <span className="text-6xl font-semibold tracking-tight">{u.score}</span>
        <span className="text-muted">/ 100</span>
        <span className="ml-auto rounded-full bg-surface-muted px-3 py-1 text-sm font-medium">
          {band.label}
        </span>
      </div>
      <div
        className="mt-4 h-2 rounded-full bg-surface-muted"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={u.score}
        aria-label="Uniqueness score"
      >
        <div className="h-2 rounded-full bg-chart-bar" style={{ width: `${u.score}%` }} />
      </div>
      <p className="mt-3 text-sm text-muted">{band.summary}</p>

      <dl className="mt-5 grid gap-3 border-t border-border pt-4 text-sm">
        <SubScore
          label="Closest match"
          value={`${formatSimilarity(u.closestMatch.similarity)} similarity`}
          percentile={u.closestMatch.percentile}
          note="closer than this share of projects' own closest matches"
        />
        <SubScore
          label={`Crowding (nearest ${u.crowding.neighbours})`}
          value={`${formatSimilarity(u.crowding.meanSimilarity)} average`}
          percentile={u.crowding.percentile}
          note="more crowded than this share of projects' neighbourhoods"
        />
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted">Near-duplicates</dt>
          <dd className="font-medium">
            {u.nearDuplicates.count}
            <span className="font-normal text-muted">
              {' '}
              (≥ {formatSimilarity(u.nearDuplicates.threshold)})
            </span>
          </dd>
        </div>
      </dl>

      {u.flags.length > 0 && (
        <ul className="mt-4 grid gap-1 text-sm">
          {u.flags.map((f) => (
            <li key={f} className="flex gap-2 text-muted">
              <span aria-hidden>⚠</span>
              {FLAG_TEXT[f] ?? f}
            </li>
          ))}
        </ul>
      )}

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-muted transition-colors duration-150 hover:text-foreground">
          How this score was calculated
        </summary>
        <ul className="mt-2 grid list-disc gap-1 pl-5 text-muted">
          {u.explanation.map((e) => (
            <li key={e}>{e}</li>
          ))}
          <li>
            Score = 100 × (1 − (0.4 × closest-match percentile + 0.6 × crowding percentile)),
            calibrated against {data.calibratedOn.toLocaleString()} projects using {data.model}.
          </li>
        </ul>
      </details>
    </Card>
  );
}

function SubScore({
  label,
  value,
  percentile,
  note,
}: {
  label: string;
  value: string;
  percentile: number;
  note: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted">{label}</dt>
        <dd className="font-medium">
          {formatPercent(percentile)} <span className="font-normal text-muted">· {value}</span>
        </dd>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-surface-muted" aria-hidden>
        <div
          className="h-1.5 rounded-full bg-chart-bar"
          style={{ width: formatPercent(percentile) }}
        />
      </div>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </div>
  );
}

function Unavailable({ reason }: { reason: string | null }) {
  return (
    <Card>
      <p className="text-sm font-medium text-muted">Uniqueness score</p>
      <p className="mt-2 text-foreground">Not available yet.</p>
      <p className="mt-1 text-sm text-muted">{reason}</p>
    </Card>
  );
}

function Evidence({ doc }: { doc: SimilarDocument }) {
  const year = doc.createdAt.slice(0, 4);
  return (
    <li className="rounded-lg border border-border p-4 transition-colors duration-150 hover:border-primary/40">
      <div className="flex items-start justify-between gap-3">
        <a
          href={doc.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium break-all text-primary hover:underline"
        >
          {doc.title}
        </a>
        <span className="shrink-0 rounded-md bg-surface-muted px-2 py-0.5 text-xs font-medium tabular-nums">
          {formatSimilarity(doc.similarity)}
        </span>
      </div>
      {doc.summary && <p className="mt-1 line-clamp-2 text-sm text-muted">{doc.summary}</p>}
      <p className="mt-2 text-xs text-muted">
        {doc.source === 'github' ? `★ ${doc.stars ?? 0}` : `r/${doc.subreddit ?? ''}`} · created{' '}
        {year}
      </p>
    </li>
  );
}
