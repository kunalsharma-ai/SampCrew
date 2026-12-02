'use client';
import { Badge, cn, Dialog, Input } from '@crew/ui';
import { ArrowRight, Check, Download, Eye, FileText, ImageIcon, X } from 'lucide-react';
import { useState } from 'react';
import type { ProfileChange, ProfileFileRef } from '@/lib/types';

/**
 * Profile changes as HR and the employee read them (1 December 2026, Kunal): every change in an update, grouped by
 * section, with the value on record beside the new one. Uploaded files show as previews (images inline, PDFs in a
 * viewer) and a new photo shows beside the current one. In decision mode each change has its own Approve / Reject.
 */

export type FieldDecision = { decision: 'approve' | 'reject'; reason: string };

const isImage = (f: ProfileFileRef) => !!f.contentType?.startsWith('image/');
const isPdf = (f: ProfileFileRef) => f.contentType === 'application/pdf';

/** A file attached to a change: a thumbnail for images, an icon for others, and a preview that opens in place. */
export function FilePreview({ file, tone }: { file: ProfileFileRef; tone: 'old' | 'new' }) {
  const [open, setOpen] = useState(false);
  const canPreview = isImage(file) || isPdf(file);
  return (
    <>
      <button
        type="button"
        onClick={() => (canPreview ? setOpen(true) : window.open(`/files/${file.id}`, '_blank'))}
        className={cn('group mt-1.5 flex w-full max-w-[15rem] items-center gap-2.5 rounded-lg border p-1.5 pr-2.5 text-left transition-colors hover:border-accent', tone === 'new' ? 'border-accent/30 bg-accent-subtle/40' : 'border-border bg-bg-subtle')}
        data-testid="change-file"
        aria-label={`Preview ${file.name}`}
      >
        {isImage(file) ? (
          <img src={`/document-preview/${file.id}`} alt="" className="size-11 shrink-0 rounded-md object-cover" />
        ) : (
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-md', isPdf(file) ? 'bg-danger-subtle text-danger' : 'bg-bg-subtle text-fg-muted')}><FileText className="size-5" aria-hidden /></span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium text-fg">{file.fileName ?? file.name}</span>
          <span className="flex items-center gap-1 text-[0.6875rem] text-accent"><Eye className="size-3" aria-hidden />{canPreview ? 'Preview' : 'Download'}</span>
        </span>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} size="xl" title={file.name} description="The file as the employee uploaded it."
        footer={<a className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline" href={`/files/${file.id}`}><Download className="size-4" aria-hidden />Download</a>}>
        {open && (isImage(file)
          ? <img src={`/document-preview/${file.id}`} alt={file.name} className="mx-auto max-h-[65vh] rounded-lg object-contain" data-testid="file-preview-image" />
          : <iframe title={file.name} src={`/document-preview/${file.id}`} className="h-[65vh] w-full rounded-lg border border-border bg-white" data-testid="file-preview-frame" />)}
      </Dialog>
    </>
  );
}

/** The photo on record and the new one, side by side. */
function PhotoValue({ src, label, tone }: { src: string | null; label: string; tone: 'old' | 'new' }) {
  const [open, setOpen] = useState(false);
  if (!src) return <span className="inline-flex items-center gap-1.5 text-fg-subtle"><ImageIcon className="size-4" aria-hidden />No photo</span>;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn('w-fit justify-self-start overflow-hidden rounded-xl border-2 transition-transform hover:scale-[1.03]', tone === 'new' ? 'border-accent' : 'border-border')} aria-label={`View the ${label.toLowerCase()}`} data-testid={`photo-${tone}`}>
        <img src={src} alt={label} className="size-20 object-cover" />
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title={label}>
        {open && <img src={src} alt={label} className="mx-auto max-h-[65vh] rounded-lg object-contain" />}
      </Dialog>
    </>
  );
}

function Value({ c, side, photoSrc }: { c: ProfileChange; side: 'old' | 'new'; photoSrc?: { old: string | null; new: string | null } }) {
  if (c.kind === 'photo') return <PhotoValue src={photoSrc?.[side] ?? null} label={side === 'old' ? 'Photo on record' : 'New photo'} tone={side} />;
  const text = side === 'old' ? c.old : c.new;
  const file = side === 'old' ? c.oldFile : c.newFile;
  return (
    <div className="min-w-0">
      <div className={cn('whitespace-pre-line break-words', side === 'new' ? 'font-medium text-fg' : 'text-fg-muted', !text && 'text-fg-subtle')}>
        {text ?? (side === 'old' ? 'Nothing on record' : 'Removed')}
      </div>
      {file && <FilePreview file={file} tone={side} />}
    </div>
  );
}

const DECIDED_TONE = { approved: 'success', rejected: 'danger' } as const;

/**
 * Every change, grouped by section. `decisions` and `onDecide` turn on decision mode (HR); otherwise each change shows
 * its outcome once decided.
 */
