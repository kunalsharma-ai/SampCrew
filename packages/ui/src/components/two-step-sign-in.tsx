'use client';
import { ShieldCheck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Button } from './button';
import { Field, Input, Switch } from './form';
import { PasswordInput } from './password-input';
import { Alert, Card, CardBody, CardHeader } from './surface';

/** What the server actions return to this card (the shape of ActionResult in the web and console apps). */
export type TwoStepActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; message: string; code?: string; fieldErrors?: Record<string, string> };

/**
 * Two-step sign-in is optional at every level (Kunal, 21 December 2026): nobody is asked for an authenticator code
 * until they turn this switch on themselves. Turning it on shows a QR code to scan and asks for one code to prove the
 * app works; from then on sign-in asks for the 6-digit code after the password. Turning it off needs the password.
 */
export function TwoStepSignIn({
  enabled,
  setup,
  enable,
  disable,
  onChanged,
  where = 'this account',
}: {
  enabled: boolean;
  setup: () => Promise<TwoStepActionResult<{ secret: string; qr: string }>>;
  enable: (code: string) => Promise<TwoStepActionResult>;
  disable: (password: string) => Promise<TwoStepActionResult>;
  onChanged?: () => void;
  where?: string;
}) {
  const [on, setOn] = useState(enabled);
  const [step, setStep] = useState<null | { secret: string; qr: string } | 'off'>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const flip = (next: boolean) => {
    setError(null);
    setNotice(null);
    if (!next) return setStep('off');
    start(async () => {
      const r = await setup();
      if (!r.ok) return setError(r.message);
      setStep(r.data!);
    });
  };

  return (
    <Card data-testid="two-step-card">
      <CardHeader
        title="Two-step sign-in"
        description={`Optional. When it is on, signing in to ${where} also asks for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).`}
        action={<Switch checked={on || (!!step && step !== 'off')} onChange={flip} label="Two-step sign-in" disabled={pending || !!step} testId="two-step-switch" />}
      />
      <CardBody className="flex flex-col gap-4">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {!step && (
          <p className="flex items-center gap-2 text-[0.8125rem] text-fg-muted" data-testid="two-step-state">
            <ShieldCheck className={on ? 'size-4 text-success' : 'size-4 text-fg-subtle'} />
            {on ? 'On: sign-in asks for a code from your authenticator app.' : 'Off: you sign in with your email and password only.'}
          </p>
        )}
        {step && step !== 'off' && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const code = String(new FormData(e.currentTarget).get('code') ?? '');
              setError(null);
              start(async () => {
                const r = await enable(code);
                if (!r.ok) return setError(r.message);
                setOn(true);
                setStep(null);
                setNotice('Two-step sign-in is on. Next time you sign in, enter the code from your app after your password.');
                onChanged?.();
              });
            }}
          >
            <p className="text-[0.8125rem] text-fg-muted">1. Scan this QR code with your authenticator app (or type the key). 2. Enter the 6-digit code it shows.</p>
            <div className="flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={step.qr} alt="QR code for your authenticator app" width={160} height={160} className="rounded-lg border border-border bg-white p-1" data-testid="two-step-qr" />
              <code className="break-all rounded bg-bg-subtle px-2 py-1 text-xs" data-testid="two-step-secret">{step.secret}</code>
            </div>
            <Field label="6-digit code" required>
              {(p) => <Input {...p} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus className="max-w-48 tracking-[0.4em] tabular" data-testid="two-step-code" />}
            </Field>
            <div className="flex gap-2">
              <Button type="submit" loading={pending} data-testid="two-step-confirm">Turn on</Button>
              <Button type="button" variant="ghost" onClick={() => { setStep(null); setError(null); }}>Cancel</Button>
            </div>
          </form>
        )}
        {step === 'off' && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const password = String(new FormData(e.currentTarget).get('password') ?? '');
              setError(null);
              start(async () => {
                const r = await disable(password);
                if (!r.ok) return setError(r.message);
                setOn(false);
                setStep(null);
                setNotice('Two-step sign-in is off. You sign in with your email and password only.');
                onChanged?.();
              });
            }}
          >
            <Field label="Your password" required hint="To turn two-step sign-in off, confirm it is you.">
              {(p) => <PasswordInput {...p} name="password" autoComplete="current-password" required autoFocus data-testid="two-step-password" />}
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" loading={pending} data-testid="two-step-off">Turn off</Button>
              <Button type="button" variant="ghost" onClick={() => { setStep(null); setError(null); }}>Cancel</Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
