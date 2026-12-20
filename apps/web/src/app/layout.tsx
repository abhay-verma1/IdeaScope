import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SiteFooter } from '../components/site-footer';
import { SiteHeader } from '../components/site-header';
import { Providers } from '../components/providers';
import { SITE_NAME } from '../lib/site';
import './globals.css';

export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description:
    'Check how unique and interview-worthy your project idea is, using evidence from GitHub.',
  // The site has its own dark theme. This asks the Dark Reader extension not to repaint it
  // on top (it turned the white light theme grey).
  other: { 'darkreader-lock': 'true' },
};

/**
 * Declares that the site supports both colour schemes itself. Browsers with automatic dark
 * mode (Chrome's "Auto Dark Mode for Web Contents") only force-darken sites that don't,
 * so without this a user's light theme was being darkened by the browser.
 */
export const viewport: Viewport = { colorScheme: 'light dark' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: next-themes sets the class on <html> before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased">
        <Providers>
          <div className="bg-pattern" aria-hidden />
          <div className="flex min-h-screen flex-col">
            <SiteHeader />
            <main className="flex-1">{children}</main>
            <SiteFooter />
          </div>
        </Providers>
      </body>
    </html>
  );
}
