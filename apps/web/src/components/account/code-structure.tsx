import type { Structure } from '@ideascope/shared';
import { Card } from '../report/states';

const COMPLEXITY_THRESHOLD = 10;

export function CodeStructure({ structure }: { structure: Structure }) {
  const s = structure;
  const rows: [string, string][] = [
    ['Source files', `${s.files} (${s.tsFiles} TypeScript, ${s.jsFiles} JavaScript)`],
    ['Code lines', s.codeLines.toLocaleString('en-US')],
    ['Functions', s.functions.toLocaleString('en-US')],
    [
      'Complexity per function',
      `mean ${s.complexity.mean.toFixed(1)}, 90th percentile ${s.complexity.p90.toFixed(0)}, max ${s.complexity.max}`,
    ],
    [`Functions over ${COMPLEXITY_THRESHOLD}`, String(s.complexity.overThreshold)],
    ['Internal imports', String(s.modules.internalImports)],
    [
      'Import cycles',
      s.modules.cycles === 0
        ? 'None'
        : `${s.modules.cycles} (${s.modules.filesInCycles} files involved)`,
    ],
    [
      'Tests',
      `${s.tests.cases} test cases and ${s.tests.assertions} assertions in ${s.tests.files} files`,
    ],
    ['Explicit any', String(s.explicitAny)],
  ];

  return (
    <Card title="Code structure">
      <p className="-mt-2 mb-4 text-sm text-muted">
        Read from your JS/TS source with ts-morph: what the code itself looks like, not just which
        files exist.
        {s.truncated && ' Large repo: these numbers cover a sample of 200 files.'}
      </p>
      {s.testsDowngraded && (
        <p role="note" className="mb-4 rounded-lg bg-surface-muted px-4 py-2 text-sm">
          Test files exist but contain no test cases, so &quot;automated tests&quot; is not counted
          towards completion.
        </p>
      )}
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {(s.complexity.worst ?? s.modules.mostImported) && (
        <ul className="mt-4 grid gap-1 text-xs text-muted">
          {s.complexity.worst && (
            <li>
              Most complex: <code>{s.complexity.worst.name}</code> in{' '}
              <code>{s.complexity.worst.path}</code> ({s.complexity.worst.complexity})
            </li>
          )}
          {s.modules.mostImported && (
            <li>
              Most imported: <code>{s.modules.mostImported.path}</code> (by{' '}
              {s.modules.mostImported.importedBy} files)
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}
