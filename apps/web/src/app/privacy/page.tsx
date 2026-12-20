import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageBand } from '../../components/page-band';
import { SITE_NAME } from '../../lib/site';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
  return (
    <>
      <PageBand>
        <div className="mx-auto max-w-3xl px-4 pt-6 pb-10 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight text-on-band">Privacy</h1>
          <p className="mt-2 text-on-band-muted">
            What {SITE_NAME} stores about you, and how to remove it. Last updated 30 October 2026.
          </p>
        </div>
      </PageBand>

      <article className="mx-auto grid max-w-3xl gap-6 px-4 pb-8 text-sm leading-relaxed sm:px-6">
        <Section title="Analysing an idea (no account needed)">
          <p>
            The idea you type is sent to our server to compute the report. It is not saved to our
            database. To avoid recomputing the same idea, the server keeps its numeric
            representation (an embedding) in memory for a short time; it is gone after a restart or
            once newer ideas push it out. Your draft is kept in your own browser tab
            (sessionStorage) so it survives a reload; closing the tab removes it.
          </p>
        </Section>

        <Section title="Signing in with GitHub">
          <p>
            Sign-in uses GitHub and asks only for your public profile (the <code>read:user</code>{' '}
            scope). We never get access to your code or private repositories. We store your GitHub
            user id, username, display name and avatar link, plus when you signed up and last signed
            in. A session cookie keeps you signed in.
          </p>
        </Section>

        <Section title="Projects you mark">
          <p>
            When you choose &ldquo;Mark as my project&rdquo;, we store the idea as you wrote it and,
            if you add one, the link to your public GitHub repo. Each analysis stores its results
            (scores, estimates and the list of similar public projects). To analyse a repo we read
            its public file list, dependency files and README through GitHub&apos;s API, and keep
            that public snapshot for up to 30 days.
          </p>
        </Section>

        <Section title="Public data we use">
          <p>
            Reports compare your idea with public GitHub repositories (their names, descriptions,
            README text, topics, stars and dates), collected through GitHub&apos;s API. Every result
            links to the original repository.
          </p>
        </Section>

        <Section title="Server logs">
          <p>
            Like most websites, the server logs each request&apos;s address (IP), path and time to
            run the service and stop abuse (for example, rate limiting). Logs are not used for
            anything else.
          </p>
        </Section>

        <Section title="In your browser">
          <p>
            Besides the session cookie: your light/dark theme choice (localStorage) and the draft
            mentioned above. No analytics, advertising or tracking scripts.
          </p>
        </Section>

        <Section title="Deleting your data">
          <p>
            On your{' '}
            <Link href="/profile" className="font-medium text-primary hover:underline">
              profile
            </Link>
            , &ldquo;Delete account&rdquo; permanently removes your account, every project you
            marked and all their analyses, and the cached snapshots of your repos (unless another
            user tracks the same repo). It cannot be undone. Signing in again later creates a new,
            empty account.
          </p>
        </Section>
      </article>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-6">
      <h2 className="mb-2 text-base font-semibold tracking-tight">{title}</h2>
      <div className="text-muted [&_code]:rounded [&_code]:bg-surface-muted [&_code]:px-1">
        {children}
      </div>
    </section>
  );
}
