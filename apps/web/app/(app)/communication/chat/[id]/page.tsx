import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Department, Me } from '@/lib/types';
import { CommTabs } from '../../comm-tabs';
import type { ConversationDetail, ConversationList } from '../../types';
import { ChatMovedBanner } from '@/components/sam-connect';
import type { SamConnectStatusView } from '@crew/contracts';
import { ChatApp } from '../chat-app';
import { DeleteRecordButton } from '@/components/delete-record-button';

export const metadata: Metadata = { title: 'Chat' };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await load<Me>('/me');
  const isHr = can(me, 'helpdesk:manage');
  const [detail, list, departments] = await Promise.all([
    load<ConversationDetail>(`/communication/conversations/${id}?limit=100`),
    load<ConversationList>('/communication/conversations'),
    isHr ? loadOptional<Department[]>('/org/departments') : Promise.resolve(null),
  ]);
  // The Super Workspace's SampCrew Support conversations show as a pinned entry in the chat list.
  const support = me.levels?.super ? await loadOptional<{ unread: number; allowed: boolean }>('/support/unread') : null;
  // Chat moved to Sam Connect (23 December 2026): the old conversations stay here to read.
  const sam = await loadOptional<SamConnectStatusView>('/sam-connect/status');
  const readOnly = Boolean(sam?.on && sam.chatReadOnly);
  return (
    <>
      <PageHeader title="Communication" description="Chat one to one, in groups and departments, and with the HR team. Every message shows who sent it, their level and workspace." actions={isHr ? <DeleteRecordButton kind="chat-conversation" id={id} name={detail.conversation?.title ?? undefined} after="/communication/chat" label="Delete conversation" /> : undefined} />
      <CommTabs active="chat" isHr={isHr} unread={list.unread} superWs={!!me.levels?.super} supportUnread={support?.unread} />
      {readOnly && <ChatMovedBanner />}
      <ChatApp list={list.items} detail={detail} isHr={isHr} departments={(departments ?? []).map((d) => ({ id: d.id, name: d.name }))} startNew={false} me={me.membership.id} support={support?.allowed ? { unread: support.unread } : null} readOnly={readOnly} />
    </>
  );
}
