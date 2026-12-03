'use client';
import { Alert, Card, CardBody } from '@crew/ui';
import { Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import Link from '@/components/app-link';
import { oauthCompleteAction } from '../actions';
import { GRANT_KEY } from '../connect/wizard';

export function FinishSignIn({ code, state, error }: { code: string | null; state: string | null; error: string | null }) {
  const [msg, setMsg] = useState<string | null>(error ? `The provider did not sign you in: ${error}` : !code || !state ? 'This page is opened by Google or Microsoft after you sign in. Start from the connection wizard.' : null);
  const started = useRef(false);
  useEffect(() => {
    if (msg || started.current || !code || !state) return;
    started.current = true;
    void (async () => {
      const r = await oauthCompleteAction(state, code);
      if (!r.ok || !r.data) {
        setMsg(r.ok ? 'The sign-in did not finish.' : r.message);
        return;
      }
      try {
        sessionStorage.setItem(GRANT_KEY, JSON.stringify(r.data));
      } catch {
        // Without storage the wizard asks again.
      }
      window.location.replace('/communication-settings/connect?oauth=1');
    })();
  }, [code, state, msg]);
  return (
    <Card>
      <CardBody className="py-10 text-center">
        {msg ? (
          <div className="space-y-3 text-left">
            <Alert tone="danger" data-testid="oauth-error">{msg}</Alert>
            <Link href="/communication-settings/connect" className="text-sm font-medium text-accent hover:underline">Back to the connection wizard</Link>
          </div>
        ) : (
          <p className="inline-flex items-center gap-2 text-sm text-fg-muted"><Loader2 className="size-4 animate-spin" aria-hidden /> Finishing the sign-in…</p>
        )}
      </CardBody>
    </Card>
  );
}
