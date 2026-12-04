import { cookies } from 'next/headers';
import { accessToken } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';

/** The token to use: the portal's own session, else an "authorization=Bearer <token>" cookie. */
async function token() {
  const own = await accessToken();
  if (own) return own;
  const raw = (await cookies()).get('authorization')?.value;
  return raw ? decodeURIComponent(raw).replace(/^Bearer\s+/i, '').trim() || undefined : undefined;
}

/**
 * The server's clock as Server-Sent Events, at the same address on the Web Portal as on the API
 * (/api/v1/events): a "time" event every second, data YYYY-MM-DDTHH:MM:SS.sssZ, id the Unix time in ms. The browser
 * signs in with its cookies (an EventSource sends no headers); this relays the API's stream with that token.
 */
export async function GET(req: Request) {
  const t = await token();
  if (!t) return new Response('Sign in again', { status: 401 });
  const upstream = await fetch(`${API_URL}/api/v1/events`, {
    headers: { authorization: `Bearer ${t}`, 'x-crew-client': 'web', accept: 'text/event-stream' },
    cache: 'no-store',
    signal: req.signal,
  }).catch(() => null);
  if (!upstream || !upstream.ok || !upstream.body) return new Response('The server clock is not available', { status: upstream?.status === 401 ? 401 : 503 });
  return new Response(upstream.body, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' },
  });
}
