'use client';
import { Alert } from '@crew/ui';
import { useEffect, useRef, useState } from 'react';
import { fromMasterAction } from '../auth-actions';

export function OpenSession() {
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = window.location.hash.slice(1);
    // Taken out of the address at once, so it is not left in the history or copied with it.
    window.history.replaceState(null, '', '/from-master');
    void fromMasterAction(code).then(
      (r) => (r.ok ? window.location.replace('/') : setError(r.message)),
      () => setError('The Console could not be reached. Try again from the Master Console.'),
    );
  }, []);
  return error ? (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">You are not signed in</h1>
      <Alert tone="warning">{error}</Alert>
      <p className="text-sm text-fg-muted">Go back to the Master Console and open SampCrew from there again, or <a className="font-medium text-accent hover:underline" href="/login">sign in here</a>.</p>
    </div>
  ) : (
    <div role="status">
      <h1 className="text-lg font-semibold">Signing you in</h1>
      <p className="text-sm text-fg-muted">You are coming from the Master Console. This takes a moment.</p>
    </div>
  );
}
