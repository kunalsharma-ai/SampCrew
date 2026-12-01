import { NextResponse } from 'next/server';
import { ApiError, apiForm } from '@/lib/api';

/**
 * Reads a questionnaire file (Word, PDF, Excel, CSV or text) into questions for the author to check. A route rather
 * than a server action because files can be larger than the server action limit. Same-origin requests only; the file
 * is not kept.
 */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (!origin || !host || new URL(origin).host !== host) return NextResponse.json({ ok: false, message: 'Upload refused' }, { status: 403 });
  const marks = Number(new URL(req.url).searchParams.get('defaultMarks') ?? '1');
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, message: 'The file did not arrive. Try again.' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) return NextResponse.json({ ok: false, message: 'Choose a file' }, { status: 400 });
  const out = new FormData();
  out.append('file', file, file.name);
  try {
    const data = await apiForm(`/learning/questions/import-file?defaultMarks=${Number.isFinite(marks) && marks > 0 ? Math.min(100, marks) : 1}`, out);
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    if (e instanceof ApiError) return NextResponse.json({ ok: false, message: e.status === 401 ? 'Sign in again' : e.message }, { status: e.status });
    throw e;
  }
}
