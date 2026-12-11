import { NextResponse } from 'next/server';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';
const SAFE = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * The country, state and city lists behind every address form (GET /api/v1/geo/... on the API), passed through so
 * the browser fetches them from this site. Reference data, the same for everyone: no sign-in, cached for a day.
 */
export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!path.length || path.length > 5 || !path.every((p) => SAFE.test(p))) return NextResponse.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });
  const search = new URL(req.url).search;
  try {
    const r = await fetch(`${API_URL}/api/v1/geo/${path.join('/')}${search}`, { headers: { accept: 'application/json' }, next: { revalidate: 86400 } });
    return new NextResponse(await r.text(), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': r.ok ? 'public, max-age=86400, stale-while-revalidate=604800' : 'no-store' } });
  } catch {
    return NextResponse.json({ error: { code: 'unavailable', message: 'The list could not be loaded' } }, { status: 503 });
  }
}
