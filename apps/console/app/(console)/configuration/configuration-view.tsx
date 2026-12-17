'use client';
import { FLOW_LEVEL_LABEL, type FeatureFlowRow, type FeatureFlowTrace, type FeatureFlowView, type FlowLevel, type PlatformFeatureState } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, FeatureFlowBoard, FlowLadder, FlowTraceSteps, Input, Select, Switch, Textarea } from '@crew/ui';
import { Archive, Lock, RefreshCw, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { consoleSwitchAction, setCompanyAction, setLabelAction, setLockAction, traceAction } from './actions';

export interface ConsoleRow { key: string; platformState: PlatformFeatureState; archived: boolean; override: boolean | null }

const LEVELS: FlowLevel[] = ['super', 'hr', 'employee'];
type View = FeatureFlowView & { console: ConsoleRow[]; tenant: { id: string; name: string } };

/** The Console's board for one company: names, locks, the company switch, archive, and the flow switch per level. */
export function ConfigurationView({ view, tenants, canEdit }: { view: View; tenants: { id: string; name: string; plan: string | null }[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<{ tone: 'success' | 'danger'; text: string; changed?: string[] } | null>(null);
  const [open, setOpen] = useState<{ row: FeatureFlowRow; level: FlowLevel } | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [trace, setTrace] = useState<FeatureFlowTrace | null>(null);
  const loadTrace = (key: string, level: FlowLevel) => { void traceAction(view.tenant.id, key, level, view.hrWorkspaceId).then((r) => setTrace(r.ok && r.data ? r.data : null)); };
  const consoleOf = new Map(view.console.map((c) => [c.key, c]));
  const rows = view.rows.filter((r) => showArchived || !consoleOf.get(r.key)?.archived);
  const tenant = view.tenant.id;
  const hr = view.hrWorkspaceId;
  const done = (r: { ok: boolean; message?: string; data?: unknown }, changed?: string[]) => {
    setFlash({ tone: r.ok ? 'success' : 'danger', text: r.message ?? (r.ok ? 'Saved.' : 'Could not save.'), changed });
    if (r.ok) router.refresh();
    if (open) loadTrace(open.row.key, open.level);
  };
  const show = (row: FeatureFlowRow, level: FlowLevel) => {
    setOpen({ row, level });
    setName(row.name === row.defaultName ? '' : row.name);
    setDescription(row.description ?? '');
    setTrace(null);
    loadTrace(row.key, level);
  };
  const go = (fn: () => Promise<void>) => start(fn);
  const current = open ? view.rows.find((r) => r.key === open.row.key) ?? open.row : null;
  const c = current ? consoleOf.get(current.key) : undefined;
  const cell = current && open ? current.levels[open.level] : null;

  const extra = (r: FeatureFlowRow) => {
    const x = consoleOf.get(r.key);
    if (!x) return null;
    return (
      <div className="flex flex-wrap items-center gap-1">
        {x.archived ? <Badge tone="neutral">Archived</Badge> : x.platformState === 'off' ? <Badge tone="danger">Off everywhere</Badge> : x.platformState === 'pending' ? <Badge tone="warning">Pending</Badge> : null}
        {x.override === false && <Badge tone="danger">Off here</Badge>}
        {x.override === true && <Badge tone="info">Given here</Badge>}
        {!x.archived && x.platformState === 'active' && x.override === null && <span className="text-xs text-fg-muted">Follows plan</span>}
      </div>
    );
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-4 shadow-card">
        <label className="grid gap-1 text-xs font-medium text-fg-muted">
          Company
          <Select className="w-72" value={tenant} data-testid="config-tenant" onChange={(e) => router.push(`/configuration?t=${e.target.value}`)}>
            {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}{t.plan ? ` (${t.plan})` : ''}</option>)}
          </Select>
        </label>
        {view.hrWorkspaces.length > 0 && (
          <label className="grid gap-1 text-xs font-medium text-fg-muted">
            HR Workspace
            <Select className="w-56" value={hr ?? ''} data-testid="config-hr" onChange={(e) => router.push(`/configuration?t=${tenant}${e.target.value ? `&hr=${e.target.value}` : ''}`)}>
              <option value="">Whole company</option>
              {view.hrWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </label>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-fg-muted">
          {view.sync && (
            <span className="inline-flex items-center gap-1.5" data-testid="config-sync">
              <RefreshCw className="size-3.5" aria-hidden />
              {view.sync.failed ? <Badge tone="danger">{view.sync.failed} not delivered</Badge> : <Badge tone="success">Synced</Badge>}
              <Link className="text-accent hover:underline" href={`/sync?tenantId=${tenant}`}>Sync status</Link>
            </span>
          )}
          <Switch checked={showArchived} onChange={setShowArchived} label="Show archived" testId="config-archived" />
          <span>Show archived</span>
        </div>
      </div>
      <FlowLadder rows={rows} levels={LEVELS} />
      {flash && (
        <Alert tone={flash.tone} data-testid="config-flash">
          {flash.text}
          {flash.changed?.length ? <ul className="mt-1 list-disc pl-5 text-xs">{flash.changed.map((x) => <li key={x}>{x}</li>)}</ul> : null}
        </Alert>
      )}
      {!canEdit && <Alert tone="info">You can look. Changing names, locks and switches needs the access management capability.</Alert>}
      <FeatureFlowBoard rows={rows} levels={LEVELS} onOpen={show} extra={extra} extraLabel="Console" testId="config-board" />
      {open && current && cell && (
        <Dialog open onClose={() => setOpen(null)} size="lg" title={`${current.name}: ${FLOW_LEVEL_LABEL[open.level]} of ${view.tenant.name}`}
          description={cell.on ? 'It reaches this level.' : `Off: ${cell.blockedBy?.label ?? ''}.`}
          footer={<Button variant="ghost" onClick={() => setOpen(null)}>Close</Button>}>
          <div className="grid gap-5 md:grid-cols-2" data-testid="config-dialog">
            <section className="grid content-start gap-3">
              <h3 className="text-sm font-semibold">On its way to {FLOW_LEVEL_LABEL[open.level]}</h3>
              {trace ? <FlowTraceSteps trace={trace} /> : <p className="text-sm text-fg-muted">Checking every setting…</p>}
              {canEdit && open.level !== 'super' && (
                <div className="flex flex-wrap gap-2">
                  {!cell.on && <Button size="sm" disabled={pending} data-testid="config-on" onClick={() => go(async () => { const r = await consoleSwitchAction(tenant, current.key, open.level, true, hr); done(r, r.ok ? r.data?.changed : undefined); })}>Turn on for {FLOW_LEVEL_LABEL[open.level]}</Button>}
                  {cell.on && <Button size="sm" variant="secondary" disabled={pending} data-testid="config-off" onClick={() => go(async () => { const r = await consoleSwitchAction(tenant, current.key, open.level, false, hr); done(r, r.ok ? r.data?.changed : undefined); })}>Switch off for {FLOW_LEVEL_LABEL[open.level]}</Button>}
                </div>
              )}
              <p className="text-xs text-fg-muted">The Console's switch passes every Super Workspace and HR Workspace setting, locks included. The plan and the whole-application switch still apply.</p>
            </section>
            <section className="grid content-start gap-4">
              <div className="grid gap-2 rounded-lg border border-border p-3">
                <h3 className="text-sm font-semibold">This company</h3>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm"><Lock className="mr-1 inline size-3.5" aria-hidden />Locked (the company cannot change it)</span>
                  <Switch checked={trace?.locked ?? current.locked} disabled={!canEdit || pending} label={`Lock ${current.name}`} testId="config-lock"
                    onChange={(v) => go(async () => done(await setLockAction(tenant, current.key, v)))} />
                </div>
                <label className="grid gap-1 text-xs text-fg-muted">
                  Console switch for this company
                  <Select value={c?.override === null || c?.override === undefined ? 'plan' : c.override ? 'on' : 'off'} disabled={!canEdit || pending} data-testid="config-company"
                    onChange={(e) => go(async () => done(await setCompanyAction(tenant, current.key, e.target.value === 'plan' ? null : e.target.value === 'on')))}>
                    <option value="plan">Follow the plan</option>
                    {!current.parent && <option value="on">On (beyond the plan)</option>}
                    <option value="off">Off for this company</option>
                  </Select>
                </label>
              </div>
              <div className="grid gap-2 rounded-lg border border-border p-3">
                <h3 className="text-sm font-semibold">Every company</h3>
                <label className="grid gap-1 text-xs text-fg-muted">
                  Name (empty: SampCrew&rsquo;s name, {current.defaultName})
                  <Input value={name} maxLength={60} placeholder={current.defaultName} disabled={!canEdit} onChange={(e) => setName(e.target.value)} data-testid="config-name" />
                </label>
                <label className="grid gap-1 text-xs text-fg-muted">
                  Description
                  <Textarea rows={2} value={description} maxLength={300} disabled={!canEdit} onChange={(e) => setDescription(e.target.value)} data-testid="config-description" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={!canEdit || pending || (name.trim() && name.trim().length < 2) || false} data-testid="config-save-name"
                    onClick={() => go(async () => done(await setLabelAction({ key: current.key, name: name.trim() || null, description: description.trim() || null })))}>Save name</Button>
                  {c?.archived ? (
                    <Button size="sm" variant="secondary" disabled={!canEdit || pending} data-testid="config-restore" onClick={() => go(async () => done(await setLabelAction({ key: current.key, archived: false })))}><RotateCcw className="size-3.5" aria-hidden /> Restore</Button>
                  ) : !current.core || current.parent ? (
                    <Button size="sm" variant="secondary" disabled={!canEdit || pending} data-testid="config-archive" onClick={() => go(async () => done(await setLabelAction({ key: current.key, archived: true })))}><Archive className="size-3.5" aria-hidden /> Archive</Button>
                  ) : null}
                </div>
                <p className="text-xs text-fg-muted">A company&rsquo;s own menu names (set by its Super Workspace) still win in its menus.</p>
              </div>
            </section>
          </div>
        </Dialog>
      )}
    </div>
  );
}
