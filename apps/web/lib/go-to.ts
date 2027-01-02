import { NextResponse } from 'next/server';

/**
 * Sends the browser on to a page of SampCrew, for route handlers. Behind a proxy, `req.url` there is the address inside the
 * server (https://localhost:3000), which a browser cannot open. So the answer names the page only, and the browser stays at
 * the address it came to. The middleware needs none of this: Next.js does the same there by itself.
 */
export function goTo(path: string, status: 303 | 307 = 303): NextResponse {
  if (!/^\/(?![/\\])/.test(path)) throw new Error('Only a page of SampCrew itself');
  return new NextResponse(null, { status, headers: { location: path } });
}
