import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { api, ApiError } from '@/lib/api';
import { rememberBrowser, sampledgeFailed } from '@/lib/sampledge';

/**
 * Starts signing in with a Sampledge account at once. The Sampledge website and every other Samp application link here.
 * `return` is a page of SampCrew (the API checks it), `login_hint` an email, `invitation` the code of an invitation.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const origin = req.nextUrl.origin;
  const part = (name: string) => q.get(name) || undefined;
  try {
    const r = await api<{ authorizationUrl: string; binding: string }>('/auth/sampledge/start', { method: 'POST', body: { returnTo: part('return'), loginHint: part('login_hint'), button: part('provider'), invitation: part('invitation') }, auth: false });
    await rememberBrowser(r.binding);
    return NextResponse.redirect(r.authorizationUrl, { status: 303, headers: { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return sampledgeFailed(origin, e.status === 404 && !part('invitation') ? 'Signing in with a Sampledge account is not available yet. Use your SampCrew password.' : e.status === 404 ? e.message : 'The Sampledge sign-in cannot be reached right now. Use your SampCrew password.');
  }
}
