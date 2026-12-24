import { safeNextPath } from '@crew/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { sessionCookieProblem } from '@/lib/session';
import { AuthFrame } from '../auth-frame';
import { LoginForm } from './login-form';

/** Always asked fresh: whether setup is needed changes at run time, never at build time. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string }> }) {
  // A new installation has no admin yet: create the first one instead (first-run setup).
  let apiProblem: string | null = null;
  const setup = await api<{ needsFirstAdmin: boolean }>('/platform/setup', { auth: false }).catch((e: unknown) => {
    // Never hide this: an API that does not answer also hides the first-run setup page, which looked like "setup not showing".
    const why = e instanceof Error ? e.message : String(e);
    console.error(`Could not ask the API whether SampCrew still needs its first Super admin, so the setup page is not offered: ${why}`);
    apiProblem = `The Console cannot reach the SampCrew API (${process.env.CREW_API_URL ?? 'http://localhost:4000'}): ${why}. Sign-in and the first-run setup page both need it. Check that the api container is running (docker compose ps, docker compose logs api).`;
    return { needsFirstAdmin: false };
  });
  if (setup.needsFirstAdmin) redirect('/setup');
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  return (
    <AuthFrame>
      <LoginForm next={next} expired={sp.expired === '1'} addressProblem={apiProblem ?? (await sessionCookieProblem())} />
    </AuthFrame>
  );
}
