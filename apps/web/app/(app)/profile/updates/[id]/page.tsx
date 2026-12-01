import { Avatar, Badge, Card, CardHeader, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { photoUrl } from '@/lib/photo';
import type { ProfileUpdateDetail } from '@/lib/types';
import { STATUS } from '../status';
import { UpdateReview } from './decide-panel';

export const metadata: Metadata = { title: 'Profile update' };

const ACTION: Record<string, string> = {
  submitted: 'Submitted', updated: 'More changes added', resubmitted: 'Sent again with the information asked for', approved: 'Approved', partly_approved: 'Partly approved',
  rejected: 'Rejected', info_requested: 'Asked for more information', cancelled: 'Withdrawn', superseded: 'Replaced by a newer update',
};
const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(iso));

/**
 * One profile update: every change the employee sent in one request, old against new, with files and the photo.
 * HR Workspace and Super Workspace approve all, reject all, or decide change by change; the employee follows it here.
 */
export default async function ProfileUpdatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await load<ProfileUpdateDetail>(`/profile/updates/${id}`);
  const [statusLabel, tone] = STATUS[u.status] ?? [u.status, 'neutral'];
  const photoSrc = u.photo ? { old: u.photo.oldAvailable ? `/profile-update-photos/${u.id}?which=old` : null, new: u.photo.available ? `/profile-update-photos/${u.id}` : null } : undefined;
  const avatar = photoUrl({ id: u.employee.id, photoUpdatedAt: u.employee.photoUpdatedAt });
  return (
    <>
      <PageHeader
        eyebrow={u.mine ? <Link href="/profile" className="hover:underline">My profile</Link> : <Link href="/profile/updates" className="hover:underline">Profile updates</Link>}
        title={u.mine ? 'My profile changes' : `Profile changes: ${u.employee.name}`}
        description={`${u.sectionLabel} · ${u.counts.total} ${u.counts.total === 1 ? 'change' : 'changes'} · sent ${when(u.createdAt)}`}
        actions={<Badge tone={tone} dot>{statusLabel}</Badge>}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 content-start gap-6">
          <UpdateReview u={u} photoSrc={photoSrc} />
        </div>
        <div className="grid content-start gap-6">
          <Card className="p-5" data-testid="update-employee">
            <div className="flex items-center gap-3">
              <Avatar name={u.employee.name} size={48} src={avatar} />
              <div className="min-w-0">
                <div className="font-semibold">{u.employee.name}</div>
                <div className="text-xs text-fg-muted">{[u.employee.code, u.employee.department].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-bg-subtle p-2"><dt className="text-[0.6875rem] text-fg-subtle">Changes</dt><dd className="text-lg font-semibold tabular">{u.counts.total}</dd></div>
              <div className="rounded-lg bg-success-subtle p-2"><dt className="text-[0.6875rem] text-success">Approved</dt><dd className="text-lg font-semibold tabular text-success">{u.counts.approved}</dd></div>
              <div className="rounded-lg bg-danger-subtle p-2"><dt className="text-[0.6875rem] text-danger">Rejected</dt><dd className="text-lg font-semibold tabular text-danger">{u.counts.rejected}</dd></div>
            </dl>
            {!u.mine && <Link className="mt-4 inline-block text-xs font-medium text-accent hover:underline" href={`/profile/${u.employee.id}`}>Open the full profile</Link>}
          </Card>
          <Card className="content-start">
            <CardHeader title="History" />
            <ol className="grid gap-3 px-5 pb-5 text-sm" aria-label="Update history">
              {u.history.map((h, i) => (
                <li key={i} className="border-l-2 border-border pl-3">
                  <div className="font-medium">{ACTION[h.action] ?? h.action}</div>
                  <div className="text-xs text-fg-subtle">{when(h.at)}{h.by ? ` · ${h.by}` : ''}</div>
                  {h.remarks && <p className="mt-1 text-xs text-fg-muted">{h.remarks}</p>}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </>
  );
}
