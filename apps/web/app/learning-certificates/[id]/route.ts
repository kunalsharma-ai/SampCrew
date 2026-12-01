import { NextResponse } from 'next/server';
import { apiDownload } from '@/lib/api';

/**
 * A learning certificate as a PDF, in the company's own design. Without ?for=learner it is the signed-in person's own
 * certificate; with it, HR or the Super Workspace download a learner's (the API checks they may report on them).
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Certificate not found', { status: 404 });
  const forLearner = new URL(req.url).searchParams.get('for') === 'learner';
  const res = await apiDownload(forLearner ? `/learning/enrolments/${id}/certificate.pdf` : `/learning/my/${id}/certificate.pdf`);
  if (!res.ok || !res.body) {
    const e = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    return new NextResponse(e.error?.message ?? 'Certificate not available', { status: [401, 403, 404, 409].includes(res.status) ? res.status : 400 });
  }
  const headers = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
  for (const h of ['content-type', 'content-disposition', 'content-length']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  // ?view=1 shows it in the page (the certificate page embeds it); otherwise it downloads.
  if (new URL(req.url).searchParams.get('view') === '1') headers.set('content-disposition', (headers.get('content-disposition') ?? 'attachment').replace(/^attachment/, 'inline'));
  return new NextResponse(res.body, { headers });
}
