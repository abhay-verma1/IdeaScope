import { projectSummarySchema, type AnalysisSummary, type ProjectSummary } from '@ideascope/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { SignOutButton } from '../../components/account/auth-actions';
import { DeleteAccountButton } from '../../components/account/delete-account';
import { StatusBadge } from '../../components/account/status-badge';
import { PageBand } from '../../components/page-band';
import { Card, ErrorCard } from '../../components/report/states';
import { currentUser } from '../../lib/auth';
import { formatDayRange, formatUsd } from '../../lib/report';
import { apiAsUser } from '../../lib/server-api';

export const metadata: Metadata = { title: 'Profile' };
export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect('/login?callbackUrl=/profile');

  let projects: ProjectSummary[] | null;
  try {
    projects = await apiAsUser(user.id, '/me/projects', z.array(projectSummarySchema));
  } catch {
    projects = null;
  }

  return (
    <>
      <PageBand>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-5 px-4 pt-6 pb-10 sm:px-6">
          {user.image && (
            <img
              src={user.image}
              alt=""
              width={64}
              height={64}
              className="h-16 w-16 rounded-full border-2 border-surface shadow-sm"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-on-band">
              {user.name ?? user.login}
            </h1>
            <p className="mt-1 text-on-band-muted">
              GitHub connected as{' '}
              <a
                href={`https://github.com/${user.login}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-on-band underline-offset-2 hover:underline"
              >
                @{user.login}
              </a>
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <DeleteAccountButton />
            <SignOutButton />
          </div>
        </div>
      </PageBand>

      <div className="mx-auto grid max-w-6xl gap-5 px-4 py-8 sm:px-6">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight">Your projects</h2>
          <Link href="/analyze" className="btn-gradient px-4 py-2 text-sm">
            + Analyze a new idea
          </Link>
        </div>

        {projects === null ? (
          <ErrorCard message="Your projects couldn't be loaded right now." />
        ) : projects.length === 0 ? (
          <Card>
            <p className="font-medium">No projects yet.</p>
            <p className="mt-1 text-sm text-muted">
              Analyze an idea and choose &ldquo;Mark as my project&rdquo;. It appears here with its
              uniqueness, interview value, risk, time and cost. Connect a GitHub repo to also track
              how complete it is.
            </p>
          </Card>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {projects.map((p, i) => (
              <ProjectCard key={p.id} project={p} index={i} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function ProjectCard({ project, index }: { project: ProjectSummary; index: number }) {
  const latest = project.latest;
  return (
    <Link
      href={`/projects/${project.id}`}
      className="animate-rise card-lift hover-gradient-border block rounded-xl border border-border bg-surface p-6"
      style={{ animationDelay: `${Math.min(index, 6) * 30}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{project.title}</h3>
          <p className="truncate text-sm text-muted">
            {project.repoFullName ? (
              `github.com/${project.repoFullName}`
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium">
                  Idea
                </span>
                No repo yet
              </span>
            )}
          </p>
        </div>
        {latest && <StatusBadge status={latest.status} />}
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-3 text-sm">
        <Stat
          label="Complete"
          value={latest?.completion != null ? `${Math.round(latest.completion * 100)}%` : '–'}
        />
        <Stat
          label="Uniqueness"
          value={latest?.uniqueness != null ? String(latest.uniqueness) : '–'}
        />
        <Stat
          label="Interview value"
          value={latest?.interviewScore != null ? String(latest.interviewScore) : '–'}
        />
      </dl>
      {latest?.completion != null && (
        <div className="mt-3 h-1.5 rounded-full bg-surface-muted" aria-hidden>
          <div
            className="h-1.5 rounded-full bg-chart-bar"
            style={{ width: `${Math.round(latest.completion * 100)}%` }}
          />
        </div>
      )}
      <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-border pt-4 text-sm">
        <Stat label="Top risk" value={riskText(latest?.estimate ?? null)} small />
        <Stat
          label="Build time"
          value={latest?.estimate?.timeDays ? formatDayRange(latest.estimate.timeDays) : '–'}
          small
        />
        <Stat
          label="Launch cost"
          value={
            latest?.estimate
              ? `${latest.estimate.launchCostAtLeast ? '≥ ' : ''}${formatUsd(latest.estimate.launchCostUsd)}/mo`
              : '–'
          }
          small
        />
      </dl>
      {latest?.finishedAt && (
        <p className="mt-4 text-xs text-muted">Last analysed {latest.finishedAt.slice(0, 10)}.</p>
      )}
    </Link>
  );
}

const LEVEL_WORD = { low: 'Low', medium: 'Medium', high: 'High', unknown: 'Unknown' } as const;

function riskText(estimate: AnalysisSummary['estimate']): string {
  if (!estimate) return '–';
  const top = estimate.highestRisks[0];
  return top ? `${LEVEL_WORD[estimate.riskLevel]}: ${top}` : LEVEL_WORD[estimate.riskLevel];
}

function Stat({ label, value, small }: { label: string; value: string; small?: boolean }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className={small ? 'font-medium' : 'text-lg font-semibold tabular-nums'}>{value}</dd>
    </div>
  );
}
