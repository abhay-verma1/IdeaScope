'use client';

import {
  CAPABILITIES,
  CAPABILITY_IDS,
  DEPLOYMENT_PIECE_LABELS,
  SERVICE_IDS,
  SERVICES,
  type CapabilityId,
  type DeploymentPiece,
  type ServiceId,
} from '@ideascope/core';
import type { RiskReportDto, RiskResponse } from '@ideascope/shared';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { formatDayRange, formatDays, formatRounded, formatUsd } from '../../lib/report';
import { Card } from './states';

type Level = RiskReportDto['components'][number]['level'];
type Quality = RiskReportDto['costs'][number]['lines'][number]['quality'];

/**
 * The Risk & cost tab: what was detected (editable), then the estimate. Editing the chips
 * and pressing "Re-estimate" sends the corrected lists back; nothing is guessed in the UI.
 */
export function RiskPanel({
  data,
  busy,
  onReestimate,
}: {
  data: RiskResponse;
  busy: boolean;
  onReestimate: (capabilities: CapabilityId[], services: ServiceId[]) => void;
}) {
  return (
    <div className="grid gap-5">
      {/* Keyed by the lists in use, so the chips reset to them after each re-estimate. */}
      <FeatureEditor
        key={[...data.used.capabilities, '|', ...data.used.services].join(',')}
        data={data}
        busy={busy}
        onApply={onReestimate}
      />
      <RiskReportView
        report={data.report}
        notes={data.notes}
        similarProjects={data.similarProjects}
        checkedAt={data.catalogueCheckedAt}
      />
    </div>
  );
}

function FeatureEditor({
  data,
  busy,
  onApply,
}: {
  data: RiskResponse;
  busy: boolean;
  onApply: (capabilities: CapabilityId[], services: ServiceId[]) => void;
}) {
  const [caps, setCaps] = useState<CapabilityId[]>(data.used.capabilities);
  const [services, setServices] = useState<ServiceId[]>(data.used.services);
  const evidence = new Map<string, string[]>([
    ...data.detected.capabilities.map((c) => [c.id, c.evidence] as const),
    ...data.detected.services.map((s) => [s.id, s.evidence] as const),
  ]);
  const dirty = !sameSet(caps, data.used.capabilities) || !sameSet(services, data.used.services);

  return (
    <Card title="What the estimate is based on">
      <p className="-mt-2 mb-4 max-w-3xl text-sm text-muted">
        Detected from the words in your idea. Remove anything that&apos;s wrong and add what was
        missed, then re-estimate. Hover a chip to see what matched.
      </p>
      <ChipGroup
        legend="Capabilities"
        ids={caps}
        all={CAPABILITY_IDS}
        label={(id) => CAPABILITIES[id].label}
        evidence={evidence}
        onChange={setCaps}
      />
      <ChipGroup
        legend="External services"
        ids={services}
        all={SERVICE_IDS}
        label={(id) => SERVICES[id].label}
        evidence={evidence}
        onChange={setServices}
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={() => onApply(caps, services)}
          className="btn-gradient px-4 py-2 text-sm"
        >
          {busy ? 'Re-estimating…' : 'Re-estimate'}
        </button>
        {dirty && !busy && (
          <button
            type="button"
            onClick={() => {
              setCaps(data.used.capabilities);
              setServices(data.used.services);
            }}
            className="text-sm text-muted underline-offset-2 hover:text-foreground hover:underline"
          >
            Undo changes
          </button>
        )}
      </div>
    </Card>
  );
}

