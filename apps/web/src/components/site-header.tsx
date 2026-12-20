'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { NAV_ITEMS } from '../lib/site';
import { AuthButton } from './auth-button';
import { Logo } from './logo';
import { ThemeToggle } from './theme-toggle';

export function SiteHeader() {
  const ref = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const publish = () =>
      document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <header
      ref={ref}
      data-scrolled={scrolled}
      className="site-header sticky top-0 z-40 text-foreground"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-y-3 px-4 py-3 sm:px-6 md:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="justify-self-start" aria-label="Home">
          <Logo />
        </Link>

        <nav
          aria-label="Main"
          className="order-last col-span-2 flex justify-center gap-1 md:order-none md:col-span-1"
        >
          {NAV_ITEMS.map((item) => {
            const current = !item.href.includes('#') && item.href === pathname;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className="nav-link px-3.5 py-1.5 text-sm"
              >
                <span className="nav-text">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 justify-self-end">
          <ThemeToggle />
          <AuthButton />
        </div>
      </div>
    </header>
  );
}
