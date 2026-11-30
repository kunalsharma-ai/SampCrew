import { apiDownload } from '@/lib/api';
import { passThrough } from '@/lib/crm-download';

const UUID = /^[0-9a-f-]{36}$/;

/** A CV or document of a Career Enquiry application: `?inline=1` previews it in the browser, otherwise it downloads. */
export async function GET(req: Request, { params }: { params: Promise<{ appId: string; fileId: string }> }) {
  const { appId, fileId } = await params;
  if (!UUID.test(appId) || !UUID.test(fileId)) return new Response('File not found', { status: 404 });
  const inline = new URL(req.url).searchParams.get('inline') === '1';
  return passThrough(await apiDownload(`/career-enquiry/applications/${appId}/files/${fileId}${inline ? '?inline=1' : ''}`));
}
