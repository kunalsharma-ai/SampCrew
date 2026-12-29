'use client';
import type { LopTemplateView } from '@crew/contracts';
import { Alert, Badge, Card, CardHeader, Switch } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setLopTemplateAction } from '@/app/(console)/actions';

/**
 * The company's common unpaid leave (loss of pay) template, switched from the Console (29 December 2026, Kunal): the
 * whole company or one HR Workspace's people. They apply without any leave quota; every day is loss of pay. The
 * company's HR manager can switch it too, from Leave management in HR Workspace.
 */
export function LopTemplatePanel({ tenantId, data, canManage }: { tenantId: string; data: LopTemplateView; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const flip = (enabled: boolean, hrWorkspaceId: string | null) => start(async () => {
    const r = await setLopTemplateAction(tenantId, { enabled, hrWorkspaceId });
    setFlash({ tone: r.ok ? 'success' : 'danger', text: r.message ?? 'Saved.' });
    if (r.ok) router.refresh();
  });
  const on = data.enabledForAll || data.hrWorkspaces.some((h) => h.enabled);
  return (
    <Card data-testid="console-lop-template">
      <CardHeader
        title={<span className="flex flex-wrap items-center gap-2">{data.name} <Badge>{data.code}</Badge> <Badge tone="info">Common leave template</Badge> <Badge tone={on ? 'success' : 'neutral'} dot>{on ? 'On' : 'Off'}</Badge></span>}
        description="People it is switched on for apply for unpaid leave without any leave quota. Every day shows as LWP in attendance and is deducted from salary as loss of pay. The company's HR manager can switch it too."
      />
      <div className="grid gap-3 px-5 pb-5">
        {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
        <ul className="divide-y divide-border rounded-md border border-border">
          <li className="flex items-center justify-between gap-3 px-4 py-3">
            <div><div className="font-medium text-fg">Whole company</div><div className="text-xs text-fg-subtle">Everyone in this workspace.</div></div>
            <Switch checked={data.enabledForAll} onChange={(v) => flip(v, null)} disabled={!canManage || pending} label="Unpaid leave for the whole company" testId="console-lop-all" />
          </li>
          {data.hrWorkspaces.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div><div className="font-medium text-fg">HR Workspace: {h.name}</div><div className="text-xs text-fg-subtle">{data.enabledForAll ? 'On through the whole company switch.' : 'Only this HR Workspace’s people.'}</div></div>
              <Switch checked={h.enabled || data.enabledForAll} onChange={(v) => flip(v, h.id)} disabled={!canManage || pending || data.enabledForAll} label={`Unpaid leave for ${h.name}`} testId={`console-lop-${h.id}`} />
            </li>
          ))}
        </ul>
        <div className="text-xs text-fg-subtle">This year: {data.approvedDays} days approved · {data.pendingDays} days waiting{data.changedBy.at ? ` · last switched by ${data.changedBy.level === 'console' ? 'SAMPLEDGE Console' : data.changedBy.name ?? 'the HR manager'}` : ''}</div>
      </div>
    </Card>
  );
}
