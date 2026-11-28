import { REQUEST_STATUSES } from '@crew/contracts';
import { ClientRedirect } from '@/components/client-redirect';

/** My Requests is part of Requests now (28 November 2026): old links and bookmarks open it there, with the same filter. */
export default async function MyRequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = (REQUEST_STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status : '';
  return <ClientRedirect to={status ? `/requests?status=${status}` : '/requests'} message="Opening Requests…" />;
}
