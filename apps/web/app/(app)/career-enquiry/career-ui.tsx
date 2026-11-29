import { Badge, PageHeader } from '@crew/ui';
import type { ReactNode } from 'react';
import { SubNav } from '@/components/sub-nav';
import { Initials } from './career-art';
import type { CareerContext } from './career-types';

const SECTIONS = [
  { href: '/career-enquiry', label: 'Dashboard' },
  { href: '/career-enquiry/applications', label: 'Applications' },
  { href: '/career-enquiry/applications?view=board', label: 'Pipeline board' },
  { href: '/career-enquiry/interviews', label: 'Interviews' },
];

/** The Career Enquiry page frame: where the person works, the sections as tabs, then the page. */
export function CareerShell({ ctx, current, title, description, actions, children }: {
  ctx: CareerContext; current: string; title: string; description?: string; actions?: ReactNode; children: ReactNode;
}) {
  const items = [...SECTIONS, ...(ctx.canConfigure ? [{ href: '/settings/career-integration', label: 'Career Integration' }] : [])];
  const where = ctx.level === 'super' ? 'Super Workspace · every HR Workspace' : ctx.workspaces.map((w) => w.name).join(', ');
  return (
    <>
      <PageHeader eyebrow={`Career Enquiry · ${where}`} title={title} description={description} actions={actions} />
      <SubNav label="Career Enquiry sections" items={items} current={current} />
      {children}
    </>
  );
}

const KIND_TONE: Record<string, 'info' | 'success' | 'danger' | 'warning' | 'neutral'> = { open: 'info', won: 'success', lost: 'danger', paused: 'warning' };
export const KIND_BAR: Record<string, string> = { open: 'from-indigo-400 to-indigo-600', won: 'from-emerald-400 to-emerald-600', lost: 'from-rose-400 to-rose-600', paused: 'from-amber-300 to-amber-500' };

export function StageBadge({ label, kind }: { label: string; kind: string }) {
  return <Badge tone={KIND_TONE[kind] ?? 'neutral'} dot>{label}</Badge>;
}

export function CandidateFace({ id, name, hasPhoto, size = 40 }: { id: string; name: string; hasPhoto: boolean; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (hasPhoto) return <img src={`/career-photo/${id}`} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover ring-2 ring-white" style={{ width: size, height: size }} />;
  return <Initials name={name} size={size} />;
}

export const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const day = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export function ago(d: string | null | undefined) {
  if (!d) return '—';
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days} day${days === 1 ? '' : 's'} ago` : day(d);
}
/** A phone number as a tel: link target (digits and a leading +). */
export const telOf = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
