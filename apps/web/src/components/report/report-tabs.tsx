'use client';

import { useRef, type KeyboardEvent } from 'react';
import { cn } from '../../lib/cn';

export const REPORT_TABS = [
  { id: 'similarity', label: 'Similarity' },
  { id: 'graphs', label: 'Graphs' },
  { id: 'interview', label: 'Interview value' },
  { id: 'risk', label: 'Risk & cost' },
] as const;

export type ReportTabId = (typeof REPORT_TABS)[number]['id'];

export function ReportTabs({
  active,
  onChange,
}: {
  active: ReportTabId;
  onChange: (id: ReportTabId) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = REPORT_TABS.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % REPORT_TABS.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + REPORT_TABS.length) % REPORT_TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onChange(REPORT_TABS[next]!.id);
    refs.current[next]?.focus();
  }

  return (
    <div className="sticky top-[var(--header-h,0px)] z-30 border-b border-border bg-background">
      <div
        role="tablist"
        aria-label="Report sections"
        className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 sm:px-6"
      >
        {REPORT_TABS.map((tab, i) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              id={`tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'relative shrink-0 px-4 py-3 text-sm font-medium transition-colors duration-150',
                selected ? 'text-foreground' : 'text-muted hover:text-foreground',
              )}
            >
              {tab.label}
              <span
                aria-hidden
                className={cn(
                  'absolute inset-x-3 -bottom-px h-0.5 origin-center rounded-full transition-transform duration-200',
                  selected ? 'scale-x-100' : 'scale-x-0',
                )}
                style={{
                  backgroundImage: 'linear-gradient(90deg,var(--grad-from),var(--grad-to))',
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
