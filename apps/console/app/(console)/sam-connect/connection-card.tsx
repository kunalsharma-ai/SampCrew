'use client';
import type { SamConnectOverview } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Switch } from '@crew/ui';
import { KeyRound, PlugZap } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveConnectionAction, setGlobalAction, testConnectionAction } from './actions';

/**
 * The one-step SampConnect setup (master prompt v2, sections 4 and 5.1): one Connection code box and Connect. The code
 * (scc1_...) holds SampConnect's address and SampCrew's key; both are saved sealed and never shown again. SampCrew then
 * tells SampConnect its own web address by itself. The older address + key fields are under Advanced.
 */
export function ConnectionCard({ overview: o, canManage }: { overview: SamConnectOverview; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(!o.configured);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const connect = () =>
    start(async () => {
      const r = await saveConnectionAction(code.trim());
      if (r.ok && r.data) {
        setResult({ ok: r.data.ok, text: r.data.ok ? `Connection saved and sealed. ${r.data.detail}` : `Connection saved and sealed, but the test failed: ${r.data.detail}` });
        setCode('');
        setEditing(false);
      } else setResult({ ok: false, text: r.ok ? 'That did not work.' : r.message });
      router.refresh();
    });
  const test = () =>
    start(async () => {
      const r = await testConnectionAction();
      setResult(r.ok && r.data ? { ok: r.data.ok, text: r.data.detail } : { ok: false, text: r.ok ? 'That did not work.' : r.message });
      router.refresh();
    });
  const toggle = (on: boolean) =>
    start(async () => {
      const r = await setGlobalAction(on);
      setResult({ ok: r.ok, text: r.ok ? (r.message ?? '') : r.message });
      router.refresh();
    });

  return (
    <Card data-testid="sam-connect-connection">
      <CardHeader
        title="Connection"
        description="Copy the connection code from SampConnect Console > Connected apps > SampCrew > Connect and paste it here. That is the whole setup."
        action={
          o.configured && canManage ? (
            <Switch label="SampConnect on for SampCrew" checked={o.enabled} onChange={toggle} disabled={pending} testId="sam-connect-global" />
          ) : undefined
        }
      />
      <CardBody className="grid gap-3">
        {result && (
          <Alert tone={result.ok ? 'success' : 'danger'} data-testid="sam-connect-connection-result">
            {result.text}
          </Alert>
        )}
        {!canManage ? (
          <p className="text-sm text-fg-muted">{o.configured ? 'SampConnect is connected.' : 'SampConnect is not connected yet.'} Only Console admins who manage integrations can change this.</p>
        ) : editing ? (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim()) connect();
            }}
          >
            <label htmlFor="sam-connect-code" className="text-sm font-medium">
              Connection code
            </label>
            <textarea
              id="sam-connect-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              rows={2}
              spellCheck={false}
              autoComplete="off"
              placeholder="scc1_…"
              className="w-full rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs"
              data-testid="sam-connect-code"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={pending} disabled={!code.trim()} data-testid="sam-connect-connect">
                <PlugZap className="size-4" aria-hidden /> Connect
              </Button>
              {o.configured && (
                <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </div>
            <details className="text-sm text-fg-muted" data-testid="sam-connect-advanced">
              <summary className="cursor-pointer select-none">Advanced</summary>
              <p className="mt-2">
                A key made before connection codes (an address and a <code>pk_</code> key) still works: enter both in{' '}
                <Link href="/integrations" className="font-medium underline">
                  Platform services &gt; SampConnect
                </Link>
                .
              </p>
            </details>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm" data-testid="sam-connect-sealed">
              <KeyRound className="size-4 text-success" aria-hidden /> Connection saved and sealed{o.url ? ` (${o.url})` : ''}.
            </span>
            <Button size="sm" variant="secondary" onClick={test} loading={pending} data-testid="sam-connect-test">
              Test connection
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} data-testid="sam-connect-new-code">
              Paste a new connection code
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
