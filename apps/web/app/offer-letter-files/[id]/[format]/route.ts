import { NextResponse } from 'next/server';
import { streamExport } from '@/lib/download';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An offer letter as PDF or Word, made by the API for the signed-in person (employees:create) and audited. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  if (!UUID.test(id) || !['pdf', 'docx'].includes(format)) return new NextResponse('Unknown letter', { status: 404 });
  return streamExport(`/offer-letters/${id}/file/${format}`);
}
