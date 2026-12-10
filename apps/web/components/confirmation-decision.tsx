'use client';
import { Alert, Button, Card, CardHeader, DatePicker, Dialog, Field, Input } from '@crew/ui';
import { BadgeCheck, CalendarClock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { confirmationDecisionAction } from '@/app/(app)/employees/actions';

const DAY = 86_400_000;
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const daysUntil = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / DAY);

/**
 * Confirmation after probation (Kunal, 10 December 2026): the person is on probation until their Confirmed on date.
 * HR lets it go ahead (SampCrew makes them permanent on the date by itself) or extends the probation with a new date.
 * Used on the employee page (opened from the reminder email or notice) and in the home page pop-up.
 */
export function ConfirmationDecisionDialog({ open, onClose, employeeId, name, confirmationDate, onDone }: {
  open: boolean; onClose: () => void; employeeId: string; name: string; confirmationDate: string; onDone?: () => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<'choose' | 'extend'>('choose');
  const [date, setDate] = useState(plusDays(confirmationDate, 30));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => { if (open) { setMode('choose'); setDate(plusDays(confirmationDate, 30)); setNote(''); setError(null); } }, [open, confirmationDate]);
  const left = daysUntil(confirmationDate);
  const send = (decision: 'confirm' | 'extend') => start(async () => {
    setError(null);
    if (decision === 'extend' && !(date > confirmationDate)) { setError('Choose a date after the current Confirmed on date'); return; }
    const r = await confirmationDecisionAction(employeeId, decision === 'confirm' ? { decision, ...(note.trim() ? { note: note.trim() } : {}) } : { decision, confirmationDate: date, ...(note.trim() ? { note: note.trim() } : {}) });
    if (!r.ok) { setError(r.message); return; }
    onDone?.();
    onClose();
    router.refresh();
  });
  return (
    <Dialog open={open} onClose={onClose} title={`Confirm ${name}?`}
      description={left > 0 ? `Probation ends: confirmation on ${longDate(confirmationDate)}, in ${left} day${left === 1 ? '' : 's'}.` : `Confirmation was due on ${longDate(confirmationDate)}.`}
      footer={mode === 'choose'
        ? <><Button variant="secondary" onClick={() => setMode('extend')} data-testid="confirmation-extend"><CalendarClock className="size-4" aria-hidden /> Extend probation</Button>
          <Button onClick={() => send('confirm')} loading={pending} data-testid="confirmation-approve"><BadgeCheck className="size-4" aria-hidden /> {left > 0 ? 'Go ahead' : 'Make permanent'}</Button></>
        : <><Button variant="secondary" onClick={() => setMode('choose')}>Back</Button>
          <Button onClick={() => send('extend')} loading={pending} data-testid="confirmation-extend-save">Extend probation</Button></>}>
      <div className="grid gap-4" data-testid="confirmation-dialog">
        {error && <Alert tone="danger">{error}</Alert>}
        {mode === 'choose'
          ? <p className="text-sm text-fg-muted">
              {left > 0
                ? <>Go ahead and SampCrew makes them <span className="font-medium text-fg">permanent on {longDate(confirmationDate)}</span> by itself, and reminds you to start their paid leave quota from that month. Or extend the probation to a new Confirmed on date.</>
                : <>Make them permanent now, or extend the probation to a new Confirmed on date.</>}
            </p>
          : <Field label="New Confirmed on date" required hint="They stay on probation until this date, then become permanent.">{(p) => (
              <DatePicker {...p} value={date} onChange={setDate} min={plusDays(confirmationDate, 1)} calendarLabel="Choose the new confirmation date" data-testid="confirmation-new-date" />
            )}</Field>}
        <Field label="Note" hint="Optional. Kept in the audit trail.">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} data-testid="confirmation-note" />}</Field>
      </div>
    </Dialog>
  );
}

/** On the employee page: their probation, the Confirmed on date, and HR's two choices. Opens by itself from the reminder. */
export function ConfirmationCard({ employeeId, name, confirmationDate, approved, autoOpen }: {
  employeeId: string; name: string; confirmationDate: string; approved: boolean; autoOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen]);
  const left = daysUntil(confirmationDate);
  return (
    <Card data-testid="confirmation-card">
      <CardHeader title="Probation and confirmation"
        description={approved
          ? `Approved: they become permanent on ${longDate(confirmationDate)}.`
          : left > 0 ? `On probation until ${longDate(confirmationDate)} (${left} day${left === 1 ? '' : 's'} left). They become permanent on that date unless you extend it.` : `Confirmation was due on ${longDate(confirmationDate)}.`}
        action={<Button size="sm" variant={approved ? 'secondary' : 'primary'} onClick={() => setOpen(true)} data-testid="confirmation-open">{approved ? 'Change' : 'Confirm or extend'}</Button>} />
      <ConfirmationDecisionDialog open={open} onClose={() => setOpen(false)} employeeId={employeeId} name={name} confirmationDate={confirmationDate} />
    </Card>
  );
}
