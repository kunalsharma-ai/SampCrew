import type { HelpOrgArticleRow, HelpOrgSettings } from '@crew/contracts';
import { Alert } from '@crew/ui';
import type { Metadata } from 'next';
import { ApiError, api } from '@/lib/api';
import { WebHelp } from '../help-centre';
import { CompanyHelpManager, type OrgEditor } from './manager';

export const metadata: Metadata = { title: 'Company help content' };

type Home = { settings: HelpOrgSettings; articles: HelpOrgArticleRow[]; categories: { id: string; key: string; name: string; parentId: string | null }[] };

export default async function CompanyHelpPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const sp = await searchParams;
  let home: Home;
  try {
    home = await api<Home>('/help/manage');
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404))
      return <Alert tone="info">Company help content is written by the Super Workspace, once SampCrew switches it on for your company. {e.message}</Alert>;
    throw e;
  }
  const edit = sp.edit && /^[0-9a-f-]{36}$/.test(sp.edit) ? await api<OrgEditor>(`/help/manage/articles/${sp.edit}`).catch(() => null) : null;
  return (
    <WebHelp>
      <CompanyHelpManager home={home} editing={edit} />
    </WebHelp>
  );
}
