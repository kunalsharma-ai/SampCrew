'use client';
import type { WorkspaceAccessMap } from '@crew/contracts';
import { Badge, Card, CardBody, cn } from '@crew/ui';
import { ArrowRight, CheckCircle2, CircleDashed, Clock, Layers, MousePointerClick, RefreshCw, ShieldCheck, ToggleRight, TriangleAlert } from 'lucide-react';
import Link from '@/components/app-link';
import { useRefreshOn } from '@/components/live';
import { useEffect, useState } from 'react';
import type { TabExplanation } from '@/lib/permission-centre';

/** One menu group as the permission centre shows it: each tab with its plain explanation. */
export interface ExplorerGroup {
  label: string;
  tabs: TabExplanation[];
}

const NEED_LABEL: Record<TabExplanation['needs'][number]['kind'], string> = { module: 'Module', switch: 'Permission', section: 'Section' };

/**
 * The menu a workspace sees, exactly as it is built for them, with every tab explained: click a tab on the left and
 * the right says which screen it opens, what that screen is for, and which module, permission or section puts it there.
 */
export function MenuExplorer({ groups, title, testId = 'menu-explorer' }: { groups: ExplorerGroup[]; title: string; testId?: string }) {
  const first = groups[0]?.tabs[0]?.href ?? null;
  const [selected, setSelected] = useState<string | null>(first);
  const all = groups.flatMap((g) => g.tabs);
  const tab = all.find((t) => t.href === selected) ?? all[0];
  if (!tab) return <p className="text-[0.8125rem] text-fg-muted">Nothing is in this menu yet: give a module or a section first.</p>;
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]" data-testid={testId}>
      <nav aria-label={title} className="crew-ws-menu max-h-[28rem] overflow-y-auto rounded-xl border border-border bg-bg-subtle/40 p-2">
        {groups.map((g) => (
          <div key={g.label} className="mb-2 last:mb-0">
            <div className="px-2 pb-1 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wide text-fg-subtle">{g.label}</div>
            <ul className="space-y-0.5">
              {g.tabs.map((t) => (
                <li key={t.href}>
                  <button type="button" onClick={() => setSelected(t.href)} aria-current={t.href === tab.href ? 'true' : undefined} data-testid={`explore-${t.href}`}
                    className={cn('w-full truncate rounded-lg px-2 py-1.5 text-left text-[0.8125rem] transition-colors', t.href === tab.href ? 'bg-accent text-accent-fg shadow-card' : 'text-fg hover:bg-surface')}>
                    {t.path}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <Card className="min-w-0 self-start" data-testid={`${testId}-detail`}>
        <CardBody className="space-y-3">
          <div className="flex items-start gap-2">
            <MousePointerClick className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p className="min-w-0 text-[0.8125rem]">
              When they click <span className="font-semibold">{tab.path}</span> in their menu, this screen opens:
              <code className="ml-1 break-all rounded bg-bg-subtle px-1.5 py-0.5 text-[0.75rem]">{tab.href}</code>
            </p>
          </div>
          <div className="rounded-lg bg-bg-subtle/60 p-3 text-[0.8125rem]">
            <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">What it is for</div>
            <p className="mt-0.5">{tab.what}</p>
            {tab.how && <><div className="mt-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">How they use it</div><p className="mt-0.5">{tab.how}</p></>}
          </div>
          {tab.needs.length > 0 && (
            <div>
              <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">Why it is in their menu</div>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {tab.needs.map((n) => <li key={`${n.kind}:${n.label}`}><Badge tone={n.kind === 'module' ? 'info' : n.kind === 'switch' ? 'accent' : 'success'}>{NEED_LABEL[n.kind]}: {n.label}</Badge></li>)}
              </ul>
              <p className="mt-1.5 text-[0.6875rem] text-fg-subtle">Take any of these away and the tab leaves their menu; the screen then refuses them too.</p>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

/** A number at the top of a workspace: what it has, out of what it could have. */
export function Stat({ label, value, hint, href, tone = 'neutral', testId, icon }: { label: string; value: string | number; hint?: string; href?: string; tone?: 'neutral' | 'good' | 'warn'; testId: string; icon?: React.ReactNode }) {
  const body = (
    <div className={cn('h-full rounded-xl border p-3 transition-colors', tone === 'good' ? 'border-success/30 bg-success-subtle/40' : tone === 'warn' ? 'border-warning/40 bg-warning-subtle/40' : 'border-border bg-surface', href && 'hover:border-accent')}>
      <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-fg-muted">{icon}{label}</div>
      <div className="mt-1 text-xl font-semibold tabular" data-testid={testId}>{value}</div>
      {hint && <div className="text-[0.6875rem] text-fg-subtle">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

/** What a workspace has, in four numbers. */
export function Summary({ map, tabs, people, base }: { map: WorkspaceAccessMap; tabs: number; people?: number; base: string }) {
  const given = map.modules.filter((m) => m.state === 'given').length;
  const pending = map.modules.filter((m) => m.state === 'not_given').length;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="centre-summary">
      <Stat testId="stat-modules" label="Modules given" value={`${given} of ${given + pending}`} hint={pending ? `${pending} not given yet` : 'Everything your plan has'} href={`${base}tab=modules`} tone={pending ? 'neutral' : 'good'} icon={<Layers className="size-3.5" aria-hidden />} />
      <Stat testId="stat-switches" label="Permissions on" value={`${map.switches.on} of ${map.switches.total}`} hint={map.switches.updatedAt ? `Changed ${new Date(map.switches.updatedAt).toLocaleDateString()}${map.switches.updatedBy ? ` by ${map.switches.updatedBy}` : ''}` : 'Defaults, never changed'} href={`${base}tab=permissions`} icon={<ToggleRight className="size-3.5" aria-hidden />} />
      <Stat testId="stat-tabs" label="Tabs in their menu" value={tabs} hint="Click one below to see what it opens" icon={<ShieldCheck className="size-3.5" aria-hidden />} />
      {people !== undefined
        ? <Stat testId="stat-people" label="People" value={people} hint="Employees it looks after" href={`${base}tab=people`} icon={<CheckCircle2 className="size-3.5" aria-hidden />} />
        : <Stat testId="stat-sections" label="Sections" value={map.sections.length} hint="Predefined for every Employee Workspace" href={`${base}tab=sections`} icon={<CheckCircle2 className="size-3.5" aria-hidden />} />}
    </div>
  );
}

/** Modules the company has but this workspace does not get yet, with what giving each would add to its menu. */
export function NotGiven({ items, href }: { items: { key: string; name: string; group: string; adds: string[] }[]; href?: string }) {
  if (!items.length) return <p className="flex items-center gap-1.5 text-[0.8125rem] text-success"><CheckCircle2 className="size-4" aria-hidden /> Nothing pending: it has every module your plan has.</p>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2" data-testid="not-given">
      {items.map((m) => (
        <li key={m.key} className="flex items-start gap-2 rounded-lg border border-dashed border-border p-3" data-testid={`not-given-${m.key}`}>
          <CircleDashed className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-[0.8125rem] font-medium">{m.name} <span className="font-normal text-fg-subtle">· {m.group}</span></div>
            <p className="break-words text-[0.6875rem] text-fg-muted">{m.adds.length ? <>Giving it adds: {m.adds.slice(0, 4).join(', ')}{m.adds.length > 4 ? ` and ${m.adds.length - 4} more` : ''}</> : 'Works inside other screens (no tab of its own).'}</p>
          </div>
          {href && <Link href={`${href}#feature-${m.key}`} className="shrink-0 text-[0.75rem] font-medium text-accent hover:underline">Give</Link>}
        </li>
      ))}
    </ul>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return null;
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} seconds ago`;
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} hours ago`;
  return new Date(iso).toLocaleDateString();
};

/**
 * Whether every change has reached this workspace. Listens for changes too: when someone (the Console, another Super
 * Workspace admin) changes access, this page reloads by itself.
 */
export function SyncBadge({ sync }: { sync: WorkspaceAccessMap['sync'] }) {
  useRefreshOn(['access.changed']);
  // "2 minutes ago" depends on the clock: worked out in the browser only, so the server's page and the browser agree.
  const [since, setSince] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setSince(ago(sync.lastDeliveredAt));
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, [sync.lastDeliveredAt]);
  const state = sync.failed ? 'failed' : sync.waiting ? 'waiting' : 'ok';
  return (
    <Link href="/settings/sync-status" data-testid="sync-badge" data-state={state}
      className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.75rem] font-medium', state === 'ok' ? 'border-success/40 bg-success-subtle text-success' : state === 'waiting' ? 'border-warning/40 bg-warning-subtle text-warning' : 'border-danger/40 bg-danger-subtle text-danger')}>
      {state === 'ok' ? <RefreshCw className="size-3.5" aria-hidden /> : state === 'waiting' ? <Clock className="size-3.5" aria-hidden /> : <TriangleAlert className="size-3.5" aria-hidden />}
      {state === 'ok' ? `In sync${since ? ` · last change reached everyone ${since}` : ''}` : state === 'waiting' ? `${sync.waiting} change${sync.waiting > 1 ? 's' : ''} on the way` : `${sync.failed} change${sync.failed > 1 ? 's' : ''} did not arrive: retry`}
      <ArrowRight className="size-3" aria-hidden />
    </Link>
  );
}
