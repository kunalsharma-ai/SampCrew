import { NextResponse } from 'next/server';
import { apiDownload } from '@/lib/api';

const KEYS = ['from', 'to', 'departmentId', 'employeeId', 'category', 'status', 'paymentStatus', 'format'];

/** Streams the salary report as Excel or PDF from the API (which checks the Reports and Export switches and audits it). */
export async function GET(req: Request) {
  const src = new URL(req.url).searchParams;
  const q = new URLSearchParams();
  for (const k of KEYS) {
    const v = src.get(k);
    if (v) q.set(k, v.slice(0, 60));
  }
  const res = await apiDownload(`/salary/reports/export?${q.toString()}`);
  if (!res.ok || !res.body) {
    const e = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return new NextResponse(e.error?.message ?? 'Not available', { status: res.status === 401 ? 401 : res.status === 403 ? 403 : 400 });
  }
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const h of ['content-type', 'content-disposition']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new NextResponse(res.body, { headers });
}
