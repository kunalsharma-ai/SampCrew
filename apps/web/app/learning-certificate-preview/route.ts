import { NextResponse } from 'next/server';
import { apiPostDownload } from '@/lib/api';

/**
 * A sample certificate in the design being edited, shown in the settings page's preview frame (the form posts the
 * design here with target set to the frame). Same-origin only; the API lets only the Super Workspace use it.
 */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host || new URL(origin).host !== host) return new NextResponse('Refused', { status: 403 });
  let design: unknown;
  try {
    design = JSON.parse(String((await req.formData()).get('design') ?? '{}'));
  } catch {
    return new NextResponse('The design could not be read', { status: 400 });
  }
  const res = await apiPostDownload('/learning/settings/certificate/preview.pdf', design);
  if (!res.ok || !res.body) {
    const e = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return new NextResponse(e.error?.message ?? 'Preview not available', { status: res.status === 403 ? 403 : 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  return new NextResponse(res.body, { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="certificate-preview.pdf"', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
}
