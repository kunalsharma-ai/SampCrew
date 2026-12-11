'use client';
import { Button, Dialog } from '@crew/ui';
import { BadgeCheck, CalendarClock } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { ConfirmationDecisionDialog, longDate } from '@/components/confirmation-decision';
import { permanentSeenAction, type PendingConfirmations } from '@/app/(app)/employees/actions';

const read = (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } };
const write = (key: string, v: string) => { try { sessionStorage.setItem(key, v); } catch {} };

/**
 * The confirmations pop-up on HR's home page (Kunal, 10 December 2026): people whose probation ends within a month
 * (go ahead or extend), and people who just became permanent (start their paid leave quota from that month). Shown once
 * per sign-in session while anything is waiting. Browser automation does not get it unless a test asks (localStorage
 * crew-reminders = on), as with the other dashboard pop-ups.
 */
export function ConfirmationsPopup({ initial }: { initial: PendingConfirmations }) {
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState(false);
  const [deciding, setDeciding] = useState<PendingConfirmations['due'][number] | null>(null);
  const [pending, start] = useTransition();
  const key = `crew-confirmations-seen:${[...initial.due.map((d) => `${d.employeeId}@${d.confirmationDate}`), ...initial.permanent.map((p) => p.employeeId)].join(',')}`;
  useEffect(() => {
    let automated = false;
    try { automated = Boolean(navigator.webdriver) && localStorage.getItem('crew-reminders') !== 'on'; } catch {}
    if (!automated && read(key) !== '1') setOpen(true);
  }, [key]);
  const close = () => { write(key, '1'); setOpen(false); };
  const seen = (id: string) => start(async () => {
    const r = await permanentSeenAction(id);
    if (r.ok) setData((d) => ({ ...d, permanent: d.permanent.filter((p) => p.employeeId !== id) }));
  });
  const empty = !data.due.length && !data.permanent.length;
  useEffect(() => { if (empty) setOpen(false); }, [empty]);
  return (
    <>
      <Dialog open={open && !deciding} onClose={close} title="Probation and confirmations" size="lg"
        description="People you look after whose probation ends soon, and people who just became permanent."
        footer={<Button variant="secondary" onClick={close} data-testid="confirmations-later">Later</Button>}>
        <div className="grid gap-5" data-testid="confirmations-popup">
          {data.due.length > 0 && (
            <section className="grid gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold"><CalendarClock className="size-4 text-warning" aria-hidden /> Probation ending</h3>
              <ul className="grid gap-2">
                {data.due.map((d) => (
                  <li key={d.employeeId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2" data-testid={`confirmation-due-${d.employeeId}`}>
                    <span className="text-sm"><Link className="font-medium text-accent hover:underline" href={`/employees/${d.employeeId}`}>{d.name}</Link> <span className="text-fg-subtle">({d.employeeCode})</span>: confirmation on {longDate(d.confirmationDate)}, in {d.daysLeft} day{d.daysLeft === 1 ? '' : 's'}</span>
                    <Button size="sm" onClick={() => setDeciding(d)} data-testid="confirmation-decide">Confirm or extend</Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.permanent.length > 0 && (
            <section className="grid gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold"><BadgeCheck className="size-4 text-success" aria-hidden /> Now permanent: start their paid leave</h3>
              <ul className="grid gap-2">
                {data.permanent.map((p) => (
                  <li key={p.employeeId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2" data-testid={`permanent-${p.employeeId}`}>
                    <span className="text-sm"><Link className="font-medium text-accent hover:underline" href={`/employees/${p.employeeId}`}>{p.name}</Link> was confirmed on {longDate(p.confirmationDate)}. Start their paid leave quota from {p.leaveFrom}.</span>
                    <span className="flex gap-2">
                      <Link className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium hover:bg-bg-subtle" href={`/leave/manage?tab=quantities&q=${encodeURIComponent(p.employeeCode)}`}>Set leave quota</Link>
                      <Button size="sm" variant="secondary" loading={pending} onClick={() => seen(p.employeeId)} data-testid="permanent-done">Done</Button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </Dialog>
      {deciding && (
        <ConfirmationDecisionDialog open onClose={() => setDeciding(null)} employeeId={deciding.employeeId} name={deciding.name} confirmationDate={deciding.confirmationDate}
          onDone={() => setData((d) => ({ ...d, due: d.due.filter((x) => x.employeeId !== deciding.employeeId) }))} />
      )}
    </>
  );
}
