'use client';
import { WEEKDAY_NAMES, WFH_ATTENDANCE_LABEL, WFH_BULK_ACTION_LABEL, type WfhAttendanceRule, type WfhBulkAction, type WfhBulkResult, type WfhConflictKind } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, Field, Input, Select, cn } from '@crew/ui';
import { House } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { bulkWfhAction } from '../attendance/actions';

const ORDER = [1, 2, 3, 4, 5, 6, 0];
const CONFLICT: Record<WfhConflictKind, string> = { holiday: 'holiday', weekly_off: 'weekly off', leave: 'on leave', existing_wfh: 'already WFH' };
const today = () => new Date().toISOString().slice(0, 10);
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * Work from home for many people at once (issue #191), from the people chosen in the Employees list: add, replace or
 * remove recurring weekdays or a date range. "Preview" first shows each person: who changes, who is skipped and why,
 * and the days that stay off (holiday, weekly off, approved leave) or already are work from home. "Apply" then saves
 * everyone together (all or none) and shows the result per person.
 */
export function BulkWfh({ ids, open, onClose, onDone }: { ids: string[]; open: boolean; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [action, setAction] = useState<WfhBulkAction>('add');
  const [kind, setKind] = useState<'weekly' | 'range'>('weekly');
  const [days, setDays] = useState<number[]>([]);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [rule, setRule] = useState<WfhAttendanceRule>('check_in');
  const [email, setEmail] = useState(false);
  const [preview, setPreview] = useState<WfhBulkResult | null>(null);
  const [result, setResult] = useState<WfhBulkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const stale = () => { setPreview(null); setError(null); };
  const toggle = (wd: number) => { stale(); setDays(days.includes(wd) ? days.filter((d) => d !== wd) : [...days, wd].sort()); };

  const body = (dryRun: boolean) => ({
    employeeIds: ids, action, startDate: from, dryRun, email,
    weekdays: kind === 'weekly' ? days : [],
    ...(to ? { endDate: to } : {}),
    ...(reason.trim() ? { reason: reason.trim() } : {}),
    ...(action !== 'remove' ? { wfhAttendance: rule } : {}),
  });
  const run = (dryRun: boolean) => start(async () => {
    setError(null);
    if (action !== 'remove' && kind === 'weekly' && !days.length) { setError('Choose at least one weekday.'); return; }
    if (kind === 'range' && action !== 'remove' && !to) { setError('Choose the last day of the dates.'); return; }
    if (action !== 'remove' && reason.trim().length < 3) { setError('Give a reason of at least 3 characters.'); return; }
    const r = await bulkWfhAction(body(dryRun));
    if (!r.ok) { setError(r.fieldErrors ? Object.values(r.fieldErrors).join(' ') : (r.message ?? 'Could not save.')); return; }
    if (dryRun) setPreview(r.data ?? null);
    else { setResult(r.data ?? null); router.refresh(); }
  });
  const close = () => { const done = !!result; setPreview(null); setResult(null); setError(null); onClose(); if (done) onDone(); };
  const shown = result ?? preview;

  return (
    <Dialog open={open} onClose={close} size="lg" title={`Work from home for ${ids.length} ${ids.length === 1 ? 'person' : 'people'}`}
      description="Holidays, weekly offs and approved leave stay as they are on these days. Check the preview, then apply: everyone is saved together, or nobody."
      footer={result
        ? <Button onClick={close}>Done</Button>
        : (
          <>
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button variant="secondary" onClick={() => run(true)} loading={pending && !preview} data-testid="wfh-bulk-preview">Preview</Button>
            <Button onClick={() => run(false)} loading={pending && !!preview} disabled={!preview || preview.ok === 0} data-testid="wfh-bulk-apply">
              Apply to {preview ? preview.ok : ids.length}
            </Button>
          </>
        )}>
      <div className="grid gap-4" data-testid="wfh-bulk">
        {error && <Alert tone="danger">{error}</Alert>}
        {!result && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="What to do">
                {(f) => (
                  <Select {...f} value={action} onChange={(e) => { stale(); setAction(e.target.value as WfhBulkAction); }} data-testid="wfh-bulk-action">
                    {(Object.keys(WFH_BULK_ACTION_LABEL) as WfhBulkAction[]).map((k) => <option key={k} value={k}>{WFH_BULK_ACTION_LABEL[k]}</option>)}
                  </Select>
                )}
              </Field>
              <Field label="Days">
                {(f) => (
                  <Select {...f} value={kind} onChange={(e) => { stale(); setKind(e.target.value as 'weekly' | 'range'); }} data-testid="wfh-bulk-kind">
                    <option value="weekly">{action === 'remove' ? 'Only some weekdays' : 'Every week on some weekdays'}</option>
                    <option value="range">{action === 'remove' ? 'All their work from home' : 'Dates (from - to)'}</option>
                  </Select>
                )}
              </Field>
            </div>
            {kind === 'weekly' && (
              <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Weekdays">
                {ORDER.map((wd) => {
                  const on = days.includes(wd);
                  return (
                    <button key={wd} type="button" aria-pressed={on} onClick={() => toggle(wd)} data-testid={`wfh-bulk-day-${wd}`}
                      className={cn('rounded-xl border-2 px-1 py-2 text-center text-xs font-semibold transition', on ? 'border-[#0d9488] bg-[#0d9488] text-white' : 'border-border bg-surface text-fg hover:border-accent')}>
                      {WEEKDAY_NAMES[wd]!.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={action === 'remove' ? 'From' : 'Starts on'}>{(f) => <Input {...f} type="date" value={from} onChange={(e) => { stale(); setFrom(e.target.value); }} data-testid="wfh-bulk-from" />}</Field>
              {action !== 'remove' && (
                <Field label={kind === 'range' ? 'Last day' : 'Until (optional)'}>{(f) => <Input {...f} type="date" min={from} value={to} onChange={(e) => { stale(); setTo(e.target.value); }} data-testid="wfh-bulk-to" />}</Field>
              )}
              <Field label={action === 'remove' ? 'Reason (optional)' : 'Reason'} required={action !== 'remove'}>{(f) => <Input {...f} value={reason} maxLength={300} onChange={(e) => { stale(); setReason(e.target.value); }} placeholder="For example: hybrid team" data-testid="wfh-bulk-reason" />}</Field>
              {action !== 'remove' && (
                <Field label="Attendance on these days">
                  {(f) => (
                    <Select {...f} value={rule} onChange={(e) => { stale(); setRule(e.target.value as WfhAttendanceRule); }}>
                      {(Object.keys(WFH_ATTENDANCE_LABEL) as WfhAttendanceRule[]).map((k) => <option key={k} value={k}>{WFH_ATTENDANCE_LABEL[k]}</option>)}
                    </Select>
                  )}
                </Field>
              )}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} data-testid="wfh-bulk-email" />
              Also email the people changed (they always get a notification in the app)
            </label>
          </>
        )}
        {shown && (
          <div className="grid gap-2" data-testid={result ? 'wfh-bulk-result' : 'wfh-bulk-preview-rows'}>
            <Alert tone={shown.skipped ? 'warning' : 'success'}>
              <span className="font-medium">{shown.when}.</span>{' '}
              {result ? `${shown.ok} changed` : `${shown.ok} will change`}{shown.skipped ? `, ${shown.skipped} skipped` : ''}.
            </Alert>
            <ul className="grid max-h-72 gap-1 overflow-y-auto text-[0.8125rem]">
              {shown.rows.map((r) => (
                <li key={r.employeeId} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-1.5" data-testid="wfh-bulk-row" data-status={r.status}>
                  <House className={cn('size-3.5', r.status === 'skipped' ? 'text-fg-subtle' : 'text-[#0d9488]')} aria-hidden />
                  <span className="font-medium">{r.name}</span>
                  {r.code && <span className="text-fg-subtle">{r.code}</span>}
                  {r.department && <span className="text-fg-subtle">· {r.department}</span>}
                  <span className="flex-1" />
                  <Badge tone={r.status === 'skipped' ? 'warning' : 'success'}>{r.status === 'skipped' ? 'Skipped' : r.status === 'done' ? 'Done' : 'Will change'}</Badge>
                  {r.reason && <span className="w-full text-xs text-fg-muted">{r.reason}</span>}
                  {r.conflicts.length > 0 && (
                    <span className="w-full text-xs text-fg-muted">
                      Stays as it is: {r.conflicts.map((c) => `${c.dates.map(short).join(', ')} (${CONFLICT[c.kind]})`).join('; ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
