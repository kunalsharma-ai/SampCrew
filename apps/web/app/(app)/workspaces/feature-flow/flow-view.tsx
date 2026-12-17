'use client';
import { FLOW_LEVEL_LABEL, type FeatureFlowRow, type FeatureFlowTrace, type FeatureFlowView, type FlowLevel } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, FeatureFlowBoard, FlowLadder, FlowTraceSteps, Select } from '@crew/ui';
import { Lock, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import Link from '@/components/app-link';
import { flowSwitchAction, flowTraceAction } from '../actions';

const LEVELS: FlowLevel[] = ['super', 'hr', 'employee'];

/** The Super Workspace's Feature flow board with the trace dialog and the one switch. */
export function FlowView({ view }: { view: FeatureFlowView }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ row: FeatureFlowRow; level: FlowLevel; trace: FeatureFlowTrace | null } | null>(null);
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string; changed?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const hr = view.hrWorkspaceId;
  const show = (row: FeatureFlowRow, level: FlowLevel) => {
    setOpen({ row, level, trace: null });
    start(async () => {
      const r = await flowTraceAction(row.key, level, hr);
      if (r.ok && r.data) setOpen({ row, level, trace: r.data });
    });
  };
  const flip = (on: boolean) => open && start(async () => {
    const r = await flowSwitchAction(open.row.key, open.level, on, hr);
    if (r.ok && r.data) {
      setOpen({ ...open, trace: r.data.trace });
      setFlash({ tone: 'success', text: `${open.row.name}, ${FLOW_LEVEL_LABEL[open.level]}: ${r.message}`, changed: r.data.changed });
      router.refresh();
    } else setFlash({ tone: 'danger', text: r.message ?? 'Could not change it.' });
  });
  const trace = open?.trace;
  const sync = view.sync;
  return (
    <div className="grid gap-5">
      <FlowLadder rows={view.rows} levels={LEVELS} />
      {sync && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="flow-sync">
          <RefreshCw className="size-3.5" aria-hidden />
          {sync.failed ? <Badge tone="danger">{sync.failed} change{sync.failed === 1 ? '' : 's'} not delivered</Badge> : <Badge tone="success">All changes delivered</Badge>}
          Changes reach every open screen and phone within seconds. <Link className="text-accent hover:underline" href="/settings/sync-status">Sync status</Link>
        </p>
      )}
      {flash && (
        <Alert tone={flash.tone} data-testid="flow-flash">
          {flash.text}
          {flash.changed?.length ? <ul className="mt-1 list-disc pl-5 text-xs">{flash.changed.map((c) => <li key={c}>{c}</li>)}</ul> : null}
        </Alert>
      )}
      <FeatureFlowBoard rows={view.rows} levels={LEVELS} onOpen={show}
        toolbar={view.hrWorkspaces.length ? (
          <label className="flex items-center gap-2 text-xs text-fg-muted">
            HR Workspace
            <Select className="w-48" value={hr ?? ''} aria-label="Show for HR Workspace" data-testid="flow-hr"
              onChange={(e) => router.push(e.target.value ? `/workspaces/feature-flow?hr=${e.target.value}` : '/workspaces/feature-flow')}>
              <option value="">Whole company</option>
              {view.hrWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </label>
        ) : undefined} />
      {open && (
        <Dialog open onClose={() => setOpen(null)} size="md" title={`${open.row.name}: ${FLOW_LEVEL_LABEL[open.level]}`}
          description={trace ? (trace.on ? 'It reaches this level. Every setting on its way is on.' : 'It does not reach this level yet. The red steps are in the way.') : 'Checking every setting…'}
          footer={trace ? (
            <>
              <Button variant="ghost" onClick={() => setOpen(null)}>Close</Button>
              {trace.on && open.level !== 'super' && <Button variant="secondary" disabled={pending || trace.locked} onClick={() => flip(false)} data-testid="flow-off">Switch off for {FLOW_LEVEL_LABEL[open.level]}</Button>}
              {!trace.on && trace.fixable && <Button disabled={pending} onClick={() => flip(true)} data-testid="flow-on">Turn on for {FLOW_LEVEL_LABEL[open.level]}</Button>}
            </>
          ) : undefined}>
          <div className="grid gap-3" data-testid="flow-dialog">
            {trace?.locked && <Alert tone="info"><Lock className="mr-1 inline size-3.5" aria-hidden />The Console Admin locked this for your company. Only the Console changes it.</Alert>}
            {trace && !trace.on && !trace.fixable && !trace.locked && <Alert tone="warning">A Console Admin setting or your plan keeps it off. Only the Console Admin (SAMPLEDGE) can change that; ask through Support.</Alert>}
            {trace && !trace.on && trace.fixable && <Alert tone="info">One click turns on every setting in the way below the Console (sections, HR Workspace modules, Workspace Permissions, menu). Nothing else changes.</Alert>}
            {trace ? <FlowTraceSteps trace={trace} linkFor={(href, label) => <Link className="font-medium text-accent hover:underline" href={href}>{label}</Link>} /> : <p className="text-sm text-fg-muted">Loading…</p>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
