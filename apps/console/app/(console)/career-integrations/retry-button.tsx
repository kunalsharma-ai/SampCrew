'use client';
import { Button } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { retryCareerSyncAction } from '../actions';

export function RetryButton({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <Button size="sm" variant="secondary" loading={pending} onClick={() => start(async () => { const r = await retryCareerSyncAction(tenantId); setMsg(r.ok ? r.message ?? 'Queued again.' : r.message); router.refresh(); })}>Retry</Button>
      {msg && <span className="text-xs text-fg-muted" role="status">{msg}</span>}
    </span>
  );
}
