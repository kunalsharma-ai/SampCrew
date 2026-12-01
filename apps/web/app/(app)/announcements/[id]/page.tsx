import { Alert, Badge, Card, CardBody, buttonClass } from '@crew/ui';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { PostArticle } from '@/components/announcements/post';
import { load } from '@/lib/api';
import { dateTime } from '../../helpdesk/labels';
import type { Announcement } from '../../helpdesk/types';
import { LiveRefresh } from '../live-refresh';
import { AcknowledgeButton } from './acknowledge-button';

export const metadata: Metadata = { title: 'Announcement' };

/** One announcement as a full post. Opening it records that you have read it. */
export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await load<Announcement & { inAudience: boolean; canManage: boolean }>(`/announcements/${id}`);
  return (
    <>
      <LiveRefresh />
      <div className="mx-auto grid max-w-4xl gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline" href="/announcements"><ArrowLeft className="size-4" /> All announcements</Link>
          {a.canManage && (
            <div className="flex gap-2">
              {a.status !== 'archived' && !a.deletedAt && <Link className={buttonClass('ghost', 'sm')} href={`/announcements/manage/${a.id}/edit`}>Edit</Link>}
              <Link className={buttonClass('secondary', 'sm')} href={`/announcements/manage/${a.id}`}>Read receipts</Link>
            </div>
          )}
        </div>
        {a.status !== 'published' && <Alert tone="warning">{a.status === 'draft' ? 'Draft: only people who manage announcements can see it.' : a.status === 'scheduled' ? 'Scheduled: people see it once it is published.' : 'Archived: no longer on the feed.'}</Alert>}
        {a.priority === 'urgent' && <Alert tone="danger" title="Urgent">Please read this now.</Alert>}
        <PostArticle post={a} badges={<>{a.editedAt && <Badge>Edited {dateTime(a.editedAt)}</Badge>}<Badge>{a.audienceLabel}</Badge></>}>
          {a.requiresAck && a.inAudience && (
            a.acknowledgedAt
              ? <Alert tone="success">You acknowledged this on {dateTime(a.acknowledgedAt)}.</Alert>
              : (
                <Card>
                  <CardBody className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[0.8125rem]">{a.acknowledgedEarlierAt ? `HR changed this after you acknowledged it on ${dateTime(a.acknowledgedEarlierAt)}. Please read it again and confirm.` : 'HR has asked everyone to confirm they have read this.'}</span>
                    <AcknowledgeButton id={a.id} />
                  </CardBody>
                </Card>
              )
          )}
        </PostArticle>
      </div>
    </>
  );
}
