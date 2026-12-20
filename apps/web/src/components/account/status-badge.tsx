import type { AnalysisStatus } from '@ideascope/shared';

const LABELS: Record<AnalysisStatus, string> = {
  queued: 'Queued',
  running: 'Analysing…',
  done: 'Up to date',
  failed: 'Failed',
};

export function StatusBadge({ status }: { status: AnalysisStatus }) {
  return (
    <span className="shrink-0 rounded-full bg-surface-muted px-3 py-1 text-xs font-medium">
      {status === 'failed' && <span aria-hidden>⚠ </span>}
      {LABELS[status]}
    </span>
  );
}
