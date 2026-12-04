import type { MailboxSummary, MailFolderView, MailMessageSummary } from '@crew/contracts';
import { EmptyState, PageHeader } from '@crew/ui';
import { Mail } from 'lucide-react';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import { MailView } from './mail-view';

export const metadata: Metadata = { title: 'Email' };

/**
 * The Email page (3 December 2026): the email accounts a person was given in Communication Settings, with exactly
 * the actions their permissions allow. Read-Only people see no buttons that would change anything (and the API refuses
 * them anyway).
 */
export default async function MailPage({ searchParams }: { searchParams: Promise<{ account?: string; folder?: string; q?: string; unread?: string }> }) {
  const sp = await searchParams;
  const boxes = await load<MailboxSummary[]>('/mail/mailboxes');
  if (!boxes.length) {
    return (
      <>
        <PageHeader title="Email" />
        <EmptyState icon={<Mail className="size-6" aria-hidden />} title="No email accounts for you yet" description="Your HR Workspace or Super Workspace gives access to shared and personal email accounts under Communication Settings." />
      </>
    );
  }
  const box = boxes.find((b) => b.id === sp.account) ?? boxes[0]!;
  const folderPath = sp.folder ?? (box.permissions.includes('view_inbox') ? 'INBOX' : 'Sent');
  const folders = await load<MailFolderView[]>(`/mail/${box.id}/folders`);
  const qs = new URLSearchParams({ folder: folderPath, ...(sp.q ? { q: sp.q } : {}), ...(sp.unread === 'true' ? { unread: 'true' } : {}) });
  const list = (await loadOptional<{ messages: MailMessageSummary[]; next: string | null; folder: string }>(`/mail/${box.id}/messages?${qs.toString()}`)) ?? { messages: [], next: null, folder: folderPath, refused: true };
  return (
    <>
      <PageHeader title="Email" description="The email accounts you were given. What you can do in each one follows your permissions for it." />
      <MailView key={`${box.id}:${folderPath}:${sp.q ?? ''}:${sp.unread ?? ''}`} boxes={boxes} box={box} folders={folders} folder={folderPath} initial={list} q={sp.q ?? ''} unread={sp.unread === 'true'} />
    </>
  );
}
