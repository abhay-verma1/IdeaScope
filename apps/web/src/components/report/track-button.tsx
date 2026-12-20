'use client';

import { normalizeGithubRepoUrl, repoFullNameFromUrl, type IdeaInput } from '@ideascope/shared';
import { signIn, useSession } from 'next-auth/react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { z } from 'zod';
import { Modal } from '../ui/modal';
import { useToast } from '../ui/toast';

const createdSchema = z.object({ projectId: z.number() });

export function TrackButton({ idea }: { idea: IdeaInput }) {
  const { status } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [repo, setRepo] = useState(idea.githubUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const repoId = useId();

  if (status === 'loading') {
    return <span className="inline-block h-9 w-40 animate-pulse rounded-lg bg-surface-muted" />;
  }

  if (savedId !== null) {
    return (
      <Link href={`/projects/${savedId}`} className="btn-outline px-3 py-1.5 text-sm">
        <span aria-hidden>✓</span> Marked · View project
      </Link>
    );
  }

  const signedIn = status === 'authenticated';
  const repoTrimmed = repo.trim();
  const repoValid = repoTrimmed === '' || repoFullNameFromUrl(repoTrimmed) !== null;

  async function save() {
    if (!repoValid) return;
    setBusy(true);
    setError(null);
    const { githubUrl: _old, ...rest } = idea;
    const body = { idea: repoTrimmed ? { ...rest, githubUrl: repoTrimmed } : rest };
    const res = await fetch('/api/me/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    const parsed = res?.ok ? createdSchema.safeParse(await res.json()) : null;
    setBusy(false);
    if (!parsed?.success) {
      setError('Could not save the project. Try again in a moment.');
      return;
    }
    setOpen(false);
    setSavedId(parsed.data.projectId);
    toast({
      kind: 'success',
      title: 'Saved to your projects',
      description: repoTrimmed
        ? 'Analysing your repo against similar finished projects.'
        : 'Connect a repo any time to track completion.',
      action: { label: 'View project', href: `/projects/${parsed.data.projectId}` },
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-gradient px-4 py-1.5 text-sm"
      >
        <span aria-hidden>★</span> Mark as my project
      </button>

      {signedIn ? (
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title="Mark as your project"
          description={`"${idea.title}" will appear on your profile with this report.`}
          footer={
            <>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-outline px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy || !repoValid}
                className="btn-gradient px-4 py-2 text-sm"
              >
                {busy ? 'Saving…' : 'Save project'}
              </button>
            </>
          }
        >
          <label htmlFor={repoId} className="text-sm font-medium">
            GitHub repo <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={repoId}
            type="url"
            inputMode="url"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            placeholder="https://github.com/you/your-project"
            aria-invalid={!repoValid}
            aria-describedby={`${repoId}-help`}
            className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm transition-colors duration-150 focus:border-primary"
          />
          <p id={`${repoId}-help`} className="mt-1.5 text-xs text-muted">
            {!repoValid
              ? 'That doesn’t look like a github.com/owner/repo link.'
              : repoTrimmed
                ? `We’ll compare ${normalizeGithubRepoUrl(repoTrimmed)?.replace('https://github.com/', '') ?? 'it'} with similar finished projects to estimate completion.`
                : 'Without a repo you get uniqueness, interview value and risk, time and cost. Add one later to track completion.'}
          </p>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </Modal>
      ) : (
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title="Sign in to save projects"
          description="Your marked projects live on your profile, so we need to know who you are. Sign-in uses GitHub and only reads your public profile."
          footer={
            <>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-outline px-4 py-2 text-sm"
              >
                Not now
              </button>
              <button
                type="button"
                onClick={() => void signIn('github', { callbackUrl: '/analyze' })}
                className="btn-gradient px-4 py-2 text-sm"
              >
                Sign in with GitHub
              </button>
            </>
          }
        />
      )}
    </>
  );
}
