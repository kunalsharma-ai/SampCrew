import { NextResponse } from 'next/server';
import { streamExport } from '@/lib/download';

/** An HR policy attachment (PDF, DOCX ...): the API checks the person may see the policy, the file streams through here. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('File not found', { status: 404 });
  return streamExport(`/hr-policies/files/${id}`);
}
