import { NextResponse } from 'next/server';
import { apiDownload } from '@/lib/api';

const KEYS = ['from', 'to', 'tenantId', 'level', 'feature', 'status'];

/** Help & Support analytics as a CSV file (the same filters as the Analytics tab), streamed from the API. */
export async function GET(req: Request) {
  const src = new URL(req.url).searchParams;
  const p = new URLSearchParams([...KEYS.flatMap((k) => (src.get(k) ? [[k, src.get(k)!.slice(0, 80)] as [string, string]] : [])), ['format', 'csv']]);
  const res = await apiDownload(`/platform/help/manage/analytics?${p}`);
  if (!res.ok || !res.body) return new NextResponse(res.status === 401 ? 'Sign in again to export' : 'Export failed', { status: res.status === 401 ? 401 : 400 });
  return new NextResponse(res.body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': res.headers.get('content-disposition') ?? 'attachment; filename="help-analytics.csv"',
      'cache-control': 'private, no-store',
    },
  });
}
