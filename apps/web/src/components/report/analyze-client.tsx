'use client';

import type { CapabilityId, ServiceId } from '@ideascope/core';
import {
  interviewResponseSchema,
  riskResponseSchema,
  trendResponseSchema,
  uniquenessResponseSchema,
  type IdeaInput,
  type InterviewResponse,
  type RiskResponse,
  type TrendResponse,
  type UniquenessResponse,
} from '@ideascope/shared';
import { useEffect, useRef, useState } from 'react';
import { postReport, type ApiResult } from '../../lib/report';
import { PageBand } from '../page-band';
import { EMPTY_DRAFT, IdeaForm, type IdeaDraft } from './idea-form';
import { ReportTabs, type ReportTabId } from './report-tabs';
import { InterviewView } from './interview-panel';
import { RiskPanel } from './risk-panel';
import { SimilarityPanel } from './similarity-panel';
import { Card, ErrorCard, LoadingCards, type Loadable } from './states';
import { EXAMPLE_IDEAS } from '../../lib/site';
import { useToast } from '../ui/toast';
import { TrackButton } from './track-button';
import { TrendPanel } from './trend-panel';

const DRAFT_KEY = 'ideascope:draft';

function toLoadable<T>(result: ApiResult<T>): Loadable<T> {
  return result.ok
    ? { state: 'done', data: result.data }
    : { state: 'error', message: result.message };
}

