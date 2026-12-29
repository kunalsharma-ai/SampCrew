'use client';
import type { LopTemplateView } from '@crew/contracts';
import { Alert, Badge, Card, CardHeader, Switch } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { setLopTemplateAction } from './actions';

/**
 * The common unpaid leave (loss of pay) template (29 December 2026, Kunal). Nobody assigns a quota for it: the people
 * it is switched on for apply for it directly and every day comes off pay as loss of pay. Only the HR manager (HR
 * Workspace) or SAMPLEDGE Console switches it on, for the whole company or one HR Workspace's people; the Super
 * Workspace sees where it is on. The API checks every switch again.
 */
export function LopTemplateCard({ data }: { data: LopTemplateView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const flip = (enabled: boolean, hrWorkspaceId: string | null) => start(async () => {
    const r = await setLopTemplateAction({ enabled, hrWorkspaceId });
    setNotice(r.ok ? { tone: 'success', text: `${data.name} switched ${enabled ? 'on' : 'off'}${hrWorkspaceId ? ` for ${data.hrWorkspaces.find((h) => h.id === hrWorkspaceId)?.name ?? 'the HR Workspace'}` : ' for the whole company'}` } : { tone: 'danger', text: r.message ?? 'Something went wrong' });
    if (r.ok) router.refresh();
  });
  const onAnywhere = data.enabledForAll || data.hrWorkspaces.some((h) => h.enabled);
  const by = data.changedBy.at ? `Last switched by ${data.changedBy.level === 'console' ? 'SAMPLEDGE Console' : data.changedBy.name ?? 'the HR manager'} on ${new Date(data.changedBy.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}` : null;
  return (
    <Card data-testid="lop-template">
      <CardHeader
        title={<span className="flex flex-wrap items-center gap-2">{data.name} <Badge>{data.code}</Badge> <Badge tone="info">Common template</Badge> <span data-testid="lop-state"><Badge tone={onAnywhere ? 'success' : 'neutral'} dot>{onAnywhere ? 'On' : 'Off'}</Badge></span></span>}
        description="No leave quota is needed. People it is switched on for apply for it from Leave on the web or the phone app; every day is unpaid, shows as LWP in attendance and is deducted from salary as loss of pay."
      />
      <div className="grid gap-3 px-5 pb-5">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {!data.canSwitch && <Alert tone="info">Only the HR manager (HR Workspace) or SAMPLEDGE Console can switch unpaid leave on or off.</Alert>}
        <ul className="divide-y divide-border rounded-md border border-border">
          <li className="flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <div className="font-medium">Whole company</div>
              <div className="text-xs text-fg-subtle">Everyone in the company can apply for it.</div>
            </div>
            <Switch checked={data.enabledForAll} onChange={(v) => flip(v, null)} disabled={pending || !data.canSwitchAll} label="Unpaid leave for the whole company" testId="lop-switch-all" />
          </li>
          {data.hrWorkspaces.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <div className="font-medium">HR Workspace: {h.name}</div>
                <div className="text-xs text-fg-subtle">{data.enabledForAll ? 'Already on through the whole company switch.' : 'Only this HR Workspace’s people.'}</div>
              </div>
              <Switch checked={h.enabled || data.enabledForAll} onChange={(v) => flip(v, h.id)} disabled={pending || !h.canSwitch || data.enabledForAll} label={`Unpaid leave for ${h.name}`} testId={`lop-switch-${h.id}`} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-subtle">
          <span data-testid="lop-days">This year: {data.approvedDays} days approved · {data.pendingDays} days waiting</span>
          {by && <span>{by}</span>}
        </div>
      </div>
    </Card>
  );
}
