import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SignInButton } from '../../components/account/auth-actions';
import { PageBand } from '../../components/page-band';
import { Card } from '../../components/report/states';
import { authConfigured, currentUser } from '../../lib/auth';
import { safeCallbackPath } from '../../lib/redirect';

export const metadata: Metadata = { title: 'Login' };
export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const callbackUrl = safeCallbackPath((await searchParams).callbackUrl);
  if (await currentUser()) redirect(callbackUrl);

  return (
    <>
      <PageBand>
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight text-on-band">Sign in</h1>
          <p className="mt-2 max-w-2xl text-on-band-muted">
            Track the projects you are building and see how complete they are.
          </p>
        </div>
      </PageBand>
      <div className="mx-auto max-w-xl px-4 py-10 sm:px-6">
        <Card>
          {authConfigured() ? (
            <>
              <SignInButton callbackUrl={callbackUrl} />
              <p className="mt-4 text-sm text-muted">
                We only ask GitHub for your public profile (name, username and avatar). We never get
                access to your code or private repositories; public repos are read with our own
                token.
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">Sign-in isn&apos;t set up on this server yet.</p>
              <p className="mt-2 text-sm text-muted">
                It needs a GitHub OAuth App: set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET,
                NEXTAUTH_SECRET and INTERNAL_API_SECRET (see the README). Everything else, including
                analysing ideas, works without it.
              </p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
