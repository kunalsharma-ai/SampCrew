import type { HelpCategoryView, HelpQueryDetail } from '@crew/contracts';
import { HelpQueryDetailView } from '@crew/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ConsoleHelp } from '@/components/help-centre';
import { ApiError, api, load } from '@/lib/api';

export const metadata: Metadata = { title: 'Help query' };

export default async function HelpQueryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  // SampCrew Support's own questions first; any other company's question opens read-only (audited oversight).
  const d = await api<HelpQueryDetail>(`/platform/help/queries/${id}`).catch(async (e) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return load<HelpQueryDetail>(`/platform/help/queries/${id}/view`).catch((x) => { if (x instanceof ApiError && x.status === 404) notFound(); throw x; });
    if (e instanceof ApiError && e.status === 401) return load<HelpQueryDetail>(`/platform/help/queries/${id}`);
    throw e;
  });
  const manage = await load<{ categories: HelpCategoryView[] }>('/platform/help/manage').catch(() => null);
  const categories = manage?.categories.filter((c) => !c.audiences.includes('public') || c.audiences.length > 1).map((c) => ({ id: c.id, title: c.parentId ? `· ${c.name}` : c.name }));
  // Console replies carry no attachments (files arrive from the companies' side).
  return <ConsoleHelp><HelpQueryDetailView d={d} mode="console" settings={{ attachments: false }} categories={categories} /></ConsoleHelp>;
}