function ChipGroup<Id extends string>({
  legend,
  ids,
  all,
  label,
  evidence,
  onChange,
}: {
  legend: string;
  ids: Id[];
  all: readonly Id[];
  label: (id: Id) => string;
  evidence: Map<string, string[]>;
  onChange: (ids: Id[]) => void;
}) {
  const remaining = all.filter((id) => !ids.includes(id));
  return (
    <fieldset className="mb-3">
      <legend className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">
        {legend}
      </legend>
      <ul className="flex flex-wrap items-center gap-2">
        {ids.length === 0 && <li className="text-sm text-muted">None</li>}
        {ids.map((id) => {
          const matched = evidence.get(id);
          return (
            <li
              key={id}
              title={matched ? `Matched: ${matched.join(', ')}` : 'Added by you'}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted py-1 pr-1 pl-3 text-sm"
            >
              {label(id)}
              <button
                type="button"
                aria-label={`Remove ${label(id)}`}
                onClick={() => onChange(ids.filter((x) => x !== id))}
                className="rounded-full px-1.5 leading-none text-muted transition-colors duration-150 hover:bg-border hover:text-foreground"
              >
                ×
              </button>
            </li>
          );
        })}
        {remaining.length > 0 && (
          <li>
            <select
              aria-label={`Add to ${legend.toLowerCase()}`}
              value=""
              onChange={(e) => {
                const id = e.target.value as Id;
                if (id) onChange([...ids, id]);
              }}
              className="rounded-full border border-dashed border-border bg-surface px-3 py-1 text-sm text-muted"
            >
              <option value="">+ Add</option>
              {remaining.map((id) => (
                <option key={id} value={id}>
                  {label(id)}
                </option>
              ))}
            </select>
          </li>
        )}
      </ul>
    </fieldset>
  );
}

/** Risks, time and cost. Shared by the analyze page and tracked projects. */
export function RiskReportView({
  report,
  notes,
  similarProjects,
  checkedAt,
}: {
  report: RiskReportDto;
  notes: string[];
  similarProjects: number;
  checkedAt: string;
}) {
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
      <RiskGrid report={report} />
      <TimeCard report={report} similarProjects={similarProjects} />
      <CostCards report={report} checkedAt={checkedAt} />
    </div>
  );
}

const LEVEL_TEXT: Record<Level, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  unknown: 'Not enough data',
};
const LEVEL_DOTS: Record<Level, number> = { unknown: 0, low: 1, medium: 2, high: 3 };

/** Level in words plus a three-dot meter: never colour alone. */
export function LevelBadge({ level }: { level: Level }) {
  const filled = LEVEL_DOTS[level];
  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-surface-muted px-3 py-1 text-xs font-medium">
      <span aria-hidden className="flex gap-0.5">
        {[1, 2, 3].map((i) => (
          <span
            key={i}
            className={cn(
              'size-1.5 rounded-full',
              i <= filled ? 'bg-foreground' : 'border border-muted',
            )}
          />
        ))}
      </span>
      {LEVEL_TEXT[level]}
    </span>
  );
}

