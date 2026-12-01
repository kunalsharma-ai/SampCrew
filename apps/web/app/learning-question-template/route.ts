import { NextResponse } from 'next/server';
import { apiDownload } from '@/lib/api';

/** The Excel template for questionnaires, with one example of each kind of question. */
export async function GET() {
  const res = await apiDownload('/learning/questions/template.xlsx');
  if (!res.ok || !res.body) return new NextResponse('Template not available', { status: res.status === 403 ? 403 : 400 });
  return new NextResponse(res.body, { headers: { 'content-type': res.headers.get('content-type') ?? 'application/octet-stream', 'content-disposition': res.headers.get('content-disposition') ?? 'attachment; filename="questionnaire-template.xlsx"', 'cache-control': 'private, no-store' } });
}
