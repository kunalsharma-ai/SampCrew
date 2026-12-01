'use client';
import { Alert, Button, EmailInput, Field, Input, PasswordInput, emailProblem, markWelcomeIntro, useSignInStatus } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { loginAction } from '../auth-actions';

export function LoginForm({ next, expired, addressProblem }: { next: string; expired: boolean; addressProblem?: string | null }) {
  const router = useRouter();
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // The tick or cross in the boxes and the card's animation: right password, wrong password, signed in.
  const feedback = useSignInStatus();
  const [verdict, setVerdict] = useState<'ok' | 'bad' | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const later = (fn: () => void, ms: number) => window.setTimeout(fn, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 150 : ms);

  const run = (input: { email: string; password: string; code?: string; remember?: boolean }) => {
    setError(null);
    setVerdict(null);
    feedback.set('checking');
    start(async () => {
      const r = await loginAction(input);
      if (!r.ok) {
        setError(r.message);
        setVerdict('bad');
        feedback.set('fail');
        return;
      }
      setVerdict('ok');
      if (r.data!.step === 'mfa') {
        feedback.set('idle');
        later(() => { setVerdict(null); setCreds({ email: input.email, password: input.password }); }, 650);
      } else {
        feedback.set('ok');
        if (r.data!.step !== 'enrol') markWelcomeIntro();
        later(() => router.replace(r.data!.step === 'enrol' ? '/enrol' : next), 1250);
      }
    });
  };

  if (creds) {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run({ ...creds, code: String(new FormData(e.currentTarget).get('code') ?? '') });
        }}
      >
        <div>
          <h1 className="text-lg font-semibold">Two-step verification</h1>
          <p className="text-sm text-fg-muted">Enter the code from your authenticator app.</p>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Authentication code" required>
          {(p) => <Input {...p} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus className="h-11 text-center text-lg tracking-[0.5em] tabular" />}
        </Field>
        <Button type="submit" loading={pending}>Verify</Button>
        <button type="button" className="text-[13px] text-fg-muted hover:text-fg" onClick={() => setCreds(null)}>Use a different account</button>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const email = String(f.get('email') ?? '');
        const bad = emailProblem(email);
        setEmailError(bad);
        if (bad) { feedback.set('fail'); return; }
        run({ email, password: String(f.get('password') ?? ''), remember: f.get('remember') === 'on' });
      }}
    >
      <h1 className="text-lg font-semibold">Sign in to the console</h1>
      {addressProblem && !error && <Alert tone="danger">{addressProblem}</Alert>}
      {expired && !error && <Alert tone="warning">Your session ended. Sign in again.</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Email" required error={emailError ?? undefined}>{(p) => <EmailInput {...p} name="email" autoComplete="username" required autoFocus verified={verdict === 'ok'} onChange={() => setEmailError(null)} />}</Field>
      <Field label="Password" required>{(p) => <PasswordInput {...p} name="password" autoComplete="current-password" required check={verdict} onChange={() => { if (verdict === 'bad') { setVerdict(null); feedback.set('idle'); } }} />}</Field>
      <div className="-mt-2 flex items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer select-none items-center gap-2 text-[13px] font-medium text-fg" data-testid="remember-me" title="Stay signed in for the day, even after closing the browser">
          <input type="checkbox" name="remember" defaultChecked className="size-4 rounded border-border" data-testid="remember-me-box" />
          Remember me
        </label>
        <a href="/forgot-password" className="text-[13px] font-medium text-accent hover:underline" data-testid="forgot-password-link">Forgot password?</a>
      </div>
      <Button type="submit" loading={pending}>Sign in</Button>
    </form>
  );
}
