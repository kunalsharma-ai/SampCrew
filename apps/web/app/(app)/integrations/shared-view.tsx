'use client';
import { Badge, Card, CardBody, cn } from '@crew/ui';
import { useState } from 'react';
import { TryIt } from '../settings/integrations/connections/[id]/connection-detail';
import { ConnStatus } from '../settings/integrations/hub-parts';

export interface SharedItem { id: string; name: string; provider: string; providerName: string; status: string; can: 'use' | 'full'; actions: ('message' | 'call')[]; toLabel: string | null }

export function SharedView({ items }: { items: SharedItem[] }) {
  const [open, setOpen] = useState<string>(items[0]!.id);
  const current = items.find((i) => i.id === open) ?? items[0]!;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="grid content-start gap-2" role="list">
        {items.map((i) => (
          <button key={i.id} type="button" role="listitem" data-testid={`shared-${i.provider}`} onClick={() => setOpen(i.id)} className="text-left">
            <Card className={cn('transition', i.id === open ? 'border-accent' : 'hover:border-border-strong')}>
              <CardBody className="pt-4">
                <div className="flex items-center justify-between gap-2"><span className="font-medium text-fg">{i.name}</span><ConnStatus status={i.status} /></div>
                <div className="mt-1 flex items-center gap-2 text-xs text-fg-muted">{i.providerName} <Badge>{i.can === 'full' ? 'Full use' : i.actions.includes('call') ? 'Read-only calls' : 'Send messages'}</Badge></div>
              </CardBody>
            </Card>
          </button>
        ))}
      </div>
      <div className="lg:col-span-2">
        <TryIt key={current.id} id={current.id} actions={current.actions} name={current.providerName} toLabel={current.toLabel} />
        {current.can === 'use' && current.actions.includes('call') && <p className="mt-2 text-xs text-fg-subtle">Shared with you for reading: GET calls only.</p>}
      </div>
    </div>
  );
}
