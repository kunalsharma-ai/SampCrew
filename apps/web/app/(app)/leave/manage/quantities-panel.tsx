'use client';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Input, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { Pencil } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { LeaveQuantities } from '@/lib/types';
import { assignQuantityAction } from './actions';

/**
 * Leave quantities: one row per person the caller assigns for, one column per leave type they can apply for. Every
 * number is shown as information (3 December 2026, item 10): nothing can be typed over by accident. Edit opens that
 * person's row; Save stores only the numbers changed, each kept in the history. Empty means Not Assigned (people
 * still apply, and that leave counts as unpaid). Credits, carry forward and confirmation days show up here too.
 */
export function QuantitiesPanel({ data, q }: { data: LeaveQuantities; q: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const open = (employeeId: string) => {
    const row = data.rows.find((r) => r.employeeId === employeeId)!;
    setDraft(Object.fromEntries(data.types.filter((t) => row.cells[t.id]).map((t) => [t.id, row.cells[t.id]!.assigned ?? ''])));
    setNote('');
    setNotice(null);
    setEditing(employeeId);
  };
  const save = (employeeId: string) => {
    const row = data.rows.find((r) => r.employeeId === employeeId)!;
    const changed = data.types.filter((t) => {
      const c = row.cells[t.id];
      const v = (draft[t.id] ?? '').trim();
      return c && v !== '' && (c.assigned === null || Number(v) !== Number(c.assigned));
    });
    const bad = changed.find((t) => !/^\d{1,3}(\.\d{1,2})?$/.test((draft[t.id] ?? '').trim()));
    if (bad) { setNotice({ tone: 'danger', text: `${bad.name}: type a number of days, such as 5 or 2.5` }); return; }
    if (!changed.length) { setEditing(null); return; }
    start(async () => {
      const done: string[] = [];
      for (const t of changed) {
        const v = draft[t.id]!.trim();
        const r = await assignQuantityAction({ employeeId, leaveTypeId: t.id, year: data.year, quantity: v, note: note.trim() || undefined });
        if (!r.ok) { setNotice({ tone: 'danger', text: `${t.name}: ${r.message ?? 'Could not save'}` }); router.refresh(); return; }
        done.push(`${v} days of ${t.name}`);
      }
      setNotice({ tone: 'success', text: `${row.name}: ${done.join(', ')} for ${data.year}` });
      setEditing(null);
      router.refresh();
    });
  };
  return (
    <div className="grid gap-4">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <form className="flex flex-wrap items-end gap-3" action="/leave/manage">
        <input type="hidden" name="tab" value="quantities" />
        <input type="hidden" name="year" value={data.year} />
        <label className="grid gap-1 text-xs font-medium">Find a person<Input name="q" defaultValue={q} placeholder="Name or employee code" className="w-64" /></label>
        <button className="h-9 rounded-md border border-border px-3 text-sm" type="submit">Search</button>
      </form>
      <Card>
        <CardHeader title={`Leave quantities for ${data.year}`}
          description="Each number is what the person has for the year. Press Edit on a row to change it; every change is kept in the history. Not Assigned means nobody gave days yet: leave applied for then counts as unpaid. Nobody can assign days to themselves." />
        {data.rows.length && data.types.length ? (
          <Table aria-label="Leave quantities">
            <THead>
              <tr>
                <TH>Employee</TH>
                {data.types.map((t) => <TH key={t.id}><span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: t.color }} aria-hidden />{t.name}</span></TH>)}
                <TH />
              </tr>
            </THead>
            <TBody>
              {data.rows.map((r) => {
                const isEditing = editing === r.employeeId;
                return (
                  <TR key={r.employeeId} data-testid="quantity-row" data-editing={isEditing ? 'true' : undefined}>
                    <TD className="min-w-48">
                      <div className="font-medium">{r.name}</div><div className="text-xs text-fg-subtle">{[r.code, r.departmentName, r.hrWorkspaceName].filter(Boolean).join(' · ')}</div>
                      {isEditing && <Input aria-label={`Note for ${r.name}`} className="mt-2 h-8 w-56 text-xs" maxLength={300} placeholder="Note for the history (optional)" value={note} onChange={(e) => setNote(e.target.value)} />}
                    </TD>
                    {data.types.map((t) => {
                      const c = r.cells[t.id];
                      if (!c) return <TD key={t.id} className="text-xs text-fg-subtle">Not visible</TD>;
                      return (
                        <TD key={t.id} className="min-w-36">
                          {isEditing ? (
                            <Input aria-label={`${t.name} days for ${r.name}`} inputMode="decimal" className="h-8 w-24 text-sm tabular-nums" disabled={pending}
                              placeholder="Not Assigned" value={draft[t.id] ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [t.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(r.employeeId); } if (e.key === 'Escape') setEditing(null); }} />
                          ) : (
                            <div className="text-sm font-semibold tabular-nums" data-testid="quantity-value" aria-label={`${t.name} days for ${r.name}`}>{c.assigned === null ? <Badge>Not Assigned</Badge> : c.assigned}</div>
                          )}
                          <div className="mt-1 text-[0.6875rem] text-fg-subtle tabular-nums">
                            {c.assigned === null ? (Number(c.used) > 0 ? <span>{c.used} used</span> : null) : <>{c.used} used · <strong className={Number(c.remaining) < 0 ? 'text-danger' : ''}>{c.remaining}</strong> left</>}
                          </div>
                        </TD>
                      );
                    })}
                    <TD className="whitespace-nowrap text-right">
                      {isEditing ? (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" loading={pending} onClick={() => save(r.employeeId)} data-testid="quantity-save">Save</Button>
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEditing(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <Button size="sm" variant="ghost" disabled={pending || editing !== null} onClick={() => open(r.employeeId)} data-testid="quantity-edit"><Pencil className="size-3.5" /> Edit</Button>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        ) : <EmptyState title={data.types.length ? 'Nobody to show' : 'No leave types yet'} description={data.types.length ? 'Nobody in your scope matches.' : 'Create a leave type first, on the Leave types tab.'} />}
        {data.truncated && <p className="px-5 py-3 text-xs text-fg-muted">Showing the first 500 people. Search to find someone else.</p>}
      </Card>
    </div>
  );
}
