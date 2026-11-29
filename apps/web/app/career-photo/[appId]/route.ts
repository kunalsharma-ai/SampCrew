import { apiDownload } from '@/lib/api';
import { passThrough } from '@/lib/crm-download';

/** The candidate's photo on a Career Enquiry application, when the website sent one. */
export async function GET(_req: Request, { params }: { params: Promise<{ appId: string }> }) {
  const { appId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(appId)) return new Response('Photo not found', { status: 404 });
  return passThrough(await apiDownload(`/career-enquiry/applications/${appId}/photo`), 'Photo not found');
}
