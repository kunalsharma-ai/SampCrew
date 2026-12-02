'use client';
import { ORG_NODE_LABEL, ORG_NODE_STYLE, type OrgNodeView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, MoveRight, Pencil, Plus, Trash2, User } from 'lucide-react';
import { RoleTags, TAG_ICONS, TONE_CLASS } from '@/components/role-tags';
import { photoUrl } from '@/lib/photo';

/** Accent colour of each tone, for glows and the --oh-c variable. */
export const TONE_HEX: Record<string, string> = {
  gold: '#f59e0b', royal: '#c026d3', violet: '#7c3aed', indigo: '#4f46e5', rose: '#e11d48', sky: '#0284c7', teal: '#0d9488', emerald: '#059669', amber: '#ea580c', slate: '#64748b',
};

const LEADERS = new Set(['founder', 'ceo', 'director']);
const initials = (n: string) => n.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export interface CardActions {
  onOpen: (n: OrgNodeView) => void;
  onToggle: (id: string) => void;
  onAdd?: (parent: OrgNodeView) => void;
  onEdit?: (n: OrgNodeView) => void;
  onMove?: (n: OrgNodeView) => void;
  onShift?: (n: OrgNodeView, by: -1 | 1) => void;
  onRemove?: (n: OrgNodeView) => void;
}

