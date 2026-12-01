import { NextResponse } from 'next/server';
import { ApiError, api } from '@/lib/api';
import type { AttendanceToday } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Today's attendance (GET) and a check-in, check-out or break (POST) for the signed-in person, used by
 * lib/attendance-live.ts. Plain requests rather than server actions: Next.js runs server actions one at a time in the
 * same queue as page loads, so a punch or a refresh of the top bar used to hold up the next click on the menu, and
 * a server action re-renders the page it was called from. These answer with JSON only.
 */
const fail = (e: unknown) => {
  if (e instanceof ApiError) {
    const expired = e.status === 401 && e.sessionRequest;
    // A refused punch is an answer, not a failed request: 200 with ok false and the reason (the browser would
    // otherwise log every refusal, such as "outside the office area", as a failed resource).
    return NextResponse.json({ ok: false, message: expired ? 'Your session ended. Sign in again.' : e.message, code: expired ? 'session_expired' : e.code }, { status: expired ? 401 : 200 });
  }
  return NextResponse.json({ ok: false, message: 'Something went wrong. Try again.' }, { status: 500 });
};

export async function GET() {
  try {
    return NextResponse.json({ ok: true, data: await api<AttendanceToday>('/attendance/today') }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined);
const STATUSES = new Set(['ok', 'denied', 'unavailable', 'timeout']);

export async function POST(req: Request) {
  // Same-origin requests only (server actions check this themselves; a route has to).
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host || new URL(origin).host !== host) return NextResponse.json({ ok: false, message: 'Punch refused' }, { status: 403 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || (b.direction !== 'in' && b.direction !== 'out')) return NextResponse.json({ ok: false, message: 'Say whether this is a check-in or a check-out' }, { status: 400 });
  // Only the fields the API knows; it validates them again.
  const body = {
    source: 'web',
    clientEventId: `web-${crypto.randomUUID()}`,
    direction: b.direction,
    latitude: num(b.latitude, -90, 90),
    longitude: num(b.longitude, -180, 180),
    accuracyM: num(b.accuracyM, 0, 100_000),
    locationStatus: typeof b.locationStatus === 'string' && STATUSES.has(b.locationStatus) ? b.locationStatus : undefined,
    note: typeof b.note === 'string' ? b.note.slice(0, 300) : undefined,
    waitedMs: num(b.waitedMs, 0, 600_000) !== undefined ? Math.round(b.waitedMs as number) : undefined,
  };
  try {
    const punch = await api<{ punch: unknown; duplicate: boolean }>('/attendance/punch', { method: 'POST', body });
    // The fresh day in the same answer, so the screen settles without another request.
    const today = await api<AttendanceToday>('/attendance/today').catch(() => undefined);
    return NextResponse.json({ ok: true, data: { ...punch, today } });
  } catch (e) {
    return fail(e);
  }
}
