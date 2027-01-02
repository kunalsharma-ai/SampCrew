import type { NextRequest } from 'next/server';
import { finishSampledge, sampledgeFailed } from '@/lib/sampledge';

/** The identity server sends the browser back here. The API checks the code, the state and that it is the same browser. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const [code, state] = [q.get('code'), q.get('state')];
  if (!code || !state) return sampledgeFailed(req.nextUrl.origin, 'The sign-in with your Sampledge account was not finished. Start again.');
  return finishSampledge(req.nextUrl.origin, code, state);
}