/** One box of the tree: a leader, a department, a manager or an employee, in its colour, with photo and role tags. */
export function NodeCard({ n, depth, collapsed, kids, found, mine, actions, first, last }: {
  n: OrgNodeView; depth: number; collapsed: boolean; kids: number; found: boolean; mine: boolean; actions: CardActions; first: boolean; last: boolean;
}) {
  const tone = TONE_CLASS[n.tone] ?? TONE_CLASS.slate!;
  const Icon = TAG_ICONS[ORG_NODE_STYLE[n.kind].icon] ?? User;
  const leader = LEADERS.has(n.kind);
  const dept = n.kind === 'department';
  const src = n.person ? photoUrl({ id: n.person.employeeId, photoUpdatedAt: n.person.photoUpdatedAt }) : null;
  const style = { '--oh-c': TONE_HEX[n.tone] ?? TONE_HEX.slate, '--oh-delay': `${Math.min(depth, 8) * 110}ms` } as React.CSSProperties;
  const editing = Boolean(actions.onEdit);

  return (
    <div
      id={`oh-${n.id}`}
      style={style}
      data-testid="oh-node"
      data-kind={n.kind}
      data-name={n.name}
      className={cn('oh-card group/card relative', leader ? 'oh-leader' : 'oh-rise', found && 'oh-found', 'rounded-2xl')}
    >
      {mine && <span className="absolute -top-2.5 left-1/2 z-10 -translate-x-1/2 rounded-full bg-accent px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide text-accent-fg shadow">You</span>}
      <button
        type="button"
        onClick={() => actions.onOpen(n)}
        className={cn(
          'relative block w-[13.5rem] overflow-hidden rounded-2xl border text-left shadow-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-accent',
          dept ? cn('border-transparent bg-gradient-to-br text-white', tone.pill) : 'border-border bg-surface-raised',
          leader && 'w-[15rem] border-transparent ring-2', leader && tone.ring,
        )}
        aria-label={`${n.name}${n.title ? `, ${n.title}` : ''}`}
      >
        {!dept && <span aria-hidden className={cn('absolute inset-x-0 top-0 h-14 bg-gradient-to-r opacity-95', tone.pill)} />}
        {!dept && <span aria-hidden className="absolute inset-x-0 top-0 h-14 bg-[radial-gradient(circle_at_20%_0%,rgba(255,255,255,0.35),transparent_60%)]" />}
        <div className={cn('relative flex flex-col items-center px-3 pb-3 text-center', dept ? 'pt-4' : 'pt-5')}>
          {dept ? (
            <span className="grid size-12 place-items-center rounded-2xl bg-white/20 shadow-inner ring-1 ring-white/40"><Icon className="size-6" aria-hidden /></span>
          ) : (
            <span className="relative">
              {src ? <img src={src} alt="" className={cn('rounded-full object-cover ring-4 ring-surface-raised', leader ? 'size-16' : 'size-14')} /> : (
                <span className={cn('grid place-items-center rounded-full bg-gradient-to-br font-bold text-white ring-4 ring-surface-raised', tone.pill, leader ? 'size-16 text-lg' : 'size-14 text-base')} aria-hidden>{initials(n.name)}</span>
              )}
              <span className={cn('absolute -bottom-1 -right-1 grid size-6 place-items-center rounded-full bg-gradient-to-br text-white shadow ring-2 ring-surface-raised', tone.pill)} title={ORG_NODE_LABEL[n.kind]}>
                <Icon className="size-3.5" aria-hidden />
              </span>
            </span>
          )}
          <div className={cn('mt-2 line-clamp-2 font-semibold leading-tight', leader ? 'text-[0.9375rem]' : 'text-sm')}>{n.name}</div>
          {n.title && <div className={cn('mt-0.5 line-clamp-2 text-xs', dept ? 'text-white/85' : 'text-fg-muted')}>{n.title}</div>}
          {dept && <div className="mt-1.5 rounded-full bg-white/20 px-2 py-0.5 text-[0.6875rem] font-semibold">{n.descendants} {n.descendants === 1 ? 'person' : 'people'}</div>}
          {!dept && n.person?.department && <div className={cn('mt-1.5 rounded-full bg-gradient-to-r px-2 py-0.5 text-[0.625rem] font-semibold text-fg-muted', tone.soft)}>{n.person.department}</div>}
          {n.person?.roleTags.length ? <RoleTags tags={n.person.roleTags} size="xs" max={2} className="mt-2 justify-center" /> : null}
        </div>
      </button>
      {kids > 0 && (
        <button
          type="button"
          onClick={() => actions.onToggle(n.id)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Show the ${n.descendants} under ${n.name}` : `Hide the people under ${n.name}`}
          data-testid="oh-toggle"
          className={cn('absolute -bottom-3 left-1/2 z-10 flex h-6 min-w-6 -translate-x-1/2 items-center justify-center gap-0.5 rounded-full border border-border bg-surface-raised px-1.5 text-[0.6875rem] font-semibold text-fg-muted shadow-sm hover:text-accent')}
        >
          {collapsed ? <>{n.descendants}<ChevronDown className="size-3.5" aria-hidden /></> : <ChevronUp className="size-3.5" aria-hidden />}
        </button>
      )}
      {editing && (
        <div className="pointer-events-none absolute -top-3 right-1 z-20 flex gap-0.5 rounded-full border border-border bg-surface-raised p-0.5 opacity-0 shadow-md transition-opacity group-focus-within/card:pointer-events-auto group-focus-within/card:opacity-100 group-hover/card:pointer-events-auto group-hover/card:opacity-100">
          <IconButton label={`Add under ${n.name}`} onClick={() => actions.onAdd?.(n)} testId="oh-add-under"><Plus className="size-3.5" /></IconButton>
          <IconButton label={`Edit ${n.name}`} onClick={() => actions.onEdit?.(n)} testId="oh-edit"><Pencil className="size-3.5" /></IconButton>
          {!first && <IconButton label={`Move ${n.name} left`} onClick={() => actions.onShift?.(n, -1)}><ArrowLeft className="size-3.5" /></IconButton>}
          {!last && <IconButton label={`Move ${n.name} right`} onClick={() => actions.onShift?.(n, 1)}><ArrowRight className="size-3.5" /></IconButton>}
          <IconButton label={`Move ${n.name} under another box`} onClick={() => actions.onMove?.(n)} testId="oh-move"><MoveRight className="size-3.5" /></IconButton>
          <IconButton label={`Remove ${n.name}`} onClick={() => actions.onRemove?.(n)} danger testId="oh-remove"><Trash2 className="size-3.5" /></IconButton>
        </div>
      )}
    </div>
  );
}

function IconButton({ label, onClick, children, danger, testId }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean; testId?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} data-testid={testId} className={cn('grid size-6 place-items-center rounded-full text-fg-muted hover:bg-bg-subtle', danger ? 'hover:text-danger' : 'hover:text-accent')}>
      {children}
    </button>
  );
}
