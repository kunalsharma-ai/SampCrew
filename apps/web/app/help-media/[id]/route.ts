import { NextResponse } from 'next/server';
import { apiRaw } from '@/lib/api';

/** Pictures in help articles: streamed from the API (public help media, unguessable ids, images only). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Not found', { status: 404 });
  const file = await apiRaw(`/api/v1/public/help/media/${id}`);
  if (!file.ok || !file.body) return new NextResponse('Not found', { status: 404 });
  const headers = new Headers({ 'x-content-type-options': 'nosniff', 'cache-control': file.headers.get('cache-control') ?? 'public, max-age=3600' });
  for (const h of ['content-type', 'content-length']) {
    const v = file.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new NextResponse(file.body, { headers });
}