export function ProfileChangeList({ changes, photoSrc, decisions, onDecide, compact }: {
  changes: ProfileChange[];
  photoSrc?: { old: string | null; new: string | null };
  decisions?: Record<string, FieldDecision>;
  onDecide?: (id: string, d: FieldDecision) => void;
  compact?: boolean;
}) {
  const groups: { label: string; items: ProfileChange[] }[] = [];
  for (const c of changes) {
    const g = groups.find((x) => x.label === c.sectionLabel);
    if (g) g.items.push(c);
    else groups.push({ label: c.sectionLabel, items: [c] });
  }
  return (
    <div className="grid gap-4" data-testid="profile-change-list">
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label} className="overflow-hidden rounded-xl border border-border">
          <h3 className="flex items-center justify-between gap-2 border-b border-border bg-bg-subtle px-4 py-2 text-[0.8125rem] font-semibold">
            {g.label}<span className="text-xs font-normal text-fg-muted">{g.items.length} {g.items.length === 1 ? 'change' : 'changes'}</span>
          </h3>
          {!compact && (
            <div className="hidden grid-cols-[minmax(8rem,0.8fr)_minmax(0,1fr)_1.25rem_minmax(0,1fr)_auto] gap-3 px-4 pt-2 text-[0.6875rem] font-medium uppercase tracking-wide text-fg-subtle md:grid">
              <span>Field</span><span>{changes.some((x) => x.decision) ? 'Before' : 'On record now'}</span><span /><span>{changes.some((x) => x.decision) ? 'Asked for' : 'Employee\u2019s new value'}</span><span className="w-44 text-right">{onDecide ? 'Your decision' : 'Outcome'}</span>
            </div>
          )}
          <ul className="divide-y divide-border">
            {g.items.map((c) => {
              const d = decisions?.[c.id];
              const rejected = d?.decision === 'reject';
              return (
                <li key={c.id} data-testid="profile-change" data-change-id={c.id} data-decision={d?.decision ?? c.decision ?? undefined}
                  className={cn('grid gap-2 px-4 py-3 text-[0.8125rem] transition-colors', compact ? 'sm:grid-cols-[minmax(7rem,0.6fr)_minmax(0,1fr)_1rem_minmax(0,1fr)]' : 'md:grid-cols-[minmax(8rem,0.8fr)_minmax(0,1fr)_1.25rem_minmax(0,1fr)_auto]', rejected && 'bg-danger-subtle/30', d?.decision === 'approve' && onDecide && 'bg-success-subtle/20')}>
                  <div className="font-medium text-fg">{c.label}</div>
                  <Value c={c} side="old" photoSrc={photoSrc} />
                  <ArrowRight className="hidden size-4 self-start text-fg-subtle sm:block" aria-hidden />
                  <Value c={c} side="new" photoSrc={photoSrc} />
                  {!compact && (
                    <div className="grid content-start gap-1.5 md:min-w-44 md:justify-items-end">
                      {onDecide && d ? (
                        <>
                          <div className="inline-flex overflow-hidden rounded-lg border border-border" role="group" aria-label={`Decision on ${c.label}`}>
                            <button type="button" aria-pressed={d.decision === 'approve'} onClick={() => onDecide(c.id, { ...d, decision: 'approve' })}
                              className={cn('inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium', d.decision === 'approve' ? 'bg-success text-white' : 'text-fg-muted hover:bg-bg-subtle')}>
                              <Check className="size-3.5" aria-hidden />Approve
                            </button>
                            <button type="button" aria-pressed={rejected} onClick={() => onDecide(c.id, { ...d, decision: 'reject' })}
                              className={cn('inline-flex items-center gap-1 border-l border-border px-2.5 py-1 text-xs font-medium', rejected ? 'bg-danger text-white' : 'text-fg-muted hover:bg-bg-subtle')}>
                              <X className="size-3.5" aria-hidden />Reject
                            </button>
                          </div>
                          {rejected && <Input aria-label={`Reason for rejecting ${c.label}`} className="h-8 text-xs md:w-56" placeholder="Reason (shown to the employee)" maxLength={500} value={d.reason} onChange={(e) => onDecide(c.id, { ...d, reason: e.target.value })} />}
                        </>
                      ) : c.decision ? (
                        <>
                          <Badge tone={DECIDED_TONE[c.decision]} dot>{c.decision === 'approved' ? 'Approved' : 'Rejected'}</Badge>
                          {c.reason && c.decision === 'rejected' && <p className="text-xs text-danger md:text-right" data-testid="change-reason">{c.reason}</p>}
                        </>
                      ) : <Badge tone="warning" dot>Waiting</Badge>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Every change set to the same decision (the starting point of HR's review: all approved). */
export function allDecisions(changes: ProfileChange[], decision: 'approve' | 'reject' = 'approve'): Record<string, FieldDecision> {
  return Object.fromEntries(changes.map((c) => [c.id, { decision, reason: '' }]));
}

