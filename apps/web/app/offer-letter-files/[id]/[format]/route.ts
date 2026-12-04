import { NextResponse } from 'next/server';
import { streamExport } from '@/lib/download';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An offer letter as PDF or Word, made by the API for the signed-in person (employees:create) and audited. ?inline=1
 * shows the PDF in the page (the preview); "template" as the format shows a template filled with sample details.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; format: string }> }) {
  const { id, format } = await params;
  if (!UUID.test(id) || !['pdf', 'docx', 'template'].includes(format)) return new NextResponse('Unknown letter', { status: 404 });
  if (format === 'template') return streamExport(`/offer-letters/templates/${id}/preview`);
  const inline = new URL(req.url).searchParams.get('inline') === '1' && format === 'pdf';
  return streamExport(`/offer-letters/${id}/file/${format}${inline ? '?inline=1' : ''}`);
}
