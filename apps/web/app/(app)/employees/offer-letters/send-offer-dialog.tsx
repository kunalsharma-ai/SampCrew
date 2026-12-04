'use client';
import { INVITE_DELIVERY, INVITE_DELIVERY_LABEL, offerLetterFileName, type InviteDelivery, type OfferLetterView } from '@crew/contracts';
import { Alert, Button, Dialog, Field, Textarea } from '@crew/ui';
import { Check, FileText, KeyRound, Mail, Paperclip, Send } from 'lucide-react';
import { useState, useTransition } from 'react';
import { sendOfferLetterAction } from './actions';

/**
 * Sends the letter to its employee (4 December 2026, Kunal): one designed email with the letter attached as a PDF, their
 * sign-in name, a temporary password and how to set their own (for someone who has not signed in yet), and the
 * documents to upload. Someone who already uses SampCrew gets the same email with their sign-in name only.
 */
export function SendOfferDialog({ letter, onClose, onSent }: { letter: OfferLetterView; onClose: () => void; onSent: (l: OfferLetterView) => void }) {
  const signedIn = Boolean(letter.employee?.signedIn);
  const [deliverTo, setDeliverTo] = useState<InviteDelivery>('work');
  const [withLogin, setWithLogin] = useState(!signedIn);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ letter: OfferLetterView; password: string | null; mailReady: boolean } | null>(null);
  const [pending, run] = useTransition();
  const name = letter.employee?.name ?? letter.values.employee_name ?? 'the employee';

  const send = () => run(async () => {
    setError(null);
    const r = await sendOfferLetterAction(letter.id, { deliverTo, withLogin, ...(note.trim() ? { note: note.trim() } : {}) });
    if (!r.ok || !r.data) {
      if (!r.ok && r.code === 'already_signed_in') { setWithLogin(false); setError(`${name} already signs in with their own password, so no temporary password is sent. Send the letter with their sign-in name only.`); return; }
      if (!r.ok) setError(r.message);
      return;
    }
    setDone({ letter: r.data.letter, password: r.data.temporaryPassword, mailReady: r.data.mailReady });
  });

  const includes: [typeof Mail, string][] = [
    [Paperclip, `The offer letter as a PDF: ${offerLetterFileName({ ...letter, status: 'final' })}${letter.status === 'draft' ? ' (made final as it is sent)' : ''}`],
    [KeyRound, withLogin ? 'Sign-in name (work email), a temporary password and how to create their own password' : 'Their sign-in name; they use their own password'],
    [FileText, 'The documents HR asked them to upload, and the onboarding steps'],
  ];

  return (
    <Dialog open onClose={done ? () => onSent(done.letter) : onClose} size="lg" title={done ? 'Offer letter sent' : `Send ${letter.code} to ${name}`}
      description={done ? undefined : 'One welcome email, in your company colours, with everything they need.'}
      footer={done ? <Button type="button" onClick={() => onSent(done.letter)}>Done</Button> : <>
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" onClick={send} loading={pending} data-testid="offer-send-confirm"><Send className="size-4" aria-hidden /> Send email</Button>
      </>}>
      {done ? (
        <div className="grid gap-3" data-testid="offer-send-done">
          <Alert tone={done.mailReady ? 'success' : 'warning'}>
            {done.mailReady
              ? `The email is on its way to ${done.letter.sends[0]?.to.join(' and ')}, with the offer letter attached.`
              : 'Email is not set up for your company yet (Communication Settings), so the email was kept but not sent. Hand over the letter and the details below yourself, or send again once email is set up.'}
          </Alert>
          {done.password && !done.mailReady && <p className="text-sm">Temporary password: <code className="rounded bg-bg-subtle px-2 py-1 font-mono">{done.password}</code></p>}
          <p className="text-xs text-fg-muted">The letter is final now. Its delivery shows on the letter under Offer letters.</p>
        </div>
      ) : (
        <div className="grid gap-4">
          {error && <Alert tone="warning">{error}</Alert>}
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[0.8125rem] font-medium">Send to</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {INVITE_DELIVERY.map((d) => (
                <label key={d} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-[0.8125rem] ${deliverTo === d ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-border hover:bg-bg-subtle'}`}>
                  <input type="radio" name="offerDeliverTo" checked={deliverTo === d} onChange={() => setDeliverTo(d)} className="accent-[var(--accent)]" />
                  {INVITE_DELIVERY_LABEL[d]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className={`flex items-start gap-2.5 rounded-xl border border-border p-3 text-[0.8125rem] ${signedIn ? 'opacity-60' : ''}`}>
            <input type="checkbox" checked={withLogin} disabled={signedIn} onChange={(e) => setWithLogin(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" data-testid="offer-send-with-login" />
            <span>
              <span className="block font-medium">Include sign-in details and a temporary password</span>
              <span className="block text-xs text-fg-muted">{signedIn ? `${name} already signs in with their own password.` : 'A new temporary password replaces any sent before; they create their own password at first sign-in.'}</span>
            </span>
          </label>
          <Field label="A few words from you (optional)" hint="Shown in the email above the letter.">
            {(f) => <Textarea {...f} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`We loved meeting you, ${name.split(' ')[0]}. Welcome to the team!`} />}
          </Field>
          <div className="rounded-xl border border-accent/30 bg-accent/5 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-medium"><Mail className="size-4 text-accent" aria-hidden /> The email includes</p>
            <ul className="grid gap-1.5 text-xs text-fg">
              {includes.map(([Icon, text]) => <li key={text} className="flex items-start gap-2"><Check className="mt-0.5 size-3.5 text-success" aria-hidden /><Icon className="mt-0.5 size-3.5 text-fg-muted" aria-hidden />{text}</li>)}
            </ul>
          </div>
        </div>
      )}
    </Dialog>
  );
}
