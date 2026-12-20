'use client';

import { useSession } from 'next-auth/react';
import Link from 'next/link';

export function AuthButton() {
  const { data, status } = useSession();

  if (status === 'loading') {
    return (
      <span
        className="inline-block h-9 w-20 animate-pulse rounded-lg bg-on-band-hover"
        aria-hidden
      />
    );
  }

  if (data?.user) {
    return (
      <Link href="/profile" className="btn-gradient px-3 py-1.5 text-sm">
        {data.user.image ? (
          <img
            src={data.user.image}
            alt=""
            width={24}
            height={24}
            className="h-6 w-6 rounded-full"
          />
        ) : null}
        Profile
      </Link>
    );
  }

  return (
    <Link href="/login" className="btn-gradient px-4 py-2 text-sm">
      Login
    </Link>
  );
}
