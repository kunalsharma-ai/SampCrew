import { contentSecurityPolicy, cspNonce, refreshCoalescer, sessionCookieMaxAge, type RefreshedTokens } from '@crew/contracts';
import { type NextRequest, NextResponse } from 'next/server';

const ACCESS = 'crew_at';
const REFRESH = 'crew_rt';
// /sso/callback is where the identity provider sends the browser back; it signs the person in itself.
const PUBLIC = ['/healthz', '/geo', '/login', '/signed-out', '/signup', '/accept-invite', '/forgot-password', '/reset-password', '/help-and-support', '/help-media', '/kiosk', '/careers', '/proposal', '/verify', '/sso', '/certificates'];
const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';
const secure = process.env.SESSION_COOKIE_SECURE !== 'false';

/**
 * One refresh per refresh token, shared by the requests a browser sends together (a page and its link prefetches).
 * The API rotates the refresh token on each use and ends the whole session when an old one is used again, so
 * refreshing each request on its own signed people out as soon as their access token was about to expire.
 */
const refreshOnce = refreshCoalescer(async (refreshToken) => {
  const res = await fetch(`${API_URL}/api/v1/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
  return res.ok ? ((await res.json()) as RefreshedTokens) : null;
});

function expiresSoon(token: string | undefined): boolean {
  if (!token) return true;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now() + 30_000;
  } catch {
    return true;
  }
}

const CUSTOM_FIELD_FORM: Record<string, string> = { employee: 'employee_profile', asset: 'asset', bgv_case: 'bgv_case', candidate: 'candidate', leave_request: 'leave_request', client: 'client' };

/** Where an old address lives now (issue #91: custom fields and the Add Employee form are in Form management). */
function movedTo(pathname: string, q: URLSearchParams): string | null {
  if (pathname === '/settings/employee-form') return '/settings/forms?form=add_employee';
  if (pathname === '/settings/custom-fields') return `/settings/forms?form=${CUSTOM_FIELD_FORM[q.get('entity') ?? ''] ?? 'employee_profile'}`;
  if (pathname === '/employees/import') return '/imports/new?type=employees';
  // Email setup, Email connections (until 3 December 2026), Communication Settings and the Email page (until 16 December
  // 2026) became Mail setup: SMTP only, no mailboxes.
  if (pathname === '/settings/email' || pathname === '/communication-settings/connect') {
    const preset = q.get('preset');
    return preset ? `/mail-setup?tab=smtp&preset=${encodeURIComponent(preset)}` : '/mail-setup';
  }
  if (pathname === '/communication-settings') {
    const tab = q.get('tab');
    return tab === 'sending' ? '/mail-setup?tab=categories' : tab === 'activity' ? '/mail-setup?tab=delivery' : '/mail-setup';
  }
  if (pathname === '/email-connections' || pathname.startsWith('/communication-settings/')) return '/mail-setup';
  // SampCrew Chat, HR emails and the Communication pages were removed on 23 December 2026: all communication is in
  // SampConnect. Old links (bookmarks, old notices, the old Email page) open SampConnect on the home page; audience
  // groups moved to Announcements.
  if (pathname === '/communication/groups') return '/announcements/manage/groups';
  if (pathname === '/communication' || pathname.startsWith('/communication/') || pathname === '/mail' || pathname.startsWith('/mail/') || pathname.startsWith('/mail-files/') || pathname.startsWith('/communication-files/')) return '/?samconnect=1';
  return null;
}

/**
 * Gate authenticated routes and refresh the access token shortly before it expires. Refreshing here (not in
 * server components) is what lets the new httpOnly cookies be written on the response.
 */
async function gate(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Pages that moved: answered here with a plain redirect, because a redirect from inside a page under the app shell
  // starts rendering first and React reports an error in the browser.
  const moved = movedTo(pathname, req.nextUrl.searchParams);
  if (moved) return NextResponse.redirect(new URL(moved, req.url));
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next({ request: { headers: req.headers } });

  const access = req.cookies.get(ACCESS)?.value;
  const refresh = req.cookies.get(REFRESH)?.value;
  // The server clock stream answers 401 itself (an EventSource cannot follow a sign-in page), and may also be opened
  // with an "authorization=Bearer <token>" cookie instead of the portal's session.
  if (pathname === '/api/v1/events' && !refresh && !access) return NextResponse.next({ request: { headers: req.headers } });
  if (!refresh && !access) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(pathname)}`, req.url));
  if (!expiresSoon(access) || !refresh) return NextResponse.next({ request: { headers: req.headers } });

  const tokens = await refreshOnce(refresh);
  if (!tokens) {
    const out = NextResponse.redirect(new URL('/login?expired=1', req.url));
    out.cookies.delete(ACCESS);
    out.cookies.delete(REFRESH);
    return out;
  }
  // Forward the fresh token to this request's server components, and persist both cookies.
  req.cookies.set(ACCESS, tokens.accessToken);
  const out = NextResponse.next({ request: { headers: req.headers } });
  const maxAge = sessionCookieMaxAge(tokens);
  out.cookies.set(ACCESS, tokens.accessToken, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge });
  out.cookies.set(REFRESH, tokens.refreshToken, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge });
  return out;
}

