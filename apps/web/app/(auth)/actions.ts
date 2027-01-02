'use server';
import { redirect } from 'next/navigation';
import { act, api, type ActionResult } from '@/lib/api';
import { browserBinding } from '@/lib/sampledge';
import { sessionCookieProblem, setSession, type TokenPair } from '@/lib/session';

type LoginStep = ({ status: 'ok' } & TokenPair) | { status: 'mfa_required'; mfaToken: string } | { status: 'select_tenant'; tenants: { id: string; name: string; slug: string }[]; selectToken: string } | { status: 'password_change_required'; changeToken: string };

async function finish(step: LoginStep): Promise<ActionResult<LoginStep>> {
  if (step.status === 'ok') {
    await setSession(step);
    return { ok: true, data: { status: 'ok' } as LoginStep };
  }
  return { ok: true, data: step };
}

/** Stops before the API is called when the browser would drop the session cookies (a plain http address). */
async function addressProblem(): Promise<ActionResult<never> | null> {
  const problem = await sessionCookieProblem();
  return problem ? { ok: false, code: 'insecure_address', message: problem } : null;
}

export async function loginAction(input: { email: string; password: string; tenantSlug?: string; remember?: boolean }) {
  const blocked = await addressProblem();
  if (blocked) return blocked;
  const r = await act(() => api<LoginStep>('/auth/login', { method: 'POST', body: { ...input, tenantSlug: input.tenantSlug || undefined }, auth: false }));
  return r.ok ? finish(r.data!) : r;
}

export async function verifyMfaAction(input: { mfaToken: string; code: string }) {
  const r = await act(() => api<LoginStep>('/auth/mfa/verify', { method: 'POST', body: input, auth: false }));
  return r.ok ? finish(r.data!) : r;
}

/** First sign-in with a temporary password HR gave: the person sets their own, then sign-in carries on. */
export async function initialPasswordAction(input: { changeToken: string; newPassword: string }) {
  const r = await act(() => api<LoginStep>('/auth/initial-password', { method: 'POST', body: input, auth: false }));
  return r.ok ? finish(r.data!) : r;
}

export async function selectTenantAction(input: { selectToken: string; tenantId: string }) {
  const r = await act(() => api<LoginStep>('/auth/select-tenant', { method: 'POST', body: input, auth: false }));
  return r.ok ? finish(r.data!) : r;
}

/** Once: the SampCrew password proves that the account with this email is theirs. Then it is connected and sign-in goes on. */
export async function connectSampledgeAction(input: { linkToken: string; password: string }) {
  const binding = await browserBinding();
  const r = await act(() => api<LoginStep>('/auth/sampledge/password', { method: 'POST', body: { ...input, binding }, auth: false }));
  return r.ok ? finish(r.data!) : r;
}

/** Asks the API where to send the browser for single sign-on. The browser then leaves SampCrew for the identity provider. */
export async function ssoStartAction(email: string) {
  return act(() => api<{ authorizationUrl: string }>('/auth/sso/start', { method: 'POST', body: { email }, auth: false }));
}

export async function signupAction(input: Record<string, unknown>) {
  const blocked = await addressProblem();
  if (blocked) return blocked;
  const r = await act(() => api<TokenPair>('/auth/signup', { method: 'POST', body: input, auth: false }));
  if (!r.ok) return r;
  await setSession(r.data!);
  redirect('/?welcome=1');
}

export async function acceptInviteAction(input: { token: string; fullName: string; password: string }) {
  const blocked = await addressProblem();
  if (blocked) return blocked;
  const r = await act(() => api<TokenPair>('/auth/invitations/accept', { method: 'POST', body: input, auth: false }));
  if (!r.ok) return r;
  await setSession(r.data!);
  redirect('/?welcome=1');
}

/** Forgot password: emails a link and a 6-digit code. The answer is the same whether or not the account exists. */
export async function requestPasswordResetAction(email: string) {
  return act(() => api<{ message: string }>('/auth/password-reset/request', { method: 'POST', body: { email }, auth: false }));
}

/** Sets the new password with the emailed link, or with the email and the 6-digit code. */
export async function completePasswordResetAction(input: { token?: string; email?: string; code?: string; newPassword: string }) {
  return act(() => api<{ message: string }>('/auth/password-reset/complete', { method: 'POST', body: input, auth: false }));
}
