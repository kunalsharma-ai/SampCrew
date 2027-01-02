'use client';
import { LocalTime } from '@/components/local-time';
import { Alert, Button, Card, CardBody, CardHeader, Field, PasswordInput } from '@crew/ui';
import { useState, useTransition } from 'react';
import { connectSampledgeAccountAction, disconnectSampledgeAccountAction } from '../actions';

export interface SampledgeAccount { available: boolean; hasPassword: boolean; account: { email: string | null; since: string } | null }

/** The Sampledge account that opens this SampCrew account. Shown only while SampCrew is connected to Sampledge accounts. */
export function SampledgeCard({ mine, linked }: { mine: SampledgeAccount; linked: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { account, hasPassword } = mine;
  return (
    <Card>
      <CardHeader title="Sampledge account" description="One account for every Samp application. Your SampCrew password keeps working." />
      <CardBody>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get('sampledgePassword') ?? '');
            setError(null);
            start(async () => {
              if (account) {
                const r = await disconnectSampledgeAccountAction(password);
                if (!r.ok) setError(r.message);
                return;
              }
              const r = await connectSampledgeAccountAction(password);
              if (r.ok) window.location.assign(r.url);
              else setError(r.message);
            });
          }}
        >
          {error && <Alert tone="danger">{error}</Alert>}
          {linked && account && !error && <Alert tone="success">Your Sampledge account is connected.</Alert>}
          {account
            ? <p className="text-sm">Connected{account.email ? <> to <span className="font-medium">{account.email}</span></> : null} since <LocalTime value={account.since} />.</p>
            : <p className="text-sm text-fg-muted">Not connected. Connect one, also with another email, to sign in without your SampCrew password.</p>}
          {account && !hasPassword
            ? <p className="text-sm text-fg-muted">To disconnect it, first set a SampCrew password with &ldquo;Forgot password?&rdquo; on the sign-in page.</p>
            : (
              <>
                {hasPassword && <Field label="SampCrew password" required>{(p) => <PasswordInput {...p} name="sampledgePassword" autoComplete="current-password" required />}</Field>}
                <Button type="submit" variant="secondary" loading={pending}>{account ? 'Disconnect' : 'Connect Sampledge account'}</Button>
              </>
            )}
        </form>
      </CardBody>
    </Card>
  );
}
