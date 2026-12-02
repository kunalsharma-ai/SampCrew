'use client';
import { ORG_NODE_LABEL, ORG_NODE_STYLE, type OrgChartView, type OrgNodeView } from '@crew/contracts';
import { Alert, Button, Checkbox, Dialog, Field, Input, cn } from '@crew/ui';
import { Building2, ChevronDown, ChevronRight, Crown, Expand, GitBranch, LayoutList, LocateFixed, Minimize2, Network, Pencil, Plus, Search, Sparkles, Star, Users, Wand2, ZoomIn, ZoomOut } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useDeleteRetry } from '@/components/delete-guard';
import { RoleTags, TAG_ICONS, TONE_CLASS } from '@/components/role-tags';
import { RoleTagsEditor } from '@/components/role-tags-editor';
import { photoUrl } from '@/lib/photo';
import { generateChartAction, moveNodeAction, removeNodeAction, saveChartSettingsAction } from './actions';
import { NodeCard, TONE_HEX, type CardActions } from './node-card';
import { MoveDialog, NodeEditor, RemoveDialog } from './node-editor';
import { TagSetupButton } from './tag-setup';

type View = 'tree' | 'list';

/**
 * The Organization Hierarchy (1 December 2026, Kunal): an animated tree of the company, from the founders and CEO
 * through directors and departments to managers and employees, with photos, designations and role tags. Everyone in
 * every workspace sees it; the Super Workspace (or an HR Workspace it handed it to) builds it right here.
 */
