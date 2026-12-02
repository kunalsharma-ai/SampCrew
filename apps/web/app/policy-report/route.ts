import { NextResponse } from 'next/server';
import { streamExport } from '@/lib/download';

const KEYS = ['hrWorkspaceId', 'level', 'departmentId', 'designationId', 'employeeId', 'policyId', 'category', 'policyStatus', 'status', 'from', 'to', 'q'];

/** The HR policy compliance report as Excel or PDF, built by the API with the filters on screen (audited). */
export async function GET(req: Request) {
  const src = new URL(req.url).searchParams;
  const format = src.get('format');
  if (format !== 'xlsx' && format !== 'pdf') return new NextResponse('Unknown format', { status: 404 });
  const qs = new URLSearchParams({ format });
  for (const k of KEYS) {
    const v = src.get(k);
    if (v) qs.set(k, v.slice(0, 80));
  }
  return streamExport(`/hr-policies/report?${qs}`);
}
