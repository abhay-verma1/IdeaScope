'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type ToastKind = 'success' | 'error' | 'info';

export interface ToastInput {
  kind?: ToastKind;
  title: string;
  description?: string;
  action?: { label: string; href: string };
}

interface Toast extends Required<Pick<ToastInput, 'kind' | 'title'>> {
  id: number;
  description: string | undefined;
  action: ToastInput['action'];
}

const TOAST_MS: Record<ToastKind, number> = { success: 4500, info: 4500, error: 7000 };
const MAX_TOASTS = 3;

const ToastContext = createContext<((t: ToastInput) => void) | null>(null);

export function useToast(): (t: ToastInput) => void {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside <ToastProvider>');
  return show;
}

const ICON: Record<ToastKind, string> = { success: '✓', error: '!', info: 'i' };
const LABEL: Record<ToastKind, string> = { success: 'Done', error: 'Error', info: 'Note' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((all) => all.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (input: ToastInput) => {
      const kind = input.kind ?? 'info';
      const id = nextId.current++;
      setToasts((all) =>
        [
          ...all,
          { id, kind, title: input.title, description: input.description, action: input.action },
        ].slice(-MAX_TOASTS),
      );
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), TOAST_MS[kind]),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((t) => clearTimeout(t));
  }, []);

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-50 grid w-[min(92vw,22rem)] gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`toast-enter pointer-events-auto flex gap-3 rounded-xl border bg-surface p-4 text-sm shadow-lg ${
              t.kind === 'success' ? 'gradient-border' : 'border-border'
            }`}
          >
            <span
              aria-hidden
              className={`mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                t.kind === 'error'
                  ? 'bg-red-600 text-white'
                  : 'btn-gradient !rounded-full !font-bold'
              }`}
            >
              {ICON[t.kind]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                <span className="sr-only">{LABEL[t.kind]}: </span>
                {t.title}
              </p>
              {t.description && <p className="mt-0.5 text-muted">{t.description}</p>}
              {t.action && (
                <Link
                  href={t.action.href}
                  onClick={() => dismiss(t.id)}
                  className="mt-1 inline-block font-medium text-primary underline-offset-2 hover:underline"
                >
                  {t.action.label} →
                </Link>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss"
              className="-mt-1 -mr-1 h-6 rounded px-1.5 text-muted transition-colors duration-150 hover:bg-surface-muted hover:text-foreground"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
