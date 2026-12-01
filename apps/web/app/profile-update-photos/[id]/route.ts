import { NextResponse } from 'next/server';
import { apiDownload } from '@/lib/api';

/**
 * The photo in a profile update, streamed with the viewer's own session (the API checks they are the employee or may
 * review their profile). `draft` is the new photo in the signed-in employee's own unsent changes; otherwise the id is a
 * profile update and ?which=old shows the photo on record beside the new one while HR reviews.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const which = new URL(req.url).searchParams.get('which') === 'old' ? 'old' : 'new';
  if (id !== 'draft' && !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('Not found', { status: 404 });
  const res = await apiDownload(id === 'draft' ? '/profile/me/draft/photo' : `/profile/updates/${id}/photo?which=${which}`);
  if (!res.ok || !res.body) return new NextResponse('Not found', { status: res.status === 401 ? 401 : 404 });
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const h of ['content-type', 'content-length']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new NextResponse(res.body, { headers });
}
