'use client';

import {
  CAPABILITIES,
  SERVICES,
  uniquenessBand,
  type CapabilityId,
  type ServiceId,
} from '@ideascope/core';
import {
  analysisSummarySchema,
  repoFullNameFromUrl,
  type ProjectAnalysisResult,
  type ProjectDetail,
} from '@ideascope/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { formatPercent, formatSimilarity } from '../../lib/report';
import { Spinner } from '../loaders';
import { InterviewView } from '../report/interview-panel';
import { RiskReportView } from '../report/risk-panel';
import { Card } from '../report/states';
import { CodeStructure } from './code-structure';
import { useToast } from '../ui/toast';
import { CompletionHistory } from './completion-history';
import { StatusBadge } from './status-badge';

const POLL_MS = 3_000;

export function ProjectReport({ project }: { project: ProjectDetail }) {
  const router = useRouter();
  const toast = useToast();
  const latest = project.latest;
  const hasRepo = project.repoFullName !== null;
  const [pendingId, setPendingId] = useState<number | null>(
    latest && (latest.status === 'queued' || latest.status === 'running') ? latest.id : null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (pendingId === null) return;
    let stopped = false;
    const timer = setInterval(() => {
      void (async () => {
        const res = await fetch(`/api/me/analyses/${pendingId}`, { cache: 'no-store' }).catch(
          () => null,
        );
        if (stopped || !res?.ok) return;
        const parsed = analysisSummarySchema.safeParse(await res.json());
        if (parsed.success && (parsed.data.status === 'done' || parsed.data.status === 'failed')) {
          setPendingId(null);
          toast(
            parsed.data.status === 'done'
              ? {
                  kind: 'success',
                  title: 'Analysis finished',
                  description: 'The report below is up to date.',
                }
              : {
                  kind: 'error',
                  title: 'Analysis failed',
                  description: parsed.data.error ?? undefined,
                },
          );
          router.refresh();
        }
      })();
    }, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pendingId, router, toast]);

  async function reanalyse() {
    setError(null);
    const res = await fetch(`/api/me/projects/${project.id}/analyses`, { method: 'POST' }).catch(
      () => null,
    );
    const parsed = res?.ok
      ? z.object({ analysisId: z.number() }).safeParse(await res.json())
      : null;
    if (!parsed?.success) {
      setError('Could not start a new analysis. Try again in a moment.');
      return;
    }
    setPendingId(parsed.data.analysisId);
    toast({
      kind: 'info',
      title: 'Analysis started',
      description: 'This page updates when it finishes.',
    });
    router.refresh();
  }

  function onRepoConnected(analysisId: number) {
    setPendingId(analysisId);
    toast({
      kind: 'success',
      title: 'Repo connected',
      description: 'Comparing it with similar finished projects now.',
    });
    router.refresh();
  }

  const result = project.latestResult;

  return (
    <div className="mx-auto grid max-w-6xl gap-5 px-4 py-8 sm:px-6">
      <div className="animate-rise flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-5 py-3">
        <div className="flex items-center gap-3 text-sm">
          {latest && <StatusBadge status={pendingId ? 'running' : latest.status} />}
          {pendingId ? (
            <span className="inline-flex items-center gap-2 text-muted">
              <Spinner className="scale-50" label="Analysing" />
              {hasRepo
                ? 'Comparing your repo with similar finished projects…'
                : 'Analysing your idea…'}
            </span>
          ) : latest?.finishedAt ? (
            <span className="text-muted">
              Last analysed {latest.finishedAt.slice(0, 16).replace('T', ' ')}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void reanalyse()}
          disabled={pendingId !== null}
          className="btn-gradient px-4 py-2 text-sm"
        >
          Re-analyse
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {latest?.status === 'failed' && !pendingId && latest.error && (
        <Card>
          <p className="font-medium">The last analysis failed.</p>
          <p className="mt-1 text-sm text-muted">{latest.error}</p>
        </Card>
      )}

      {!hasRepo && (
        <ConnectRepo
          projectId={project.id}
          disabled={pendingId !== null}
          onConnected={onRepoConnected}
        />
      )}

      {result ? (
        <ResultView result={result} history={project.history} />
      ) : (
        !pendingId &&
        latest?.status !== 'failed' && (
          <Card>
            <p className="text-sm text-muted">No finished analysis yet.</p>
          </Card>
        )
      )}
    </div>
  );
}

function ResultView({
  result,
  history,
}: {
  result: ProjectAnalysisResult;
  history: ProjectDetail['history'];
}) {
  const c = result.completion;
  const effort = result.effort;
  if (!c || !effort) return <IdeaResultView result={result} />;
  const present = c.expected.filter((e) => e.has);
  const refs = result.references.length;

  return (
    <>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <p className="text-sm font-medium text-muted">Estimated completion</p>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-6xl font-semibold tracking-tight">
              {c.value === null ? '–' : Math.round(c.value * 100)}
            </span>
            {c.value !== null && <span className="text-muted">%</span>}
            {c.confidence === 'low' && (
              <span className="ml-auto rounded-full bg-surface-muted px-3 py-1 text-sm font-medium">
                ⚠ Low confidence
              </span>
            )}
          </div>
          {c.value !== null && (
            <div
              className="mt-4 h-2 rounded-full bg-surface-muted"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(c.value * 100)}
              aria-label="Estimated completion"
            >
              <div
                className="h-2 rounded-full bg-chart-bar"
                style={{ width: formatPercent(c.value) }}
              />
            </div>
          )}
          <p className="mt-3 text-sm text-muted">
            {c.value === null
              ? 'The similar finished projects we found share too few components to compare against.'
              : `Your repo has ${present.length} of the ${c.expected.length} components that most of the ${refs} similar finished projects have, weighted by how many of them have each.`}
            {c.confidence === 'low' &&
              ' Fewer than 5 finished similar projects were found, so treat this as a rough guide.'}
          </p>
        </Card>

        <Card>
          <p className="text-sm font-medium text-muted">Effort so far</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums">{effort.commits ?? '–'}</p>
          <p className="text-sm text-muted">commits on the default branch</p>
          {effort.referenceMedian !== null && (
            <p className="mt-3 text-sm text-muted">
              Similar finished projects have a median of{' '}
              <span className="font-medium text-foreground">
                {Math.round(effort.referenceMedian)}
              </span>
              . Activity, not completeness: shown separately on purpose.
            </p>
          )}
          {result.uniqueness.score !== null && (
            <p className="mt-4 border-t border-border pt-3 text-sm text-muted">
              Uniqueness now:{' '}
              <span className="font-medium text-foreground">
                {result.uniqueness.score} / 100 ({uniquenessBand(result.uniqueness.score).label})
              </span>
            </p>
          )}
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          title={`What similar finished projects have that yours doesn't (${c.missing.length})`}
        >
          {c.missing.length === 0 ? (
            <p className="text-sm text-muted">
              Nothing: you have every component most of them share.
            </p>
          ) : (
            <ul className="grid gap-3">
              {c.missing.map((m) => (
                <li key={m.id} className="rounded-lg border border-border p-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{m.label}</span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {m.count} of {refs}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted">{m.why}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={`Already in place (${present.length})`}>
          {present.length === 0 ? (
            <p className="text-sm text-muted">None of the shared components yet.</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {present.map((p) => (
                <li key={p.id} className="flex items-baseline justify-between gap-3">
                  <span>
                    <span aria-hidden>✓ </span>
                    {p.label}
                  </span>
                  <span className="text-xs text-muted tabular-nums">
                    {p.count} of {refs}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {(result.layout.length > 0 || result.hygiene.length > 0) && (
        <Card title="Structure and hygiene">
          <ul className="grid gap-3 text-sm">
            {result.layout.map((l) => (
              <li key={l.folder}>
                <span className="font-medium">Add a top-level </span>
                <code className="rounded bg-surface-muted px-1.5 py-0.5">{l.folder}/</code>
                <span className="font-medium"> folder.</span>{' '}
                <span className="text-muted">
                  {l.count} of {l.references} similar finished projects use one.
                </span>
              </li>
            ))}
            {result.hygiene.map((h) => (
              <li key={h.id}>
                <span aria-hidden>⚠ </span>
                {h.message}
                {h.paths.length > 0 && <span className="text-muted"> ({h.paths.join(', ')})</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Progress over time">
          <CompletionHistory history={history} />
        </Card>
        <Card title={`Compared against (${refs})`}>
          {refs === 0 ? (
            <p className="text-sm text-muted">No finished similar projects found.</p>
          ) : (
            <ul className="grid max-h-72 gap-2 overflow-auto text-sm">
              {result.references.map((r) => (
                <li key={r.fullName} className="flex items-baseline justify-between gap-3">
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-primary hover:underline"
                  >
                    {r.fullName}
                  </a>
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {formatSimilarity(r.similarity)} · {r.commitCount ?? '?'} commits
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.repo?.treeTruncated && (
            <p className="mt-3 text-xs text-muted">
              Your repo is very large, so GitHub returned only part of its file list; some
              components may have been missed.
            </p>
          )}
        </Card>
      </div>

      <ReportSections result={result} />
    </>
  );
}

function IdeaResultView({ result }: { result: ProjectAnalysisResult }) {
  const score = result.uniqueness.score;
  return (
    <>
      {score !== null && (
        <Card className="animate-rise">
          <p className="text-sm font-medium text-muted">Uniqueness</p>
          <p className="mt-1 text-5xl font-semibold tracking-tight">
            {score}
            <span className="text-xl font-normal text-muted"> / 100</span>
          </p>
          <p className="mt-1 text-sm text-muted">{uniquenessBand(score).label}</p>
        </Card>
      )}
      <ReportSections result={result} />
    </>
  );
}

function ReportSections({ result }: { result: ProjectAnalysisResult }) {
  return (
    <>
      {result.structure && <CodeStructure structure={result.structure} />}

      <section aria-labelledby="interview-heading" className="grid gap-4">
        <h2 id="interview-heading" className="text-xl font-semibold tracking-tight">
          Interview value
        </h2>
        {result.interview ? (
          <InterviewView interview={result.interview} />
        ) : (
          <Card>
            <p className="text-sm text-muted">
              This analysis was made before interview value existed. Re-analyse to add it.
            </p>
          </Card>
        )}
      </section>

      <section aria-labelledby="estimate-heading" className="grid gap-4">
        <div>
          <h2 id="estimate-heading" className="text-xl font-semibold tracking-tight">
            Risk, time and cost
          </h2>
          <p className="mt-1 text-sm text-muted">
            Detected from your idea and your repo&apos;s dependencies
            {result.estimate
              ? `: ${describeUsed(result.estimate.used.capabilities, result.estimate.used.services)}.`
              : '.'}
          </p>
        </div>
        {result.estimate ? (
          <RiskReportView
            report={result.estimate.report}
            notes={result.estimate.notes}
            similarProjects={result.estimate.similarProjects}
            checkedAt={result.estimate.catalogueCheckedAt}
          />
        ) : (
          <Card>
            <p className="text-sm text-muted">
              This analysis was made before risk, time and cost estimates existed. Re-analyse to add
              them.
            </p>
          </Card>
        )}
      </section>
    </>
  );
}

function ConnectRepo({
  projectId,
  disabled,
  onConnected,
}: {
  projectId: number;
  disabled: boolean;
  onConnected: (analysisId: number) => void;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = repoFullNameFromUrl(url.trim()) !== null;

  async function connect(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setError('Enter a github.com/owner/repo link.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/me/projects/${projectId}/repo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ githubUrl: url.trim() }),
    }).catch(() => null);
    setBusy(false);
    const body: unknown = await res?.json().catch(() => null);
    const ok = res?.ok ? z.object({ analysisId: z.number() }).safeParse(body) : null;
    if (ok?.success) {
      onConnected(ok.data.analysisId);
      return;
    }
    const message = z.object({ message: z.string() }).safeParse(body);
    setError(message.success ? message.data.message : 'Could not connect the repo. Try again.');
  }

  return (
    <section className="animate-rise gradient-border rounded-xl p-6">
      <h2 className="text-lg font-semibold tracking-tight">Connect your repo</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        This project was marked as an idea. Connect its public GitHub repo to estimate how complete
        it is against similar finished projects, check its code structure, and track progress over
        time.
      </p>
      <form onSubmit={(e) => void connect(e)} className="mt-4 flex flex-wrap gap-3">
        <label htmlFor="connect-repo" className="sr-only">
          GitHub repo link
        </label>
        <input
          id="connect-repo"
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/you/your-project"
          aria-invalid={error !== null}
          className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm transition-colors duration-150 focus:border-primary"
        />
        <button
          type="submit"
          disabled={busy || disabled}
          className="btn-gradient px-4 py-2 text-sm"
        >
          {busy ? 'Connecting…' : 'Connect repo'}
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </section>
  );
}

function describeUsed(capabilities: CapabilityId[], services: ServiceId[]): string {
  const names = [
    ...capabilities.map((id) => CAPABILITIES[id].label),
    ...services.map((id) => SERVICES[id].label),
  ];
  return names.length === 0 ? 'nothing beyond a basic app' : names.join(', ');
}
