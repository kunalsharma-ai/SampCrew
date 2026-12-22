import { safeNextPath } from '@crew/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { sessionCookieProblem } from '@/lib/session';
import { AuthFrame } from '../auth-frame';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string }> }) {
  // A new installation has no admin yet: create the first one instead (first-run setup).
  const setup = await api<{ needsFirstAdmin: boolean }>('/platform/setup', { auth: false }).catch((e: unknown) => {
    // Shown in the Console's log: an unreachable API (CREW_API_URL) also hides the setup page.
    console.error(`Could not ask the API whether SampCrew still needs its first Super admin, so the setup page is not offered: ${e instanceof Error ? e.message : String(e)}`);
    return { needsFirstAdmin: false };
  });
  if (setup.needsFirstAdmin) redirect('/setup');
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  return (
    <AuthFrame>
      <LoginForm next={next} expired={sp.expired === '1'} addressProblem={await sessionCookieProblem()} />
    </AuthFrame>
  );
}
