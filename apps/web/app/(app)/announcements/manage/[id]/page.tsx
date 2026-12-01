import { Alert, Badge, Card, CardHeader, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { PostArticle } from '@/components/announcements/post';
import { load } from '@/lib/api';
import { ANN_PRIORITY_LABEL, ANN_PRIORITY_TONE, ANN_STATUS_LABEL, ANN_STATUS_TONE, dateTime } from '../../../helpdesk/labels';
import type { Announcement } from '../../../helpdesk/types';
import { ReceiptActions } from './receipt-actions';

export const metadata: Metadata = { title: 'Read receipts' };

const EMAIL_LABEL = { queued: 'On the way', sent: 'Sent', failed: 'Failed', not_sent: 'Email not set up' } as const;
const EMAIL_TONE = { queued: 'info', sent: 'success', failed: 'danger', not_sent: 'warning' } as const;

interface Detail extends Announcement {
  people: {
    employeeId: string | null; membershipId: string; name: string; departmentName: string | null; readAt: string | null; acknowledgedAt: string | null; acknowledgedEarlierAt: string | null;
    email: { status: 'queued' | 'sent' | 'failed' | 'not_sent'; version: number; error: string | null; sentAt: string | null } | null;
  }[];
  remindedAt: string | null;
  canRemind: boolean;
  canEmail: boolean;
  emailCounts: { queued: number; sent: number; failed: number; not_sent: number };
}

/** One announcement for HR: who it reaches, who has read and acknowledged it, and what can be done next. */
export default async function ReceiptsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const a = await load<Detail>(`/announcements/manage/${id}`);
  const read = a.people.filter((p) => p.readAt).length;
  const acked = a.people.filter((p) => p.acknowledgedAt).length;
  const when = a.status === 'scheduled' && a.publishAt ? `goes out ${dateTime(a.publishAt)}` : a.publishedAt ? `published ${dateTime(a.publishedAt)}` : ANN_STATUS_LABEL[a.status].toLowerCase();
  return (
    <>
      <PageHeader eyebrow="Announcement" title={a.title} description={`${a.audienceLabel} · ${when}`}
        actions={<Link className="text-sm font-medium text-accent hover:underline" href="/announcements/manage">All announcements</Link>} />
      <div className="grid gap-6">
        {saved && <Alert tone={saved.startsWith('The draft is saved but not published') ? 'danger' : 'success'}>{saved}</Alert>}
        {a.deletedAt && <Alert tone="warning">Deleted {dateTime(a.deletedAt)}. It is off every feed; the read receipts below are kept.</Alert>}
        <ReceiptActions a={a} />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Audience" value={a.people.length} hint="People it is addressed to now" />
          <Stat label="Read" value={read} />
          {a.requiresAck && <Stat label="Acknowledged" value={acked} hint={`${a.people.length - acked} still to acknowledge`} />}
          {(a.sendEmail || a.emailedAt) && <Stat label="Emailed" value={a.emailCounts.sent} hint={`${a.emailCounts.queued} on the way · ${a.emailCounts.failed + a.emailCounts.not_sent} not delivered`} />}
          <Stat label="Version" value={a.version} hint={a.editedAt ? `Edited ${dateTime(a.editedAt)}${a.editedByName ? ` by ${a.editedByName}` : ''}` : 'Not edited'} />
        </div>
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-1.5"><Badge tone={ANN_STATUS_TONE[a.status]}>{ANN_STATUS_LABEL[a.status]}</Badge>{a.priority !== 'normal' && <Badge tone={ANN_PRIORITY_TONE[a.priority]}>{ANN_PRIORITY_LABEL[a.priority]}</Badge>}{a.sendEmail && <Badge tone="info">Also emailed</Badge>}</div>
          <PostArticle post={a} />
        </div>
        <Card>
          <CardHeader title="People" />
          <Table>
            <THead><tr><TH>Name</TH><TH>Department</TH><TH>Read</TH>{a.requiresAck && <TH>Acknowledged</TH>}{(a.sendEmail || a.emailedAt) && <TH>Email</TH>}</tr></THead>
            <TBody>
              {a.people.map((p) => (
                <TR key={p.membershipId}>
                  <TD>{p.name}</TD>
                  <TD className="text-fg-muted">{p.departmentName ?? '–'}</TD>
                  <TD>{p.readAt ? dateTime(p.readAt) : <Badge>Not yet</Badge>}</TD>
                  {a.requiresAck && <TD>{p.acknowledgedAt ? dateTime(p.acknowledgedAt) : p.acknowledgedEarlierAt ? <Badge tone="warning">Earlier version only</Badge> : <Badge tone="warning">Not yet</Badge>}</TD>}
                  {(a.sendEmail || a.emailedAt) && (
                    <TD>{!p.email ? <Badge>Not emailed</Badge> : <span title={p.email.error ?? undefined}><Badge tone={EMAIL_TONE[p.email.status]}>{EMAIL_LABEL[p.email.status]}</Badge>{p.email.version < a.version && <span className="ml-1 text-xs text-fg-muted">v{p.email.version}</span>}</span>}</TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      </div>
    </>
  );
}
