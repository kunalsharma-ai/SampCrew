'use client';
import { LocalTime } from '@/components/local-time';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Field, PasswordInput, TwoStepSignIn } from '@crew/ui';
import { Laptop, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { changePasswordAction, mfaDisableAction, mfaEnableAction, mfaSetupAction, revokeSessionAction } from '../actions';

export function SecurityView({ mfaEnabled, sessionMfa, sessions }: { mfaEnabled: boolean; sessionMfa: boolean; sessions: { id: string; client: string; ip: string | null; userAgent: string | null; createdAt: string; current: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pwMsg, setPwMsg] = useState<{ tone: 'success' | 'danger'; text: string; fe?: Record<string, string> } | null>(null);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Password" description="Changing it signs you out on every other device." />
        <CardBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const f = new FormData(form);
              if (f.get('newPassword') !== f.get('confirm')) return setPwMsg({ tone: 'danger', text: 'The new passwords do not match.' });
              start(async () => {
                const r = await changePasswordAction(String(f.get('currentPassword')), String(f.get('newPassword')));
                setPwMsg(r.ok ? { tone: 'success', text: r.message! } : { tone: 'danger', text: r.message, fe: r.fieldErrors });
                if (r.ok) form.reset();
              });
            }}
          >
            {pwMsg && <Alert tone={pwMsg.tone}>{pwMsg.text}</Alert>}
            <Field label="Current password" required>{(p) => <PasswordInput {...p} name="currentPassword" autoComplete="current-password" required />}</Field>
            <Field label="New password" hint="At least 12 characters, mixing letters, numbers and symbols" error={pwMsg?.fe?.newPassword} required>{(p) => <PasswordInput {...p} name="newPassword" autoComplete="new-password" required minLength={12} rules />}</Field>
            <Field label="Confirm new password" required>{(p) => <PasswordInput {...p} name="confirm" autoComplete="new-password" required matches="newPassword" />}</Field>
            <Button type="submit" variant="secondary" loading={pending}>Change password</Button>
          </form>
        </CardBody>
      </Card>

      {/* Optional at every level (Kunal, 21 December 2026): off until the person turns it on here. */}
      <TwoStepSignIn enabled={mfaEnabled} setup={mfaSetupAction} enable={mfaEnableAction} disable={mfaDisableAction} onChanged={() => router.refresh()} where="SampCrew (web and phone app)" />

      <Card className="lg:col-span-2">
        <CardHeader title="Where you're signed in" description="Sessions in this workspace. Sign out any you don't recognise." />
        <ul className="divide-y divide-border border-t border-border">
          {sessions.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-5 py-3">
              {s.client === 'mobile' ? <Smartphone className="size-4 text-fg-subtle" /> : <Laptop className="size-4 text-fg-subtle" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[0.8125rem]">{s.userAgent?.slice(0, 90) ?? 'Unknown device'}</div>
                <div className="text-xs text-fg-subtle">{s.ip ?? 'Unknown IP'} · since <LocalTime value={s.createdAt} /></div>
              </div>
              {s.current ? <Badge tone="accent">This device</Badge> : <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => void (await revokeSessionAction(s.id)))}>Sign out</Button>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
