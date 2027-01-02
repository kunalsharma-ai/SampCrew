import 'server-only';
import { safeNextPath } from '@crew/contracts';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { api, ApiError } from '@/lib/api';
import { setSession, SSO_ERROR_COOKIE, type TokenPair } from '@/lib/session';

/** Keeps a sign-in with a Sampledge account in the browser that started it. */
const BINDING = 'crew_sampledge';
/** What is still missing after the Sampledge account: a code, a workspace, or once the SampCrew password. */
const STEP = 'crew_sampledge_step';
const options = { httpOnly: true, secure: process.env.SESSION_COOKIE_SECURE !== 'false', sameSite: 'lax' as const, path: '/', maxAge: 600 };

export interface SampledgeOffer { live: boolean; buttons: { id: string; name: string }[]; registerUrl: string | null }
type Result =
  | ({ status: 'ok'; returnTo: string } & TokenPair)
  | { status: 'mfa_required'; mfaToken: string; returnTo: string }
  | { status: 'select_tenant'; selectToken: string; returnTo: string }
  | { status: 'password_needed'; linkToken: string; email: string; returnTo: string }
  | { status: 'no_access'; registerUrl: string }
  | { status: 'linked'; returnTo: string };
export type SampledgeStep =
  | { kind: 'mfa'; mfaToken: string }
  | { kind: 'tenant'; selectToken: string; tenants: { id: string; name: string; slug: string }[] }
  | { kind: 'connect'; linkToken: string; email: string }
  | { kind: 'noAccess'; registerUrl: string };

/** While the connection is off, or the API cannot say, the sign-in page is exactly as it was. */
export const sampledgeOffer = (): Promise<SampledgeOffer> => api<SampledgeOffer>('/auth/sampledge', { auth: false }).catch(() => ({ live: false, buttons: [], registerUrl: null }));

export async function rememberBrowser(binding: string) {
  (await cookies()).set(BINDING, binding, options);
}
export async function browserBinding() {
  return (await cookies()).get(BINDING)?.value ?? '';
}

/** SampCrew's own address. Behind a proxy the request only knows the address inside the server. */
const home = (origin: string) => process.env.WEB_PUBLIC_URL || origin;

export async function sampledgeFailed(origin: string, message: string) {
  (await cookies()).set(SSO_ERROR_COOKIE, message.slice(0, 300), { ...options, maxAge: 60 });
  return NextResponse.redirect(new URL('/login?sampledge=failed', home(origin)), { status: 303 });
}

/** Goes on after the identity server sent the browser back: into SampCrew, or to the one step that is missing. */
export async function finishSampledge(origin: string, code: string, state: string) {
  const jar = await cookies();
  const to = (path: string) => NextResponse.redirect(new URL(path, home(origin)), { status: 303 });
  let r: Result;
  try {
    r = await api<Result>('/auth/sampledge/callback', { method: 'POST', body: { code, state, binding: await browserBinding() }, auth: false });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return sampledgeFailed(origin, e.code === 'validation_failed' || e.status === 400 ? 'This sign-in was started in another browser or has expired. Start again.' : e.message);
  }
  if (r.status === 'ok') {
    await setSession(r);
    jar.delete(BINDING);
    return to(safeNextPath(r.returnTo));
  }
  if (r.status === 'linked') return to(safeNextPath(r.returnTo));
  const { returnTo, ...step } = { returnTo: '/', ...r };
  jar.set(STEP, JSON.stringify(step), options);
  return to(`/login?sampledge=next&next=${encodeURIComponent(safeNextPath(returnTo))}`);
}

/** The step the sign-in page opens with, from the cookie the callback left. */
export async function sampledgeStep(): Promise<SampledgeStep | null> {
  let s: Partial<Record<string, string>>;
  try { s = JSON.parse((await cookies()).get(STEP)?.value ?? 'null') ?? {}; } catch { return null; }
  if (s.status === 'mfa_required') return { kind: 'mfa', mfaToken: s.mfaToken! };
  if (s.status === 'password_needed') return { kind: 'connect', linkToken: s.linkToken!, email: s.email! };
  if (s.status === 'no_access') return { kind: 'noAccess', registerUrl: s.registerUrl! };
  if (s.status === 'select_tenant') {
    const r = await api<{ tenants: { id: string; name: string; slug: string }[] }>('/auth/select-tenant/options', { method: 'POST', body: { selectToken: s.selectToken }, auth: false }).catch(() => null);
    return r && { kind: 'tenant', selectToken: s.selectToken!, tenants: r.tenants };
  }
  return null;
}
