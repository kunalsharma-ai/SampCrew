'use client';
import type { WorkspaceMenuView } from '@crew/contracts';
import { Alert, Badge, Button, cn, Input, Switch } from '@crew/ui';
import { Eye, LayoutList, Network, Pencil, UsersRound } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import type { MenuTabRow } from '@/lib/nav';
import { setMenuAction, setMenuLabelsAction } from '../actions';

type Flash = { tone: 'success' | 'danger'; text: string } | null;
const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);

function groupsOf(rows: MenuTabRow[]): [string, MenuTabRow[]][] {
  const out = new Map<string, MenuTabRow[]>();
  for (const r of rows) out.set(r.group, [...(out.get(r.group) ?? []), r]);
  return [...out.entries()];
}

/**
 * Menu management: one switch per tab. Employee Workspace: section tabs are shown or hidden in the menu (the section
 * itself is given in Features & permissions), other tabs are opened to every Employee Workspace. HR Workspace: every
 * tab of the HR view is on until switched off. A preview shows the menu as it will look.
 */
export function MenuEditor({ view, employeeTabs, hrTabs, level: start, labels: savedLabels = {} }: { view: WorkspaceMenuView; employeeTabs: MenuTabRow[]; hrTabs: MenuTabRow[]; level: 'employee' | 'hr'; labels?: Record<string, string> }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [flash, setFlash] = useState<Flash>(null);
  const [level, setLevel] = useState(start);
  const [extra, setExtra] = useState(() => new Set(view.employeeExtra));
  const [hidden, setHidden] = useState(() => new Set(view.employeeHidden));
  const [hrOff, setHrOff] = useState(() => new Set(view.hrOff));
  const given = useMemo(() => new Set(view.employeeSections), [view.employeeSections]);
  // Feature flow (17 December 2026): the company's own tab names (every menu of the company, web and phone).
  const [names, setNames] = useState<Record<string, string>>(savedLabels);
  const [editing, setEditing] = useState<string | null>(null);
  const namesChanged = JSON.stringify(Object.entries(names).filter(([, v]) => v.trim()).sort()) !== JSON.stringify(Object.entries(savedLabels).sort());
  const nameOf = (r: MenuTabRow) => names[r.href]?.trim() || r.label;
  const menuChanged = sorted(extra).join() !== sorted(view.employeeExtra).join() || sorted(hidden).join() !== sorted(view.employeeHidden).join() || sorted(hrOff).join() !== sorted(view.hrOff).join();

  const employeeOn = (r: MenuTabRow) => (r.section ? given.has(r.section) && (r.basic || !hidden.has(r.href)) : extra.has(r.href));
  const toggleEmployee = (r: MenuTabRow, on: boolean) => {
    if (r.section) setHidden((h) => { const n = new Set(h); if (on) n.delete(r.href); else n.add(r.href); return n; });
    else setExtra((x) => { const n = new Set(x); if (on) n.add(r.href); else n.delete(r.href); return n; });
  };
  const toggleHr = (r: MenuTabRow, on: boolean) => setHrOff((x) => { const n = new Set(x); if (on) n.delete(r.href); else n.add(r.href); return n; });
  const changed = menuChanged || namesChanged;
  const save = (resetHidden = false) => run(async () => {
    if (namesChanged) {
      const all: Record<string, string> = {};
      for (const k of new Set([...Object.keys(savedLabels), ...Object.keys(names)])) all[k] = names[k]?.trim() ?? '';
      const n = await setMenuLabelsAction(all);
      setFlash(n.ok ? { tone: 'success', text: n.message ?? 'Saved.' } : { tone: 'danger', text: n.message });
      if (!n.ok) return;
      if (!menuChanged && !resetHidden) { router.refresh(); return; }
    }
    const r = await setMenuAction({ employeeExtra: sorted(extra), employeeHidden: resetHidden ? null : sorted(hidden), hrOff: sorted(hrOff) });
    setFlash(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
    if (r.ok && r.data) { setExtra(new Set(r.data.employeeExtra)); setHidden(new Set(r.data.employeeHidden)); setHrOff(new Set(r.data.hrOff)); }
    router.refresh();
  });

  const rows = level === 'employee' ? employeeTabs : hrTabs;
  const isOn = (r: MenuTabRow) => (level === 'employee' ? employeeOn(r) : r.basic || !hrOff.has(r.href));
  const preview = groupsOf(rows.filter(isOn));
  const sectionRows = employeeTabs.filter((r) => r.section);
  const moreRows = employeeTabs.filter((r) => !r.section);

  const row = (r: MenuTabRow) => {
    const on = isOn(r);
    const notGiven = level === 'employee' && r.section && !given.has(r.section);
    return (
      <div key={r.href} className={cn('flex items-center gap-3 rounded-lg border p-3 transition-colors', on ? 'border-accent/30 bg-accent-subtle/40' : 'border-border bg-bg')} data-testid={`menu-tab-${level}-${r.href}`} data-on={on ? 'true' : 'false'}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {editing === r.href ? (
              <Input autoFocus className="h-8 max-w-[14rem] text-[0.8125rem]" maxLength={40} value={names[r.href] ?? ''} placeholder={r.label} aria-label={`New name for ${r.label}`}
                data-testid={`menu-name-${r.href}`} onChange={(e) => setNames((n) => ({ ...n, [r.href]: e.target.value }))} onBlur={() => setEditing(null)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') setEditing(null); }} />
            ) : (
              <span className="text-[0.8125rem] font-medium break-words">{nameOf(r)}</span>
            )}
            {editing !== r.href && (
              <button type="button" className="rounded p-1 text-fg-subtle hover:bg-bg-subtle hover:text-fg" onClick={() => setEditing(r.href)} aria-label={`Rename ${nameOf(r)}`} data-testid={`menu-rename-${r.href}`}>
                <Pencil className="size-3.5" aria-hidden />
              </button>
            )}
            {names[r.href]?.trim() && editing !== r.href && <Badge tone="info">Renamed</Badge>}
            {r.basic && <Badge tone="neutral">Always on</Badge>}
            {notGiven && <Badge tone="warning">Not given</Badge>}
          </div>
          <p className="mt-0.5 truncate font-mono text-[0.6875rem] text-fg-subtle">{r.href}</p>
        </div>
        {!r.basic && (
          <Switch checked={on} disabled={pending || Boolean(notGiven)} onChange={(v) => (level === 'employee' ? toggleEmployee(r, v) : toggleHr(r, v))}
            label={`${r.label} in the ${level === 'employee' ? 'Employee Workspace' : 'HR Workspace'} menu`} testId={`menu-switch-${level}-${r.href}`} />
        )}
      </div>
    );
  };
  const block = (title: string, hint: string, list: MenuTabRow[], testId: string) => (
    <section className="space-y-3" data-testid={testId}>
      <div><h3 className="text-sm font-semibold">{title}</h3><p className="text-[0.75rem] text-fg-muted">{hint}</p></div>
      {groupsOf(list).map(([group, items]) => (
        <div key={group} className="rounded-xl border border-border bg-surface">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 text-[0.75rem] font-semibold uppercase tracking-wide text-fg-muted">
            <span>{group}</span><span className="rounded-full bg-bg-subtle px-2 py-0.5 normal-case tracking-normal tabular">{items.filter(isOn).length} of {items.length} on</span>
          </div>
          <div className="grid gap-2 p-3 md:grid-cols-2">{items.map(row)}</div>
        </div>
      ))}
    </section>
  );

  return (
    <div className="space-y-4" data-testid="menu-editor">
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-surface p-1 shadow-card" role="tablist" aria-label="Which menu">
        {([['employee', 'Employee Workspace', UsersRound], ['hr', 'HR Workspace', Network]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={level === k} onClick={() => setLevel(k)} data-testid={`menu-level-${k}`}
            className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium', level === k ? 'bg-accent text-accent-fg shadow-card' : 'text-fg-muted hover:bg-bg-subtle')}>
            <Icon className="size-4" aria-hidden /> {label}
          </button>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-6">
          {level === 'employee' ? (
            <>
              {block('Employee Workspace pages', 'Their own work. A tab shows when the section is given (Features & permissions) and switched on here. Hidden tabs still open from a notification, such as a document request.', sectionRows, 'menu-employee-sections')}
              {block('More tabs you can open to Employee Workspaces', 'Off by default. Switched on, the tab shows to employees whose access allows it (a team lead sees their own team only). Other tabs stay closed to Employee Workspaces, also when the address is typed in.', moreRows, 'menu-employee-more')}
            </>
          ) : block('HR Workspace tabs', 'Every tab an HR Workspace person’s access gives is on. Switch a tab off to take it out of every HR Workspace menu; its page then says it is switched off. Your own Super Workspace menu never changes here.', rows, 'menu-hr-tabs')}
        </div>
        <aside className="h-fit rounded-2xl border border-border bg-surface p-4 shadow-card xl:sticky xl:top-20" data-testid={`menu-preview-${level}`}>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Eye className="size-4 text-accent" aria-hidden /> Menu preview</h3>
          <p className="mb-3 text-[0.6875rem] text-fg-muted">{level === 'employee' ? 'Employee Workspace, for a person given every section.' : 'HR Workspace, for a person with every permission.'}</p>
          <ol className="space-y-3">
            <li><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">Main</p><p className="flex items-center gap-1.5 py-0.5 text-[0.8125rem]"><LayoutList className="size-3.5 text-fg-subtle" aria-hidden />{level === 'employee' ? 'My Day' : 'Dashboard'}</p></li>
            {preview.map(([g, items]) => (
              <li key={g}><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-fg-subtle">{g}</p>
                {items.map((i) => <p key={i.href} className="truncate py-0.5 text-[0.8125rem]" data-testid="menu-preview-item">{nameOf(i)}</p>)}
              </li>
            ))}
          </ol>
        </aside>
      </div>
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/95 p-3 shadow-pop backdrop-blur">
        <span className="min-w-0 flex-1 text-[0.75rem] text-fg-muted">
          {view.updatedAt ? `Changed${view.updatedBy ? ` by ${view.updatedBy}` : ''} on ${when(view.updatedAt)}.` : 'SampCrew menus.'} Which pages a person is given: <Link href="/workspaces/employee-workspace?tab=sections" className="font-medium text-accent hover:underline">Employee Workspace rules</Link>.
        </span>
        {view.customised && level === 'employee' && <Button variant="secondary" size="sm" disabled={pending} onClick={() => save(true)} data-testid="menu-reset">Reset hidden tabs</Button>}
        <Button size="sm" disabled={!changed} loading={pending} onClick={() => save()} data-testid="menu-save">Save menu</Button>
      </div>
    </div>
  );
}