function RiskGrid({ report }: { report: RiskReportDto }) {
  const highest = new Set(report.highest);
  return (
    <section aria-labelledby="risk-heading">
      <h2 id="risk-heading" className="mb-1 text-lg font-semibold tracking-tight">
        Risks
      </h2>
      <p className="mb-3 text-sm text-muted">
        Five named risks, each with its own level. There is no combined score: the highlighted
        {report.highest.length === 1 ? ' one is' : ' ones are'} where to focus.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {report.components.map((c) => {
          const top = highest.has(c.id);
          return (
            <article
              key={c.id}
              className={cn(
                'rounded-xl border bg-surface p-5',
                top ? 'gradient-border' : 'border-border',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-semibold">{c.label}</h3>
                <LevelBadge level={c.level} />
              </div>
              {top && (
                <p className="mt-1 text-xs font-medium uppercase tracking-wide text-primary">
                  Highest risk
                </p>
              )}
              <p className="mt-2 text-sm">{c.summary}</p>
              {c.evidence.length > 0 && (
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-muted hover:text-foreground">
                    Evidence and rules
                  </summary>
                  <ul className="mt-2 grid list-disc gap-1 pl-5 text-muted">
                    {c.evidence.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </details>
              )}
            </article>
          );
        })}
      </div>
      {report.pieces.length > 0 && (
        <p className="mt-3 text-sm text-muted">
          Pieces to host:{' '}
          {report.pieces.map((p) => DEPLOYMENT_PIECE_LABELS[p as DeploymentPiece] ?? p).join(' · ')}
        </p>
      )}
    </section>
  );
}

function TimeCard({ report, similarProjects }: { report: RiskReportDto; similarProjects: number }) {
  const { time, cocomo } = report;
  const days = time.daysToFirstRelease;
  const pace = time.paceBased ?? null;
  return (
    <Card title="Time">
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            From similar projects
          </p>
          {days ? (
            <>
              <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                {formatDayRange(days)}
              </p>
              <p className="mt-1 text-sm">
                to a first release (median {formatDays(days.median)}), based on{' '}
                {time.releasedSamples} of {similarProjects} similar projects that shipped.
              </p>
            </>
          ) : pace ? (
            <>
              <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                {formatDayRange({ p25: pace.weeks.p25 * 7, p75: pace.weeks.p75 * 7 })}
              </p>
              <p className="mt-1 text-sm">
                of work (median {formatDays(pace.weeks.median * 7)}). Too few similar projects tag
                releases, so this is commits needed ÷ pace: similar projects with 30+ commits have{' '}
                {Math.round(pace.effortCommits.p25)}–{Math.round(pace.effortCommits.p75)} commits (
                {pace.effortSamples} projects), and ones built in a single burst made{' '}
                {formatRounded(pace.commitsPerWeek)} commits a week ({pace.paceSamples} projects).
              </p>
            </>
          ) : (
            <p className="mt-1 text-sm">Not enough data for a range.</p>
          )}
          {time.commits && (
            <p className="mt-3 text-sm text-muted">
              Effort: similar finished projects have {Math.round(time.commits.p25)}–
              {Math.round(time.commits.p75)} commits (median {Math.round(time.commits.median)},{' '}
              {time.finishedSamples} projects).
            </p>
          )}
          <ul className="mt-3 grid list-disc gap-1 pl-5 text-sm text-muted">
            {time.explanation.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-dashed border-border p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">
            Textbook baseline: basic COCOMO (1981)
          </p>
          {cocomo ? (
            <>
              <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                {formatRounded(cocomo.scheduleMonths)} months
              </p>
              <p className="mt-1 text-sm">
                {formatRounded(cocomo.effortPersonMonths)} person-months for{' '}
                {formatRounded(cocomo.kloc.median)}k lines of code, the median size of{' '}
                {cocomo.samples} similar finished projects (middle half:{' '}
                {formatRounded(cocomo.kloc.p25)}k–{formatRounded(cocomo.kloc.p75)}k).
              </p>
              <p className="mt-2 font-mono text-xs text-muted">{cocomo.formula}</p>
            </>
          ) : (
            <p className="mt-1 text-sm">
              Not available: too few similar finished projects with a known code size.
            </p>
          )}
          <p className="mt-3 text-sm text-muted">
            COCOMO was fitted on 1970s industrial projects and counts the whole lifecycle, so it
            usually runs well above how long a student project takes. It is shown for comparison;
            the range on the left is the estimate. Both are checked against real repos in the
            evaluation.
          </p>
        </div>
      </div>
    </Card>
  );
}

const QUALITY_TEXT: Record<Quality, string> = {
  official: 'checked on the provider’s page',
  secondary: 'from third-party summaries',
  unverified: 'not re-checked; verify before budgeting',
};

function CostCards({ report, checkedAt }: { report: RiskReportDto; checkedAt: string }) {
  return (
    <section aria-labelledby="cost-heading">
      <h2 id="cost-heading" className="mb-1 text-lg font-semibold tracking-tight">
        Monthly cost
      </h2>
      <p className="mb-3 text-sm text-muted">
        Two usage scenarios priced from a catalogue checked on {checkedAt}. Prices change; each line
        says how its price was checked.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {report.costs.map((s) => (
          <article key={s.id} className="rounded-xl border border-border bg-surface p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">{s.label}</h3>
              <p className="text-xs text-muted">
                {s.usersPerMonth.toLocaleString('en-US')} users × {s.requestsPerUser} requests ={' '}
                {s.requests.toLocaleString('en-US')} requests/month
              </p>
            </div>
            <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">
              {s.fitsFreeTiers
                ? 'Free tiers cover it'
                : `${s.hasUnpriced ? 'At least ' : ''}${formatUsd(s.knownTotalUsd)}/month`}
            </p>
            <table className="mt-3 w-full text-left text-sm">
              <caption className="sr-only">{s.label} cost by item</caption>
              <thead>
                <tr className="border-b border-border text-xs text-muted">
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Item
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium whitespace-nowrap">
                    Per month
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.item} className="border-b border-border/60 align-top last:border-0">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{l.item}</span>
                      <span className="block text-xs text-muted">
                        {l.note}{' '}
                        <a
                          href={l.source}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline-offset-2 hover:underline"
                        >
                          Price {QUALITY_TEXT[l.quality]}
                        </a>
                      </span>
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {l.usd === null ? 'Not priced' : formatUsd(l.usd)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </article>
        ))}
      </div>
    </section>
  );
}

function sameSet<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}
