'use server';
import { redirect } from 'next/navigation';
import QRCode from 'qrcode';
import { act, api } from '@/lib/api';
import { clearSession, sessionCookieProblem, setSession, type TokenPair } from '@/lib/session';

type LoginResult = ({ status: 'ok'; mfaEnrolmentRequired: boolean } & TokenPair) | { status: 'mfa_required' };

export async function loginAction(input: { email: string; password: string; code?: string; remember?: boolean }) {
  // On a plain http address the browser drops the Secure session cookies; say so instead of returning to sign-in.
  const problem = await sessionCookieProblem();
  if (problem) return { ok: false as const, code: 'insecure_address', message: problem };
  const r = await act(() => api<LoginResult>('/platform/auth/login', { method: 'POST', body: { ...input, code: input.code || undefined }, auth: false }));
  if (!r.ok) return r;
  const d = r.data!;
  if (d.status === 'mfa_required') return { ok: true as const, data: { step: 'mfa' as const } };
  await setSession(d);
  return { ok: true as const, data: { step: 'done' as 'done' | 'enrol' } };
}

/** Opened from the Master Samp Console: trades the one-use code for a normal session of the admin it was made for. */
export async function fromMasterAction(code: string) {
  const problem = await sessionCookieProblem();
  if (problem) return { ok: false as const, code: 'insecure_address', message: problem };
  const r = await act(() => api<TokenPair>('/platform/auth/from-master', { method: 'POST', body: { code }, auth: false }));
  if (!r.ok) return r;
  await setSession(r.data!);
  return { ok: true as const };
}

/** First-run setup: creates the first Super admin with the setup code, then signs them in (no authenticator needed). */
export async function firstAdminAction(input: { setupCode: string; fullName: string; email: string; password: string; remember?: boolean }) {
  const problem = await sessionCookieProblem();
  if (problem) return { ok: false as const, code: 'insecure_address', message: problem };
  const { remember, ...body } = input;
  const r = await act(() => api<{ email: string }>('/platform/setup/first-admin', { method: 'POST', body, auth: false }));
  if (!r.ok) return r;
  return loginAction({ email: r.data!.email, password: input.password, remember: remember !== false });
}

export async function mfaSetupAction() {
  return act(async () => {
    const r = await api<{ secret: string; otpauthUri: string }>('/platform/auth/mfa/setup', { method: 'POST' });
    return { secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUri, { margin: 1, width: 200 }) };
  });
}

/** Turns on two-step sign-in (optional, Console > Settings): the first code proves the app works; the session is renewed. */
export async function mfaEnableAction(code: string) {
  const r = await act(() => api<TokenPair>('/platform/auth/mfa/enable', { method: 'POST', body: { code } }));
  if (!r.ok) return r;
  await setSession(r.data!);
  return { ok: true as const };
}

/** Turns two-step sign-in off again with the admin's own password. */
export async function mfaDisableAction(password: string) {
  return act(() => api<{ twoStepLogin: false }>('/platform/auth/mfa/disable', { method: 'POST', body: { password } }));
}

export async function changePasswordAction(input: { currentPassword: string; newPassword: string }) {
  const r = await act(() => api('/platform/auth/password', { method: 'POST', body: input }));
  if (!r.ok) return r;
  redirect('/');
}

export async function logoutAction() {
  await api('/platform/auth/logout', { method: 'POST' }).catch(() => undefined);
  await clearSession();
  redirect('/login');
}

/** Console forgot password: emails a link and a 6-digit code. Same answer whether or not the admin exists. */
export async function requestPasswordResetAction(email: string) {
  return act(() => api<{ message: string }>('/platform/auth/password-reset/request', { method: 'POST', body: { email }, auth: false }));
}

/** Sets a new Console password with the emailed link, or the email and the 6-digit code. Two-step sign-in still follows. */
export async function completePasswordResetAction(input: { token?: string; email?: string; code?: string; newPassword: string }) {
  return act(() => api<{ message: string }>('/platform/auth/password-reset/complete', { method: 'POST', body: input, auth: false }));
}
