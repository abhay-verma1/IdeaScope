import type { ReactNode } from 'react';
import { SkeletonCard } from '../loaders';

export type Loadable<T> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'done'; data: T };

export function ErrorCard({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-border bg-surface p-6">
      <p className="font-medium text-foreground">This section couldn&apos;t load.</p>
      <p className="mt-1 text-sm text-muted">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-lg border border-border px-4 py-2 text-sm font-medium transition-colors duration-150 hover:bg-surface-muted"
        >
          Try again
        </button>
      )}
    </div>
  );
}

export function LoadingCards({ count = 2 }: { count?: number }) {
  return (
    <div className="grid gap-5" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function Card({
  title,
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl border border-border bg-surface p-6 ${className ?? ''}`}>
      {title && <h2 className="mb-4 text-lg font-semibold tracking-tight">{title}</h2>}
      {children}
    </section>
  );
}

export function ComingSoon({
  title,
  milestone,
  body,
}: {
  title: string;
  milestone: string;
  body: string;
}) {
  return (
    <Card>
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{milestone}</p>
      <h2 className="mt-1 text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm text-muted">{body}</p>
    </Card>
  );
}
