'use client';
import { Button } from '@crew/ui';
import { MessagesSquare } from 'lucide-react';
import { useState } from 'react';
import { companyChatAction } from './actions';

/**
 * Console admin <-> a company's Super Workspace, in SampConnect (v2 rule 13): the admin is a guest of the company's
 * organization. The empty tab opens before the request so pop-up blockers let it through, then follows the one-use
 * address; it never gets a handle back to the Console (opener = null).
 */
export function SamConnectChatButton({ tenantId, label = 'Chat', size = 'sm' }: { tenantId: string; label?: string; size?: 'sm' | 'md' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setError(null);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setBusy(true);
    const r = await companyChatAction(tenantId);
    setBusy(false);
    if (r.ok && r.data) {
      if (tab) tab.location.href = r.data.url;
      else setError('Your browser blocked the new tab. Allow pop-ups for the Console and try again.');
    } else {
      tab?.close();
      setError(r.ok ? 'SampConnect could not be opened.' : r.message);
    }
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <Button size={size} variant="secondary" onClick={() => void open()} loading={busy} data-testid="sam-connect-company-chat">
        <MessagesSquare className="size-3.5" aria-hidden /> {label}
      </Button>
      {error && <span role="alert" className="text-[12px] text-danger">{error}</span>}
    </span>
  );
}
