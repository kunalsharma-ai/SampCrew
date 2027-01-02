import { safeNextPath, UNIFIED_SIGN_IN_COPY } from '@crew/contracts';
import type { Metadata } from 'next';
import { sampledgeOffer, sampledgeStep } from '@/lib/sampledge';
import { sessionCookieProblem, ssoError } from '@/lib/session';
import { SIGNED_OUT_REASONS } from '@/lib/signed-out';
import { LoginForm } from './login-form';

export const metadata: Metadata = {
  title: { absolute: 'Sign in · SampCrew' },
  description: 'The one SampCrew sign-in for every Super, HR and Employee Workspace. Sign in with your work email and SampCrew opens the workspace your company set up for you.',
  alternates: { canonical: '/login' },
  robots: { index: true, follow: false },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; expired?: string; workspace?: string; sso_error?: string; reason?: string; sampledge?: string }> }) {
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  const failure = sp.sso_error ? ((await ssoError()) ?? 'Single sign-on did not complete. Start again.') : null;
  const offer = await sampledgeOffer();
  const step = sp.sampledge === 'next' ? await sampledgeStep() : null;
  const sampledgeProblem = sp.sampledge === 'failed' ? ((await ssoError()) ?? 'The sign-in with your Sampledge account did not complete. Start again.') : sp.sampledge === 'next' && !step ? 'The sign-in with your Sampledge account has expired. Start again.' : null;
  // Why the portal signed this person out itself (suspended workspace, Web Portal switched off).
  const notice = sp.reason && sp.reason !== 'expired' ? (SIGNED_OUT_REASONS[sp.reason] ?? null) : null;
  // One sign-in page for every client workspace: the same heading for everyone (the level is known only after sign-in).
  return <LoginForm title={UNIFIED_SIGN_IN_COPY.formTitle} next={next} expired={sp.expired === '1'} workspace={sp.workspace} ssoFailure={failure} notice={notice} addressProblem={await sessionCookieProblem()} sampledge={offer} sampledgeStep={step} sampledgeProblem={sampledgeProblem} />;
}
