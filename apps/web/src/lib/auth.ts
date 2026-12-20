import 'server-only';
import type { NextAuthOptions } from 'next-auth';
import { getServerSession } from 'next-auth';
import GitHubProvider from 'next-auth/providers/github';
import { z } from 'zod';
import { apiBase, internalHeaders, internalSecret } from './server-api';

export function authConfigured(): boolean {
  return Boolean(
    process.env.GITHUB_CLIENT_ID &&
    process.env.GITHUB_CLIENT_SECRET &&
    process.env.NEXTAUTH_SECRET &&
    internalSecret(),
  );
}

const githubProfileSchema = z.object({
  id: z.union([z.number(), z.string()]),
  login: z.string(),
  name: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
});

async function registerUser(
  profile: unknown,
): Promise<{ userId: number; login: string; image: string | null }> {
  const p = githubProfileSchema.parse(profile);
  const res = await fetch(`${apiBase()}/internal/users`, {
    method: 'POST',
    headers: internalHeaders(null),
    body: JSON.stringify({
      githubId: String(p.id),
      login: p.login,
      name: p.name ?? null,
      avatarUrl: p.avatar_url ?? null,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`user registration failed: HTTP ${res.status}`);
  const { userId } = z.object({ userId: z.number().int() }).parse(await res.json());
  return { userId, login: p.login, image: p.avatar_url ?? null };
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: '/login' },
  providers: authConfigured()
    ? [
        GitHubProvider({
          clientId: process.env.GITHUB_CLIENT_ID ?? '',
          clientSecret: process.env.GITHUB_CLIENT_SECRET ?? '',
          authorization: { params: { scope: 'read:user' } },
        }),
      ]
    : [],
  callbacks: {
    async jwt({ token, profile }) {
      if (profile) {
        const user = await registerUser(profile);
        token.userId = user.userId;
        token.login = user.login;
        token.picture = user.image;
      }
      return token;
    },
    session({ session, token }) {
      if (typeof token.userId === 'number' && typeof token.login === 'string') {
        session.user = {
          id: token.userId,
          login: token.login,
          name: session.user?.name ?? null,
          image: typeof token.picture === 'string' ? token.picture : null,
        };
      }
      return session;
    },
  },
};

export interface SignedInUser {
  id: number;
  login: string;
  name: string | null;
  image: string | null;
}

export async function currentUser(): Promise<SignedInUser | null> {
  if (!process.env.NEXTAUTH_SECRET || !internalSecret()) return null;
  const session = await getServerSession(authOptions);
  const user = session?.user;
  return user && typeof user.id === 'number' ? (user as SignedInUser) : null;
}
