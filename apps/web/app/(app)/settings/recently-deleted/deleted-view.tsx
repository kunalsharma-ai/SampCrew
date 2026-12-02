'use client';
import type { DeletedBatchView } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, EmptyState, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { RotateCcw, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { purgeAction, restoreAction } from './actions';

const LEVEL: Record<string, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace' };
const STATUS: Record<DeletedBatchView['status'], { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> = {
  in_bin: { label: 'Can be restored', tone: 'info' },
  restored: { label: 'Restored', tone: 'success' },
  purged: { label: 'Deleted for good', tone: 'neutral' },
};

/** A time in the viewer's own zone after hydration (a fixed UTC form first, so the server and browser agree). */
function When({ iso }: { iso: string }) {
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => setLocal(new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })), [iso]);
  return <time dateTime={iso}>{local ?? `${iso.slice(0, 16).replace('T', ' ')} UTC`}</time>;
}

function daysLeft(iso: string) {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}

export function RecentlyDeletedView({ items }: { items: DeletedBatchView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [left, setLeft] = useState<Record<string, number>>({});
  useEffect(() => setLeft(Object.fromEntries(items.map((i) => [i.id, daysLeft(i.expiresAt)]))), [items]);

  const restore = (b: DeletedBatchView) => start(async () => {
    setMsg(null);
    const r = await restoreAction(b.id);
    if (!r.ok || !r.data) { setMsg({ ok: false, text: r.message ?? 'Could not restore it' }); return; }
    const d = r.data;
    const parts = [d.restored && `${d.restored} record${d.restored === 1 ? '' : 's'} back`, d.fieldsRestored && `${d.fieldsRestored} record${d.fieldsRestored === 1 ? '' : 's'} with values put back`].filter(Boolean);
    setMsg({ ok: true, text: `Restored ${b.label}${parts.length ? `: ${parts.join(', ')}` : ''}.` });
    router.refresh();
  });
  const purge = (b: DeletedBatchView) => start(async () => {
    setMsg(null);
    const r = await purgeAction(b.id);
    setMsg({ ok: r.ok, text: r.ok ? `${b.label} is deleted for good.` : r.message ?? 'Could not delete it for good' });
    router.refresh();
  });

  if (!items.length) return <Card><CardBody><EmptyState title="Nothing deleted yet" description="Deletes show here, with what went, and can be restored for 30 days." /></CardBody></Card>;
  return (
    <div className="grid gap-4" data-testid="recently-deleted">
      {msg && <Alert tone={msg.ok ? 'success' : 'danger'} data-testid="rd-message">{msg.text}</Alert>}
      <Card>
        <Table aria-label="Recently deleted">
          <THead>
            <TR><TH>What</TH><TH>What went</TH><TH>Who and when</TH><TH>Status</TH><TH><span className="sr-only">Actions</span></TH></TR>
          </THead>
          <TBody>
            {items.map((b) => (
              <TR key={b.id} data-testid="rd-row" data-status={b.status} data-label={b.label}>
                <TD className="text-sm">
                  <div className="font-medium">{b.label}</div>
                  <div className="text-xs text-fg-subtle">{[b.areaLabel, b.source === 'bulk' ? 'Several at once' : b.source === 'fields' ? 'Employee fields cleared' : null].filter(Boolean).join(' · ')}</div>
                </TD>
                <TD className="text-xs text-fg-muted">
                  {b.summary.length ? b.summary.slice(0, 4).map((s) => `${s.count} ${s.label}`).join(', ') : b.source === 'fields' ? 'Values on employee records' : `${b.items} change${b.items === 1 ? '' : 's'}`}
                  {b.summary.length > 4 && ` and ${b.summary.length - 4} more`}
                  {b.files > 0 && `, ${b.files} file${b.files === 1 ? '' : 's'}`}
                </TD>
                <TD className="whitespace-nowrap text-sm">
                  <div>{b.deletedBy ?? 'Someone'}{b.level ? <span className="text-xs text-fg-subtle"> · {LEVEL[b.level]}</span> : null}</div>
                  <div className="text-xs text-fg-subtle"><When iso={b.deletedAt} /></div>
                </TD>
                <TD className="text-sm">
                  <Badge tone={STATUS[b.status].tone} dot>{STATUS[b.status].label}</Badge>
                  {b.status === 'in_bin' && left[b.id] !== undefined && <div className="mt-1 text-xs text-fg-subtle">{left[b.id]} day{left[b.id] === 1 ? '' : 's'} left</div>}
                  {b.status === 'restored' && b.restoredAt && <div className="mt-1 text-xs text-fg-subtle">by {b.restoredBy ?? 'someone'}, <When iso={b.restoredAt} /></div>}
                </TD>
                <TD className="whitespace-nowrap text-right">
                  {b.canRestore && <Button size="sm" variant="secondary" disabled={pending} onClick={() => restore(b)} data-testid="rd-restore"><RotateCcw className="size-3.5" aria-hidden /> Restore</Button>}
                  {b.canPurge && (
                    <Button size="sm" variant="ghost" className="text-danger" disabled={pending} data-delete={`${b.label} for good (it cannot be restored after this)`} data-testid="rd-purge" onClick={() => purge(b)}>
                      <Trash2 className="size-3.5" aria-hidden /> Delete for good
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