export function AnalyzeClient() {
  const toast = useToast();
  const [draft, setDraft] = useState<IdeaDraft>(EMPTY_DRAFT);
  const [draftLoads, setDraftLoads] = useState(0);
  const [idea, setIdea] = useState<IdeaInput | null>(null);
  const [editing, setEditing] = useState(true);
  const [tab, setTab] = useState<ReportTabId>('similarity');
  const [uniqueness, setUniqueness] = useState<Loadable<UniquenessResponse>>({ state: 'idle' });
  const [trend, setTrend] = useState<Loadable<TrendResponse>>({ state: 'idle' });
  const [risk, setRisk] = useState<Loadable<RiskResponse>>({ state: 'idle' });
  const [reestimating, setReestimating] = useState(false);
  const [interview, setInterview] = useState<Loadable<InterviewResponse>>({ state: 'idle' });
  const inFlight = useRef<AbortController | null>(null);
  const reestimateInFlight = useRef<AbortController | null>(null);

  function run(next: IdeaInput) {
    inFlight.current?.abort();
    reestimateInFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setUniqueness({ state: 'loading' });
    setTrend({ state: 'loading' });
    setRisk({ state: 'loading' });
    setInterview({ state: 'loading' });
    setReestimating(false);

    void postReport('uniqueness', { idea: next }, uniquenessResponseSchema, controller.signal).then(
      (r) => !controller.signal.aborted && setUniqueness(toLoadable(r)),
    );
    void postReport('trend', { idea: next }, trendResponseSchema, controller.signal).then(
      (r) => !controller.signal.aborted && setTrend(toLoadable(r)),
    );
    void postReport('risk', { idea: next }, riskResponseSchema, controller.signal).then(
      (r) => !controller.signal.aborted && setRisk(toLoadable(r)),
    );
    void postReport('interview', { idea: next }, interviewResponseSchema, controller.signal).then(
      (r) => !controller.signal.aborted && setInterview(toLoadable(r)),
    );
  }

  function reestimate(capabilities: CapabilityId[], services: ServiceId[]) {
    if (!idea) return;
    reestimateInFlight.current?.abort();
    const controller = new AbortController();
    reestimateInFlight.current = controller;
    setReestimating(true);
    setInterview({ state: 'loading' });
    void postReport(
      'interview',
      { idea, capabilities, services },
      interviewResponseSchema,
      controller.signal,
    ).then((r) => !controller.signal.aborted && setInterview(toLoadable(r)));
    void postReport(
      'risk',
      { idea, capabilities, services },
      riskResponseSchema,
      controller.signal,
    ).then((r) => {
      if (controller.signal.aborted) return;
      setReestimating(false);
      setRisk(toLoadable(r));
      toast(
        r.ok
          ? {
              kind: 'success',
              title: 'Estimate updated',
              description: 'Interview value uses the same lists.',
            }
          : { kind: 'error', title: 'Re-estimate failed', description: r.message },
      );
    });
  }

  useEffect(() => {
    const example = exampleDraft(new URLSearchParams(window.location.search).get('example'));
    if (example) {
      setDraft(example);
      setDraftLoads((n) => n + 1);
      return;
    }
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) {
        setDraft({ ...EMPTY_DRAFT, ...(JSON.parse(saved) as Partial<IdeaDraft>) });
        setDraftLoads((n) => n + 1);
      }
    } catch {
      // Storage unavailable (private mode, blocked): start empty.
    }
  }, []);

  function onSubmit(next: IdeaInput, nextDraft: IdeaDraft) {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(nextDraft));
    } catch {
      // Not critical: the draft just won't survive a reload.
    }
    setDraft(nextDraft);
    setIdea(next);
    setEditing(false);
    setTab('similarity');
    run(next);
  }

  const showingReport = idea !== null && !editing;

  return (
    <>
      <PageBand>
        {!showingReport && (
          <div className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6">
            <h1 className="text-3xl font-bold tracking-tight text-on-band">Analyze an idea</h1>
            <p className="mt-2 max-w-2xl text-on-band-muted">
              Describe your project idea. You&apos;ll get a uniqueness score with the closest
              existing projects as evidence, how busy the space has been over time, its interview
              value, and its risks, time and cost.
            </p>
          </div>
        )}
      </PageBand>
      {showingReport && <ReportTabs active={tab} onChange={setTab} />}

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6">
        {editing || !idea ? (
          <Card>
            <IdeaForm key={draftLoads} initial={draft} onSubmit={onSubmit} />
          </Card>
        ) : (
          <>
            <div className="animate-rise flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-5 py-3">
              <p className="min-w-0 text-sm">
                <span className="text-muted">Your idea: </span>
                <span className="font-medium">{idea.title}</span>
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <TrackButton idea={idea} />
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="btn-outline px-3 py-1.5 text-sm"
                >
                  Edit idea
                </button>
              </div>
            </div>

            <div
              key={tab}
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              className="animate-rise"
            >
              {tab === 'similarity' && (
                <Section state={uniqueness} retry={() => run(idea)}>
                  {(data) => <SimilarityPanel data={data} />}
                </Section>
              )}
              {tab === 'graphs' && (
                <Section state={trend} retry={() => run(idea)}>
                  {(data) => <TrendPanel data={data} />}
                </Section>
              )}
              {tab === 'interview' && (
                <Section state={interview} retry={() => run(idea)}>
                  {(data) => <InterviewView interview={data.interview} notes={data.notes} />}
                </Section>
              )}
              {tab === 'risk' && (
                <Section state={risk} retry={() => run(idea)}>
                  {(data) => (
                    <RiskPanel data={data} busy={reestimating} onReestimate={reestimate} />
                  )}
                </Section>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function Section<T>({
  state,
  retry,
  children,
}: {
  state: Loadable<T>;
  retry: () => void;
  children: (data: T) => React.ReactNode;
}) {
  if (state.state === 'done') return <>{children(state.data)}</>;
  if (state.state === 'error') return <ErrorCard message={state.message} onRetry={retry} />;
  return <LoadingCards />;
}

function exampleDraft(id: string | null): IdeaDraft | null {
  const example = EXAMPLE_IDEAS.find((e) => e.id === id);
  if (!example) return null;
  return {
    ...EMPTY_DRAFT,
    title: example.title,
    description: example.description,
    features: example.features.join('\n'),
    techStack: example.techStack.join(', '),
  };
}
