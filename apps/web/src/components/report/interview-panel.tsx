import type { InterviewValueDto } from '@ideascope/shared';
import { Card } from './states';

export function InterviewView({
  interview,
  notes = [],
}: {
  interview: InterviewValueDto;
  notes?: string[];
}) {
  const strengths = interview.talkingPoints.filter((t) => t.kind === 'strength');
  const weak = interview.talkingPoints.filter((t) => t.kind === 'weak_spot');

  return (
    <div className="grid gap-5">
      {notes.length > 0 && (
        <div role="note" className="rounded-xl border border-border bg-surface-muted px-5 py-3">
          <ul className="grid gap-1 text-sm text-muted">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <Card>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,14rem)_1fr]">
          <div>
            <p className="text-sm font-medium text-muted">
              Interview value{interview.potential ? ' (potential)' : ''}
            </p>
            <p className="mt-1 text-6xl font-semibold tracking-tight">
              {interview.score}
              <span className="text-2xl font-normal text-muted"> / 100</span>
            </p>
            <p className="mt-3 text-sm text-muted">
              A rubric with stated weights, not a prediction: there is no data on interview outcomes
              to fit one.
              {interview.potential &&
                ' Completion is measured once you track a repo, so this is the idea’s potential.'}
            </p>
          </div>

          <div>
            <ul className="grid gap-4">
              {interview.subScores.map((s) => (
                <li key={s.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{s.label}</span>
                    <span>
                      <span className="font-semibold">{s.value ?? '–'}</span>
                      <span className="text-muted">
                        {s.value === null
                          ? ' · not counted'
                          : ` · weight ${Math.round(s.effectiveWeight * 100)}% · ${s.contribution.toFixed(1)} pts`}
                      </span>
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-2 rounded-full bg-chart-bar/20"
                    role="meter"
                    aria-label={s.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={s.value ?? 0}
                    aria-valuetext={s.value === null ? 'not measured' : `${s.value} of 100`}
                  >
                    {s.value !== null && s.value > 0 && (
                      <div
                        className="h-2 rounded-full bg-chart-bar"
                        style={{ width: `${s.value}%` }}
                      />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted">{s.explanation}</p>
                </li>
              ))}
            </ul>
            <p className="mt-4 font-mono text-xs text-muted">score = {interview.formula}</p>
          </div>
        </div>
      </Card>

      {(strengths.length > 0 || weak.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Strengths to lead with">
            <PointList items={strengths.map((t) => t.text)} empty="None stand out yet." />
          </Card>
          <Card title="Weak spots to prepare for">
            <PointList items={weak.map((t) => t.text)} empty="No weak spots detected." />
          </Card>
        </div>
      )}

      <Card title="Likely interviewer questions">
        <p className="-mt-2 mb-4 text-sm text-muted">
          From a fixed question bank, picked by what your project contains. Open one to see why it’s
          asked and what a good answer covers.
        </p>
        <ol className="grid gap-2">
          {interview.questions.map((q, i) => (
            <li key={q.id} className="rounded-lg border border-border">
              <details className="group">
                <summary className="flex cursor-pointer gap-3 px-4 py-3 text-sm font-medium">
                  <span className="text-muted">{i + 1}.</span>
                  <span>{q.question}</span>
                </summary>
                <dl className="grid gap-2 border-t border-border px-4 py-3 text-sm">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                      Why it’s asked
                    </dt>
                    <dd>{q.why}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                      A good answer covers
                    </dt>
                    <dd>{q.goodAnswer}</dd>
                  </div>
                </dl>
              </details>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

function PointList({ items, empty }: { items: string[]; empty: string }) {
  if (items.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="grid list-disc gap-2 pl-5 text-sm">
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}