export function OrgHierarchyView({ chart, departments, canOpenProfiles }: { chart: OrgChartView; departments: { id: string; name: string }[]; canOpenProfiles: boolean }) {
  const router = useRouter();
  const nodes = chart.nodes;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const children = useMemo(() => {
    const m = new Map<string | null, OrgNodeView[]>();
    for (const n of nodes) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n]);
    for (const list of m.values()) list.sort((a, b) => a.order - b.order);
    return m;
  }, [nodes]);
  const depthOf = useMemo(() => {
    const d = new Map<string, number>();
    const walk = (parent: string | null, depth: number) => { for (const c of children.get(parent) ?? []) { d.set(c.id, depth); walk(c.id, depth + 1); } };
    walk(null, 0);
    return d;
  }, [children]);

  const [view, setView] = useState<View>('tree');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(nodes.length > 60 ? nodes.filter((n) => (depthOf.get(n.id) ?? 0) >= 2 && (children.get(n.id)?.length ?? 0) > 0).map((n) => n.id) : []));
  const [zoom, setZoom] = useState(1);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const [open, setOpen] = useState<OrgNodeView | null>(null);
  const [editor, setEditor] = useState<{ node: OrgNodeView | null; parent: OrgNodeView | null } | null>(null);
  const [moving, setMoving] = useState<OrgNodeView | null>(null);
  const [removing, setRemoving] = useState<OrgNodeView | null>(null);
  const [settings, setSettings] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const withPassword = useDeleteRetry();
  const canvas = useRef<HTMLDivElement>(null);

  // A phone opens the list: the tree is wide.
  useEffect(() => { if (window.matchMedia('(max-width: 640px)').matches) setView('list'); }, []);
  // Open the tree with its top in the middle of the canvas, however wide it is.
  useEffect(() => {
    const el = canvas.current;
    if (view === 'tree' && el) el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
  }, [view, nodes.length]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return nodes.filter((n) => [n.name, n.title, n.person?.department, n.person?.designation, ...(n.person?.roleTags.map((x) => x.label) ?? [])].some((v) => v?.toLowerCase().includes(t))).slice(0, 8);
  }, [q, nodes]);

  /** Opens every box above one, then scrolls to it and makes it pulse. */
  const reveal = (id: string) => {
    const up = new Set<string>();
    for (let cur = byId.get(id)?.parentId ?? null; cur; cur = byId.get(cur)?.parentId ?? null) up.add(cur);
    setCollapsed((c) => new Set([...c].filter((x) => !up.has(x))));
    setFound(id);
    setQ('');
    setTimeout(() => document.getElementById(view === 'tree' ? `oh-${id}` : `ohl-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 80);
    setTimeout(() => setFound(null), 4000);
  };
  const toggle = (id: string) => setCollapsed((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const done = (r: { ok: boolean; message?: string }) => { setNotice(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message ?? 'Something went wrong.' }); if (r.ok) router.refresh(); };

  const actions: CardActions = {
    onOpen: setOpen,
    onToggle: toggle,
    ...(chart.canEdit ? {
      onAdd: (parent: OrgNodeView) => setEditor({ node: null, parent }),
      onEdit: (node: OrgNodeView) => setEditor({ node, parent: null }),
      onMove: setMoving,
      onRemove: setRemoving,
      onShift: (node: OrgNodeView, by: -1 | 1) => {
        const sibs = children.get(node.parentId) ?? [];
        const at = sibs.findIndex((s) => s.id === node.id);
        start(async () => done(await moveNodeAction(node.id, node.parentId, Math.max(0, at + by))));
      },
    } : {}),
  };

  const leaders = nodes.filter((n) => n.kind === 'founder' || n.kind === 'ceo' || n.kind === 'director');
  const depts = nodes.filter((n) => n.kind === 'department');
  const STATS = [
    { label: 'People', value: chart.stats.people, icon: Users, tone: 'sky' },
    { label: 'Departments', value: chart.stats.departments, icon: Building2, tone: 'emerald' },
    { label: 'Leaders', value: chart.stats.leaders, icon: Crown, tone: 'gold' },
    { label: 'Managers & leads', value: chart.stats.managers, icon: Star, tone: 'violet' },
  ];

  const renderTree = (parent: string | null): React.ReactNode => {
    const list = children.get(parent) ?? [];
    if (!list.length) return null;
    return (
      <ul>
        {list.map((n, i) => {
          const kids = children.get(n.id)?.length ?? 0;
          const shut = collapsed.has(n.id);
          const depth = depthOf.get(n.id) ?? 0;
          return (
            <li key={n.id} style={{ '--oh-delay': `${Math.min(depth, 8) * 110}ms` } as React.CSSProperties}>
              <NodeCard n={n} depth={depth} collapsed={shut} kids={kids} found={found === n.id} mine={chart.myNodeId === n.id} actions={actions} first={i === 0} last={i === list.length - 1} />
              {kids > 0 && !shut && renderTree(n.id)}
            </li>
          );
        })}
      </ul>
    );
  };

  const renderList = (parent: string | null, depth: number): React.ReactNode => {
    const list = children.get(parent) ?? [];
    if (!list.length) return null;
    return (
      <ul className={cn('grid gap-1.5', depth > 0 && 'ml-4 border-l-2 border-dashed border-accent/25 pl-3 sm:ml-6 sm:pl-4')}>
        {list.map((n) => {
          const kids = children.get(n.id)?.length ?? 0;
          const shut = collapsed.has(n.id);
          const Icon = TAG_ICONS[ORG_NODE_STYLE[n.kind].icon]!;
          const tone = TONE_CLASS[n.tone] ?? TONE_CLASS.slate!;
          const src = n.person ? photoUrl({ id: n.person.employeeId, photoUpdatedAt: n.person.photoUpdatedAt }) : null;
          return (
            <li key={n.id} className="oh-rise" style={{ '--oh-delay': `${Math.min(depth, 6) * 80}ms` } as React.CSSProperties}>
              <div id={`ohl-${n.id}`} data-testid="oh-list-node" style={{ '--oh-c': TONE_HEX[n.tone] } as React.CSSProperties} className={cn('flex items-center gap-2 rounded-xl border border-border bg-surface-raised p-2 pr-3 shadow-sm', found === n.id && 'oh-found', chart.myNodeId === n.id && 'ring-2 ring-accent')}>
                <button type="button" aria-label={shut ? 'Open' : 'Close'} disabled={!kids} onClick={() => toggle(n.id)} className="grid size-6 shrink-0 place-items-center rounded-md text-fg-subtle hover:bg-bg-subtle disabled:invisible">
                  {shut ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
                </button>
                {src ? <img src={src} alt="" className="size-9 shrink-0 rounded-full object-cover" /> : <span className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br text-white', tone.pill)}><Icon className="size-4" aria-hidden /></span>}
                <button type="button" onClick={() => setOpen(n)} className="min-w-0 flex-1 text-left">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold">{n.name}</span>
                    <RoleTags tags={n.person?.roleTags} size="xs" max={2} />
                  </span>
                  <span className="block truncate text-xs text-fg-muted">{[n.title, n.person?.department].filter(Boolean).join(' · ') || ORG_NODE_LABEL[n.kind]}</span>
                </button>
                {kids > 0 && <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[0.6875rem] font-semibold text-fg-muted">{n.descendants}</span>}
                {chart.canEdit && <button type="button" aria-label={`Edit ${n.name}`} className="grid size-7 place-items-center rounded-md text-fg-subtle hover:bg-bg-subtle hover:text-accent" onClick={() => setEditor({ node: n, parent: null })}><Pencil className="size-3.5" /></button>}
                {chart.canEdit && <button type="button" aria-label={`Add under ${n.name}`} className="grid size-7 place-items-center rounded-md text-fg-subtle hover:bg-bg-subtle hover:text-accent" onClick={() => setEditor({ node: null, parent: n })}><Plus className="size-3.5" /></button>}
              </div>
              {kids > 0 && !shut && <div className="mt-1.5">{renderList(n.id, depth + 1)}</div>}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="grid gap-6" data-testid="org-hierarchy">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700 p-6 text-white shadow-lg sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-72 rounded-full border border-white/15 oh-spin">
          <span className="absolute left-1/2 top-0 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-amber-400 text-amber-950 shadow-lg"><Crown className="size-4" /></span>
          <span className="absolute bottom-6 left-4 grid size-7 place-items-center rounded-full bg-sky-400 text-sky-950 shadow-lg"><Users className="size-3.5" /></span>
          <span className="absolute right-0 top-1/2 grid size-7 place-items-center rounded-full bg-emerald-400 text-emerald-950 shadow-lg"><Building2 className="size-3.5" /></span>
        </div>
        <div aria-hidden className="pointer-events-none absolute -right-4 -top-4 size-40 rounded-full border border-dashed border-white/20" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 left-1/3 size-64 rounded-full bg-fuchsia-400/30 blur-3xl" />
        <div className="relative flex flex-wrap items-start gap-5">
          <span className="oh-float grid size-16 shrink-0 place-items-center rounded-2xl bg-white/15 shadow-inner ring-1 ring-white/30 backdrop-blur"><Network className="size-8" aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70">Organization Hierarchy</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl" data-testid="oh-chart-title">{chart.title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-white/80">{chart.tagline ?? 'Who leads the company, how many departments we have, and who works in each, with their designations.'}</p>
            {chart.updatedAt && <p className="mt-2 text-xs text-white/60">Updated {new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(chart.updatedAt))}{chart.updatedBy ? ` by ${chart.updatedBy}` : ''}</p>}
          </div>
          {chart.canEdit && <span className="flex flex-wrap gap-2"><TagSetupButton /><Button variant="secondary" size="sm" className="bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25" onClick={() => setSettings(true)}><Pencil className="size-3.5" />Title</Button></span>}
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STATS.map((s, i) => (
            <div key={s.label} className="oh-rise flex items-center gap-3 rounded-2xl bg-white/10 p-3 ring-1 ring-white/15 backdrop-blur" style={{ '--oh-delay': `${i * 90}ms` } as React.CSSProperties}>
              <span className={cn('grid size-10 place-items-center rounded-xl bg-gradient-to-br text-white shadow', TONE_CLASS[s.tone]!.pill)}><s.icon className="size-5" aria-hidden /></span>
              <span><span className="block text-2xl font-bold tabular-nums leading-none" data-testid={`oh-stat-${s.label.split(' ')[0]!.toLowerCase()}`}>{s.value}</span><span className="text-xs text-white/75">{s.label}</span></span>
            </div>
          ))}
        </div>
      </section>

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {nodes.length === 0 ? (
        <section className="relative overflow-hidden rounded-3xl border border-dashed border-border p-10 text-center">
          <div className="mx-auto mb-4 grid size-20 place-items-center rounded-3xl bg-gradient-to-br from-indigo-500 to-fuchsia-600 text-white shadow-lg oh-float"><GitBranch className="size-10" aria-hidden /></div>
          <h2 className="text-lg font-semibold">{chart.canEdit ? 'Build your company tree' : 'The hierarchy is not ready yet'}</h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-fg-muted">
            {chart.canEdit ? 'Start from the departments and reporting lines SampCrew already has, then add your founders, directors and department boxes. Or build it box by box.' : 'Your Super Workspace is building it. Once it is ready you will see the founders, directors, departments and everyone in them here.'}
          </p>
          {chart.canEdit && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button onClick={() => setGenerating(true)} data-testid="oh-generate"><Wand2 className="size-4" />Start from reporting lines</Button>
              <Button variant="secondary" onClick={() => setEditor({ node: null, parent: null })} data-testid="oh-add-top"><Plus className="size-4" />Add the first box</Button>
            </div>
          )}
        </section>
      ) : (
        <>
          {(leaders.length > 0 || depts.length > 0) && (
            <section aria-label="At a glance" className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              {leaders.length > 0 && (
                <div className="rounded-2xl border border-border bg-surface-raised p-4">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Crown className="size-4 text-amber-500" aria-hidden />Leadership</div>
                  <ul className="grid gap-2">
                    {leaders.slice(0, 6).map((n) => (
                      <li key={n.id}>
                        <button type="button" onClick={() => reveal(n.id)} className="flex w-full items-center gap-2 rounded-lg p-1.5 text-left hover:bg-bg-subtle">
                          <span className={cn('grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br text-white', (TONE_CLASS[n.tone] ?? TONE_CLASS.slate!).pill)}>{(() => { const I = TAG_ICONS[ORG_NODE_STYLE[n.kind].icon]!; return <I className="size-4" aria-hidden />; })()}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{n.name}</span><span className="block truncate text-xs text-fg-muted">{n.title}</span></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {depts.length > 0 && (
                <div className="rounded-2xl border border-border bg-surface-raised p-4">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Building2 className="size-4 text-emerald-600" aria-hidden />Departments</div>
                  <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {depts.map((d, i) => {
                      const head = (children.get(d.id) ?? []).find((c) => c.kind !== 'department');
                      return (
                        <li key={d.id} className="oh-rise" style={{ '--oh-delay': `${i * 60}ms` } as React.CSSProperties}>
                          <button type="button" onClick={() => reveal(d.id)} className={cn('flex w-full items-center gap-3 rounded-xl bg-gradient-to-br p-3 text-left text-white shadow-sm transition-transform hover:-translate-y-0.5', (TONE_CLASS[d.tone] ?? TONE_CLASS.emerald!).pill)} data-testid="oh-dept-chip">
                            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/20"><Building2 className="size-4" aria-hidden /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold">{d.name}</span>
                              <span className="block truncate text-xs text-white/80">{d.descendants} {d.descendants === 1 ? 'person' : 'people'}{head ? ` · led by ${head.name}` : ''}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Toolbar */}
          <div className="-mx-1 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/90 p-2 shadow-sm backdrop-blur">
            <div className="relative min-w-52 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input aria-label="Find someone in the hierarchy" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a person, title, department or tag" data-testid="oh-search"
                onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) reveal(matches[0].id); }} />
              {matches.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-30 mt-1 grid gap-0.5 rounded-xl border border-border bg-surface-raised p-1 shadow-lg" role="listbox">
                  {matches.map((m) => (
                    <li key={m.id}>
                      <button type="button" role="option" aria-selected={false} onClick={() => reveal(m.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-bg-subtle" data-testid="oh-search-result">
                        <span className={cn('size-2 shrink-0 rounded-full', (TONE_CLASS[m.tone] ?? TONE_CLASS.slate!).dot)} />
                        <span className="min-w-0 flex-1 truncate"><b>{m.name}</b>{m.title ? <span className="text-fg-muted"> · {m.title}</span> : null}</span>
                        <RoleTags tags={m.person?.roleTags} size="xs" max={1} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {chart.myNodeId && <Button size="sm" variant="secondary" onClick={() => reveal(chart.myNodeId!)} data-testid="oh-find-me"><LocateFixed className="size-4" />Find me</Button>}
            <div className="flex rounded-lg bg-bg-subtle p-0.5" role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={view === 'tree'} onClick={() => setView('tree')} className={cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium', view === 'tree' ? 'bg-surface-raised shadow-sm' : 'text-fg-muted')} data-testid="oh-view-tree"><Network className="size-3.5" />Tree</button>
              <button type="button" role="tab" aria-selected={view === 'list'} onClick={() => setView('list')} className={cn('flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium', view === 'list' ? 'bg-surface-raised shadow-sm' : 'text-fg-muted')} data-testid="oh-view-list"><LayoutList className="size-3.5" />List</button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setCollapsed(new Set())} aria-label="Open every branch"><Expand className="size-4" /><span className="hidden sm:inline">Open all</span></Button>
            <Button size="sm" variant="ghost" onClick={() => setCollapsed(new Set(nodes.filter((n) => n.parentId === null || (depthOf.get(n.id) ?? 0) >= 1).filter((n) => children.get(n.id)?.length).map((n) => n.id)))} aria-label="Close every branch"><Minimize2 className="size-4" /><span className="hidden sm:inline">Close all</span></Button>
            {view === 'tree' && (
              <span className="flex items-center gap-0.5">
                <Button size="sm" variant="ghost" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))}><ZoomOut className="size-4" /></Button>
                <span className="w-10 text-center text-xs tabular-nums text-fg-muted">{Math.round(zoom * 100)}%</span>
                <Button size="sm" variant="ghost" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.3, +(z + 0.15).toFixed(2)))}><ZoomIn className="size-4" /></Button>
              </span>
            )}
            {chart.canEdit && (
              <span className="ml-auto flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setGenerating(true)}><Wand2 className="size-4" />Start again</Button>
                <Button size="sm" onClick={() => setEditor({ node: null, parent: null })} data-testid="oh-add-top"><Plus className="size-4" />Add box</Button>
              </span>
            )}
          </div>

          {view === 'tree' ? (
            <div ref={canvas} className="oh-canvas relative max-h-[78vh] overflow-auto rounded-3xl border border-border bg-bg-subtle/40 p-6 pt-8" data-testid="oh-canvas" onPointerDown={(e) => {
              // Drag the empty canvas to pan.
              const el = canvas.current;
              if (!el || (e.target as HTMLElement).closest('button')) return;
              const sx = e.clientX, sy = e.clientY, l = el.scrollLeft, t = el.scrollTop;
              const move = (ev: PointerEvent) => { el.scrollLeft = l - (ev.clientX - sx); el.scrollTop = t - (ev.clientY - sy); };
              const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', up);
            }}>
              <div className="oh-tree mx-auto w-max min-w-full pb-6" style={{ zoom }}>{renderTree(null)}</div>
            </div>
          ) : (
            <div className="rounded-3xl border border-border bg-bg-subtle/40 p-3 sm:p-5">{renderList(null, 0)}</div>
          )}
          <Legend />
        </>
      )}

      {/* Details of one box */}
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} description={open ? ORG_NODE_LABEL[open.kind] : undefined}>
        {open && <NodeDetails n={open} parent={open.parentId ? byId.get(open.parentId) ?? null : null} under={children.get(open.id) ?? []} canEdit={chart.canEdit} canOpenProfiles={canOpenProfiles} onJump={(id) => { setOpen(null); reveal(id); }} />}
      </Dialog>

      <NodeEditor open={!!editor} onClose={() => setEditor(null)} node={editor?.node ?? null} parent={editor?.parent ?? null} nodes={nodes} departments={departments} onSaved={(m) => { setNotice({ tone: 'success', text: m }); router.refresh(); }} />
      <MoveDialog node={moving} nodes={nodes} onClose={() => setMoving(null)} onMove={(parentId) => { const n = moving!; setMoving(null); start(async () => done(await moveNodeAction(n.id, parentId, 9999))); }} />
      <RemoveDialog node={removing} pending={pending} onClose={() => setRemoving(null)} onRemove={(branch) => { const n = removing!; start(async () => { done(await withPassword(() => removeNodeAction(n.id, branch), branch ? `${n.name} and everything under it` : n.name)); setRemoving(null); }); }} />
      <SettingsDialog open={settings} onClose={() => setSettings(false)} title={chart.title} tagline={chart.tagline} onSaved={done} />
      <GenerateDialog open={generating} onClose={() => setGenerating(false)} replacing={nodes.length} onDone={done} />
    </div>
  );
}

function NodeDetails({ n, parent, under, canEdit, canOpenProfiles, onJump }: { n: OrgNodeView; parent: OrgNodeView | null; under: OrgNodeView[]; canEdit: boolean; canOpenProfiles: boolean; onJump: (id: string) => void }) {
  const tone = TONE_CLASS[n.tone] ?? TONE_CLASS.slate!;
  const src = n.person ? photoUrl({ id: n.person.employeeId, photoUpdatedAt: n.person.photoUpdatedAt }) : null;
  const Icon = TAG_ICONS[ORG_NODE_STYLE[n.kind].icon]!;
  return (
    <div className="grid gap-4" data-testid="oh-details">
      <div className={cn('flex items-center gap-4 rounded-2xl bg-gradient-to-br p-4', tone.soft)}>
        {src ? <img src={src} alt="" className="size-16 rounded-2xl object-cover" /> : <span className={cn('grid size-16 place-items-center rounded-2xl bg-gradient-to-br text-white', tone.pill)}><Icon className="size-7" aria-hidden /></span>}
        <div className="min-w-0">
          <div className="text-lg font-semibold">{n.name}</div>
          {n.title && <div className="text-sm text-fg-muted">{n.title}</div>}
          {n.person && <div className="text-xs text-fg-subtle">{[n.person.designation, n.person.department, n.person.code].filter(Boolean).join(' · ')}</div>}
          <RoleTags tags={n.person?.roleTags} size="sm" className="mt-2" />
        </div>
      </div>
      {n.description && <p className="text-sm">{n.description}</p>}
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-fg-subtle">Reports into</dt><dd>{parent ? <button type="button" className="font-medium text-accent hover:underline" onClick={() => onJump(parent.id)}>{parent.name}</button> : 'The top of the company'}</dd></div>
        <div><dt className="text-xs text-fg-subtle">Under them</dt><dd>{n.descendants ? `${n.descendants} ${n.descendants === 1 ? 'person or box' : 'people and boxes'}` : 'Nobody'}</dd></div>
      </dl>
      {under.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs text-fg-subtle">Directly under {n.name}</div>
          <div className="flex flex-wrap gap-1.5">{under.map((u) => <button key={u.id} type="button" onClick={() => onJump(u.id)} className="rounded-full border border-border px-2.5 py-1 text-xs hover:border-accent hover:text-accent">{u.name}</button>)}</div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {n.person && canOpenProfiles && <Link className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline" href={`/profile/${n.person.employeeId}`}>Open profile</Link>}
        {n.person && canEdit && <RoleTagsEditor employeeId={n.person.employeeId} name={n.person.name} tags={n.person.roleTags} designation={n.person.designation} department={n.person.department} />}
      </div>
    </div>
  );
}

function Legend() {
  const kinds = ['founder', 'ceo', 'director', 'department', 'head', 'manager', 'lead', 'employee'] as const;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fg-muted" aria-label="Legend">
      <span className="flex items-center gap-1 font-medium"><Sparkles className="size-3.5 text-accent" aria-hidden />Legend</span>
      {kinds.map((k) => {
        const Icon = TAG_ICONS[ORG_NODE_STYLE[k].icon]!;
        return <span key={k} className="flex items-center gap-1.5"><span className={cn('grid size-5 place-items-center rounded-md bg-gradient-to-br text-white', TONE_CLASS[ORG_NODE_STYLE[k].tone]!.pill)}><Icon className="size-3" aria-hidden /></span>{ORG_NODE_LABEL[k]}</span>;
      })}
    </div>
  );
}

function SettingsDialog({ open, onClose, title, tagline, onSaved }: { open: boolean; onClose: () => void; title: string; tagline: string | null; onSaved: (r: { ok: boolean; message?: string }) => void }) {
  const [t, setT] = useState(title);
  const [g, setG] = useState(tagline ?? '');
  const [pending, start] = useTransition();
  useEffect(() => { if (open) { setT(title); setG(tagline ?? ''); } }, [open, title, tagline]);
  return (
    <Dialog open={open} onClose={onClose} title="Title and tagline" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={pending} disabled={!t.trim()} onClick={() => start(async () => { const r = await saveChartSettingsAction(t.trim(), g.trim() || null); onSaved(r); if (r.ok) onClose(); })}>Save</Button></>}>
      <div className="grid gap-4">
        <Field label="Title">{(f) => <Input {...f} value={t} maxLength={80} onChange={(e) => setT(e.target.value)} />}</Field>
        <Field label="Tagline">{(f) => <Input {...f} value={g} maxLength={200} placeholder="How our company works" onChange={(e) => setG(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function GenerateDialog({ open, onClose, replacing, onDone }: { open: boolean; onClose: () => void; replacing: number; onDone: (r: { ok: boolean; message?: string }) => void }) {
  const [group, setGroup] = useState(true);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onClose={onClose} title="Start from reporting lines"
      description="SampCrew puts every current employee under their reporting manager, and reads each box's kind from the designation (Director, Manager, Lead...). You can change anything afterwards."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={pending} onClick={() => start(async () => { const r = await generateChartAction(group); onDone(r); if (r.ok) onClose(); })} data-testid="oh-generate-go"><Wand2 className="size-4" />{replacing ? 'Replace and start' : 'Start'}</Button></>}>
      <div className="grid gap-3">
        <Checkbox label="Group people by department" description="People who report into someone from another department sit under a department box; people without a manager are gathered under their department." checked={group} onChange={(e) => setGroup(e.target.checked)} />
        {replacing > 0 && <Alert tone="warning">This replaces the {replacing} boxes on the hierarchy now. Role tags stay as they are.</Alert>}
      </div>
    </Dialog>
  );
}
