import type { StudioLogRow } from '@crew/contracts';
import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import { MyEmails } from './my-emails';

export const metadata: Metadata = { title: 'My emails' };

/** Every person's own emails from SampCrew with their real status, and the optional emails they receive. */
export default async function MyEmailsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const sp = await searchParams;
  const prefs = await loadOptional<{ email: string | null; categories: { category: string; optional: number; subscribed: boolean }[] }>('/email-studio/mine/preferences');
  if (!prefs) {
    return (
      <>
        <PageHeader title="My emails" />
        <Alert tone="info">Email Studio is not switched on for your workspace.</Alert>
      </>
    );
  }
  const page = Math.max(1, Number(sp.page) || 1);
  const history = await load<{ rows: StudioLogRow[]; total: number; page: number; pages: number }>(`/email-studio/mine/history?limit=50&page=${page}`);
  return (
    <>
      <PageHeader title="My emails" description={`Emails SampCrew sent${prefs.email ? ` to ${prefs.email}` : ' you'} in the last 30 days, and which optional emails you get.`} />
      <MyEmails history={history} prefs={prefs.categories} />
    </>
  );
}
