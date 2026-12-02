'use client';
import { DASHBOARD_LEVELS, DASHBOARD_LEVEL_LABEL, designedCard, type DashboardCardDesign, type DashboardDesignView, type DashboardLevel } from '@crew/contracts';
import { Alert, Button, Input, Switch, cn } from '@crew/ui';
import { RotateCcw, Save } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveDashboardDesignAction } from '../actions';

export function DashboardDesigner({ view: initial, level: startLevel }: { view: DashboardDesignView; level: DashboardLevel }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [level, setLevel] = useState<DashboardLevel>(startLevel);
  const [cards, setCards] = useState<Record<string, DashboardCardDesign>>(initial.design[startLevel]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const can = view.canChange;
  const defs = view.cards[level];
  const pick = (l: DashboardLevel) => { setLevel(l); setCards(view.design[l]); setMsg(null); router.replace(`/control-centre/dashboards?level=${l}`, { scroll: false }); };
  const set = (key: string, patch: DashboardCardDesign) => setCards((c) => ({ ...c, [key]: { ...c[key], ...patch } }));
  const changed = JSON.stringify(cards) !== JSON.stringify(view.design[level]);
  const save = () => start(async () => {
    setMsg(null);
    // An emptied name goes back to SampCrew's own.
    const clean = Object.fromEntries(Object.entries(cards).map(([k, v]) => [k, { ...v, label: v.label?.trim() || undefined }]));
    const r = await saveDashboardDesignAction({ level, cards: clean });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    if (r.data) { setView(r.data); setCards(r.data.design[level]); }
    setMsg({ ok: true, text: r.message ?? 'Saved' });
  });

  return (
    <div className="grid gap-5" data-testid="dashboard-designer" data-level={level}>
      {!can && <Alert tone="info" data-testid="dashboard-design-read-only">Only the Super Workspace designs the dashboards. It can hand Dashboard cards to an HR Workspace in its Admin Control Centre.</Alert>}
      <div role="tablist" aria-label="Dashboard" className="flex flex-wrap gap-1.5">
        {DASHBOARD_LEVELS.map((l) => (
          <button key={l} role="tab" type="button" aria-selected={l === level} onClick={() => pick(l)} data-testid={`design-level-${l}`}
            className={cn('rounded-full px-3.5 py-1.5 text-[0.8125rem] font-medium transition-colors', l === level ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted ring-1 ring-border hover:bg-bg-subtle')}>
            {DASHBOARD_LEVEL_LABEL[l]}
          </button>
        ))}
      </div>
      <ul key={level} className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="design-cards">
        {defs.map((d) => {
          const c = designedCard({ ...view.design, [level]: cards }, level, d.key);
          return (
            // HR has a figure and a panel both keyed leave: the React key includes the kind so switching level leaves no stale card.
            <li key={`${d.kind}:${d.key}`} data-testid={`design-card-${d.key}`} data-hidden={c.hidden ? 'true' : 'false'}
              className={cn('rounded-2xl border border-border bg-surface p-3 shadow-card transition-opacity', c.hidden && 'opacity-55')} style={{ borderLeft: `4px solid ${c.color}` }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">{d.kind === 'count' ? 'Figure' : 'Panel'}</span>
                <Switch checked={!c.hidden} disabled={!can} onChange={(on) => set(d.key, { hidden: !on })} label={`Show ${d.label}`} testId={`design-show-${d.key}`} />
              </div>
              <Input aria-label={`Name of ${d.label}`} value={cards[d.key]?.label ?? d.label} disabled={!can} maxLength={40} className="mt-2 h-8"
                onChange={(e) => set(d.key, { label: e.target.value })} data-testid={`design-label-${d.key}`} />
              <div className="mt-2 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs text-fg-muted">
                  <input type="color" value={c.color} disabled={!can} onChange={(e) => set(d.key, { color: e.target.value })} aria-label={`Colour of ${d.label}`} data-testid={`design-color-${d.key}`} className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent" />
                  Colour
                </label>
                {can && cards[d.key] && Object.keys(cards[d.key]!).length > 0 && (
                  <button type="button" className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg" onClick={() => setCards((x) => { const n = { ...x }; delete n[d.key]; return n; })} data-testid={`design-reset-${d.key}`}>
                    <RotateCcw className="size-3" aria-hidden />Standard
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-[0.6875rem] text-fg-subtle">{d.description}</p>
            </li>
          );
        })}
      </ul>
      {can && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} loading={pending} disabled={!changed} data-testid="design-save"><Save className="size-4" />Save {DASHBOARD_LEVEL_LABEL[level]}</Button>
          <Button variant="secondary" disabled={!changed || pending} onClick={() => setCards(view.design[level])}>Undo changes</Button>
        </div>
      )}
      {msg && <Alert tone={msg.ok ? 'success' : 'danger'} data-testid="design-message">{msg.text}</Alert>}
      {view.updatedAt && <p className="text-xs text-fg-subtle">Last changed {new Date(view.updatedAt).toISOString().slice(0, 10)}{view.updatedBy ? ` by ${view.updatedBy}` : ''}.</p>}
    </div>
  );
}
