import { NextResponse } from 'next/server';
import { accessToken } from '@/lib/session';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';
const UUID = /^[0-9a-f-]{36}$/;

/** An email attachment: the API checks the person may download attachments of this account and fetches it from the mail server. */
export async function GET(_req: Request, { params }: { params: Promise<{ accountId: string; id: string; index: string }> }) {
  const { accountId, id, index } = await params;
  if (!UUID.test(accountId) || !UUID.test(id) || !/^\d{1,3}$/.test(index)) return new NextResponse('File not found', { status: 404 });
  const token = await accessToken();
  if (!token) return new NextResponse('Sign in again to download this file', { status: 401 });
  const res = await fetch(`${API_URL}/api/v1/mail/${accountId}/messages/${id}/attachments/${index}`, { headers: { authorization: `Bearer ${token}`, 'x-crew-client': 'web' }, cache: 'no-store' });
  if (!res.ok || !res.body) {
    const e = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return new NextResponse(e.error?.message ?? 'File not found', { status: res.status === 403 ? 403 : 404 });
  }
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const h of ['content-type', 'content-length', 'content-disposition']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new NextResponse(res.body, { headers });
}
