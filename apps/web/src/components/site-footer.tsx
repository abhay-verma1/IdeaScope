import Link from 'next/link';
import { NAV_ITEMS, SITE_NAME } from '../lib/site';
import { Logo } from './logo';

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border bg-surface/70">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm space-y-2">
          <span className="text-primary">
            <Logo />
          </span>
          <p className="text-sm text-muted">
            Evidence-backed checks for project ideas, built on public GitHub data.
          </p>
        </div>
        <nav aria-label="Footer" className="flex gap-6 text-sm">
          {[...NAV_ITEMS, { label: 'Privacy', href: '/privacy' }].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-muted transition-colors duration-150 hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="border-t border-border py-4 text-center text-xs text-muted">
        © {new Date().getFullYear()} {SITE_NAME}
      </div>
    </footer>
  );
}
