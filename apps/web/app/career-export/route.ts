import { apiDownload } from '@/lib/api';
import { passThrough } from '@/lib/crm-download';

const KEYS = ['q', 'stage', 'position', 'department', 'kind', 'assigned', 'crm', 'from', 'to'];

/** Career Enquiry applications as a CSV (the same filters as the list); the API checks the export permission. */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = new URLSearchParams();
  for (const k of KEYS) if (sp.get(k)) q.set(k, sp.get(k)!);
  q.set('limit', '500');
  return passThrough(await apiDownload(`/career-enquiry/applications/export.csv?${q}`), 'Export failed');
}
