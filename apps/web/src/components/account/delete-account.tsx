'use client';

import { signOut } from 'next-auth/react';
import { useId, useState } from 'react';
import { Modal } from '../ui/modal';

const CONFIRM_WORD = 'delete';

export function DeleteAccountButton() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/me/account', { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      setError('Could not delete your account. Nothing was removed; try again in a moment.');
      return;
    }
    await signOut({ callbackUrl: '/' });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTyped('');
          setError(null);
          setOpen(true);
        }}
        className="rounded-lg px-3 py-2 text-sm font-medium text-red-700 transition-colors duration-150 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
      >
        Delete account
      </button>
      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        title="Delete your account?"
        description="This permanently removes your account, every project you marked and all their analyses. It cannot be undone."
        footer={
          <>
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={busy}
              className="btn-outline px-4 py-2 text-sm"
            >
              Keep my account
            </button>
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy || typed.trim().toLowerCase() !== CONFIRM_WORD}
              className="rounded-[0.6rem] bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? 'Deleting…' : 'Delete everything'}
            </button>
          </>
        }
      >
        <label htmlFor={inputId} className="text-sm">
          Type <span className="font-semibold">{CONFIRM_WORD}</span> to confirm
        </label>
        <input
          id={inputId}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </Modal>
    </>
  );
}
