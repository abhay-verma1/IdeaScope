import { SITE_NAME } from '../lib/site';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden>
      <circle cx="13" cy="13" r="9.5" stroke="currentColor" strokeWidth="2.5" />
      <path d="M20 20l7.5 7.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M9 15.5l4-6 4 6" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <circle cx="9" cy="15.5" r="1.8" fill="currentColor" />
      <circle cx="13" cy="9.5" r="1.8" fill="currentColor" />
      <circle cx="17" cy="15.5" r="1.8" fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <LogoMark className="size-7" />
      <span className="text-lg">{SITE_NAME}</span>
    </span>
  );
}
