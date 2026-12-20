'use client';

import { ideaInputSchema, type IdeaInput } from '@ideascope/shared';
import { useState, type FormEvent } from 'react';
import { cn } from '../../lib/cn';
import { fetchGithubReadme, MAX_README_CHARS, parseList } from '../../lib/report';
import { Spinner } from '../loaders';

export interface IdeaDraft {
  title: string;
  description: string;
  features: string;
  techStack: string;
  githubUrl: string;
  readme: string;
  readmeName: string;
}

export const EMPTY_DRAFT: IdeaDraft = {
  title: '',
  description: '',
  features: '',
  techStack: '',
  githubUrl: '',
  readme: '',
  readmeName: '',
};

type FieldErrors = Partial<Record<keyof IdeaInput, string>>;

const inputClass =
  'mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-foreground placeholder:text-muted/70 transition-colors duration-150 focus:border-primary focus:outline-none';

export function IdeaForm({
  initial,
  onSubmit,
}: {
  initial: IdeaDraft;
  onSubmit: (idea: IdeaInput, draft: IdeaDraft) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<string | null>(null);
  const set = (key: keyof IdeaDraft) => (value: string) =>
    setDraft((d) => ({ ...d, [key]: value }));

  async function onFile(file: File | undefined) {
    if (!file) return;
    const text = (await file.text()).slice(0, MAX_README_CHARS);
    setDraft((d) => ({ ...d, readme: text, readmeName: file.name }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    let readme = draft.readme;

    if (!readme && draft.githubUrl.trim()) {
      setStatus('Fetching the README from GitHub…');
      readme = (await fetchGithubReadme(draft.githubUrl)) ?? '';
      setStatus(null);
    }

    const parsed = ideaInputSchema.safeParse({
      title: draft.title,
      description: draft.description,
      features: parseList(draft.features),
      techStack: parseList(draft.techStack),
      ...(readme ? { readme } : {}),
      ...(draft.githubUrl.trim() ? { githubUrl: draft.githubUrl.trim() } : {}),
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof IdeaInput | undefined;
        if (key && !next[key]) next[key] = issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    onSubmit(parsed.data, { ...draft, readme });
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-5">
      <Field
        label="Idea title"
        error={errors.title}
        hint="A short name, e.g. “Chat with your PDFs”."
      >
        <input
          className={inputClass}
          value={draft.title}
          onChange={(e) => set('title')(e.target.value)}
          maxLength={200}
          placeholder="Realtime kanban board for student teams"
        />
      </Field>

      <Field
        label="Describe the idea"
        error={errors.description}
        hint="What it does and for whom. 40+ words gives a more reliable score."
      >
        <textarea
          className={cn(inputClass, 'min-h-32')}
          value={draft.description}
          onChange={(e) => set('description')(e.target.value)}
          maxLength={5000}
          placeholder="A kanban board where several people can move cards at the same time…"
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="Planned features"
          optional
          hint="One per line, or comma-separated."
          error={errors.features}
        >
          <textarea
            className={cn(inputClass, 'min-h-24')}
            value={draft.features}
            onChange={(e) => set('features')(e.target.value)}
            placeholder={'drag and drop\noffline mode\nactivity history'}
          />
        </Field>
        <Field label="Tech stack" optional hint="Comma-separated." error={errors.techStack}>
          <textarea
            className={cn(inputClass, 'min-h-24')}
            value={draft.techStack}
            onChange={(e) => set('techStack')(e.target.value)}
            placeholder="react, node, postgres, websockets"
          />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          label="GitHub repo"
          optional
          error={errors.githubUrl}
          hint="If you've started building. It's left out of the comparison, and its README is used if you don't upload one."
        >
          <input
            className={inputClass}
            value={draft.githubUrl}
            onChange={(e) => set('githubUrl')(e.target.value)}
            placeholder="https://github.com/you/your-repo"
            inputMode="url"
          />
        </Field>
        <Field
          label="README"
          optional
          hint="Upload a .md or .txt file to describe the idea in more detail."
          error={errors.readme}
        >
          <div className="mt-1 flex items-center gap-3">
            <label className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm font-medium transition-colors duration-150 hover:bg-surface-muted">
              Choose file
              <input
                type="file"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                className="sr-only"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </label>
            <span className="truncate text-sm text-muted">
              {draft.readmeName || (draft.readme ? 'README loaded' : 'No file chosen')}
            </span>
            {draft.readme && (
              <button
                type="button"
                className="text-sm text-muted underline-offset-2 hover:underline"
                onClick={() => setDraft((d) => ({ ...d, readme: '', readmeName: '' }))}
              >
                Remove
              </button>
            )}
          </div>
        </Field>
      </div>

      <div className="flex items-center gap-4">
        <button type="submit" disabled={status !== null} className="btn-gradient px-6 py-3">
          Analyze idea
        </button>
        {status && (
          <span className="inline-flex items-center gap-2 text-sm text-muted">
            <Spinner className="scale-50" label={status} />
            {status}
          </span>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  hint,
  error,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | undefined;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium">
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
        {children}
      </label>
      {error ? (
        <p className="mt-1 text-sm text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-xs text-muted">{hint}</p>
      )}
    </div>
  );
}