/**
 * SampConnect.s web origin (from SampConnect itself, through the API), the one other site the portal shows inside its pages. Asked from the
 * API at most once a minute; while the API cannot be reached the last answer is kept (none at first: no frame).
 * "Not connected yet" is asked again after 5 seconds, so once the Console connects SampConnect the portal shows it at
 * once instead of blocking the frame for up to a minute (1 January 2027: e2e sam-connect-v2 hit that minute).
 */
let samConnect: { origin: string | null; at: number } = { origin: null, at: 0 };
async function samConnectOrigin(): Promise<string | null> {
  if (Date.now() - samConnect.at < (samConnect.origin ? 60_000 : 5_000)) return samConnect.origin;
  samConnect = { ...samConnect, at: Date.now() };
  try {
    const res = await fetch(`${API_URL}/api/v1/public/sampconnect-frame`, { cache: 'no-store', signal: AbortSignal.timeout(2000) });
    if (res.ok) {
      const { origin } = (await res.json()) as { origin: string | null };
      samConnect = { origin: typeof origin === 'string' && /^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin) ? origin : null, at: Date.now() };
    }
  } catch {
    /* keep the last answer */
  }
  return samConnect.origin;
}

/**
 * Camera, microphone and screen sharing: never for the portal's own pages, only for SampConnect shown inside them (its
 * calls and meetings). Location stays the portal's own, for punch-in location checks.
 */
function permissionsPolicy(origin: string | null) {
  const sam = origin ? ` "${origin}"` : '';
  return `camera=(${sam.trim()}), microphone=(${sam.trim()}), display-capture=(${sam.trim()}), fullscreen=(self${sam}), autoplay=(self${sam}), clipboard-write=(self${sam}), geolocation=(self)`;
}

/**
 * Every page gets a fresh script nonce and the Content Security Policy that allows only scripts carrying it. Next.js
 * reads the policy from the request headers and puts the nonce on its own scripts; layouts read `x-nonce` for theirs.
 */
export async function middleware(req: NextRequest) {
  const nonce = cspNonce();
  const sam = await samConnectOrigin();
  const csp = contentSecurityPolicy({ nonce, dev: process.env.NODE_ENV !== 'production', frameAncestors: "'self'", frameSrc: sam ? [sam] : [] });
  req.headers.set('x-nonce', nonce);
  req.headers.set('content-security-policy', csp);
  // The page that was asked for, so "no access" can send the person back to it after they verify with MFA.
  req.headers.set('x-crew-path', `${req.nextUrl.pathname}${req.nextUrl.search}`.slice(0, 1000));
  const res = await gate(req);
  res.headers.set('content-security-policy', csp);
  res.headers.set('permissions-policy', permissionsPolicy(sam));
  return res;
}

export const config = { matcher: ['/((?!_next/|favicon|icon|.*\\.(?:svg|png|jpg|ico|webp)$).*)'] };
