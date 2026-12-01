'use client';
import {
  CENTRAL_GROUP, describeFilterRule, EMPLOYEE_STATUSES, EMPLOYMENT_TYPE_LABEL, EMPLOYMENT_TYPES, type EmployeeFilterDropdown, type EmployeeFilterDropdownView,
  type EmployeeFilterOptionView, type EmployeeFilterRule, type EmployeeFiltersView, EXIT_TYPE_LABEL, EXIT_TYPES, FILTER_LEVEL_LABEL, FILTER_LEVELS, FILTER_STATUS_LABEL,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardHeader, Input, Select, Switch, cn } from '@crew/ui';
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Plus, RotateCcw, Trash2 } from 'lucide-react';
import Link from '@/components/app-link';
import { useMemo, useState, useTransition } from 'react';
import { resetEmployeeFiltersAction, saveEmployeeFiltersAction } from './actions';

type Named = { id: string; name: string };
type Draft = Record<EmployeeFilterDropdown, EmployeeFilterDropdownView>;

const CARD: Record<EmployeeFilterDropdown, { title: string; description: string; auto?: string }> = {
  staff: { title: 'Staff status dropdown', description: 'Who is on probation, permanent, an intern, joining, leaving, or has left (and how).' },
  department: { title: 'Department dropdown', description: 'Every department of your company is listed by itself. Add groups such as “Sales and Marketing”.', auto: 'List every department by itself' },
  workspace: { title: 'Workspace dropdown', description: 'Who has Super Workspace, HR Workspace or Employee Workspace access, who has no login, and which HR Workspace people belong to.', auto: 'List every HR Workspace by itself' },
};

const toDraft = (v: EmployeeFiltersView): Draft => Object.fromEntries(v.dropdowns.map((d) => [d.key, d])) as Draft;
const newId = () => `custom_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

export function FiltersEditor({ view: initial, departments, hrWorkspaces }: { view: EmployeeFiltersView; departments: Named[]; hrWorkspaces: Named[] }) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ro = !view.canEdit;
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(view));
  const names = useMemo(() => ({ departments: new Map(departments.map((d) => [d.id, d.name])), hrWorkspaces: new Map(hrWorkspaces.map((w) => [w.id, w.name])) }), [departments, hrWorkspaces]);

  const setDropdown = (key: EmployeeFilterDropdown, patch: Partial<EmployeeFilterDropdownView>) => setDraft((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const setOption = (key: EmployeeFilterDropdown, id: string, patch: Partial<EmployeeFilterOptionView>) =>
    setDraft((d) => ({ ...d, [key]: { ...d[key], options: d[key].options.map((o) => (o.id === id ? { ...o, ...patch } : o)) } }));
  const move = (key: EmployeeFilterDropdown, i: number, by: number) => setDraft((d) => {
    const options = [...d[key].options];
    const j = i + by;
    if (j < 0 || j >= options.length) return d;
    [options[i], options[j]] = [options[j]!, options[i]!];
    return { ...d, [key]: { ...d[key], options } };
  });
  const remove = (key: EmployeeFilterDropdown, id: string) => setDraft((d) => ({
    ...d,
    [key]: { ...d[key], options: d[key].options.filter((o) => o.id !== id), defaultOptionId: d[key].defaultOptionId === id ? 'all' : d[key].defaultOptionId },
  }));
  const add = (key: EmployeeFilterDropdown) => {
    const id = newId();
    setDraft((d) => ({ ...d, [key]: { ...d[key], options: [...d[key].options, { id, label: 'New option', hidden: false, rule: {}, auto: false }] } }));
    setOpen(id);
  };

  const done = (r: { ok: boolean; message?: string; data?: EmployeeFiltersView }) => {
    setMsg({ ok: r.ok, text: r.message ?? (r.ok ? 'Saved.' : 'Could not save.') });
    if (r.ok && r.data) {
      setView(r.data);
      setDraft(toDraft(r.data));
    }
  };
  const save = () => start(async () => {
    const strip = (d: EmployeeFilterDropdownView) => {
      const { key: _k, param: _p, options, ...rest } = d;
      return { ...rest, options: options.map(({ auto: _a, archived: _x, ...o }) => ({ ...o, description: o.description?.trim() || undefined })) };
    };
    done(await saveEmployeeFiltersAction({ rev: view.rev, staff: strip(draft.staff), department: strip(draft.department), workspace: strip(draft.workspace) }));
  });
  const reset = (key?: EmployeeFilterDropdown) => start(async () => done(await resetEmployeeFiltersAction(key)));

  return (
    <div className="grid gap-6" data-testid="employee-filters-editor">
      {ro && (
        <Alert tone="info" title="You can see these filters but not change them">
          Only the Super Workspace changes the Employees list filters, unless it hands them to your HR Workspace in the <Link className="font-medium text-accent hover:underline" href="/control-centre">Admin Control Centre</Link>.
        </Alert>
      )}
      {msg && <Alert tone={msg.ok ? 'success' : 'danger'} data-testid="filters-message">{msg.text}</Alert>}
      {(['staff', 'department', 'workspace'] as const).map((key) => {
        const d = draft[key];
        const meta = CARD[key];
        const visible = d.options.filter((o) => !o.hidden);
        return (
          <Card key={key} data-testid={`filters-card-${key}`}>
            <CardHeader
              title={meta.title}
              description={meta.description}
              action={!ro && <Button variant="ghost" size="sm" onClick={() => reset(key)} disabled={pending}><RotateCcw className="size-3.5" /> Back to defaults</Button>}
            />
            <div className="grid gap-4 px-5 pb-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="grid gap-1 text-[0.8125rem]">
                  <span className="font-medium text-fg">Name on the list</span>
                  <Input value={d.label} maxLength={40} disabled={ro} onChange={(e) => setDropdown(key, { label: e.target.value })} aria-label={`${meta.title} name`} />
                </label>
                <label className="grid gap-1 text-[0.8125rem]">
                  <span className="font-medium text-fg">First option (everyone)</span>
                  <Input value={d.allLabel} maxLength={60} disabled={ro} onChange={(e) => setDropdown(key, { allLabel: e.target.value })} aria-label={`${meta.title} first option`} />
                </label>
                <label className="grid gap-1 text-[0.8125rem]">
                  <span className="font-medium text-fg">The list opens with</span>
                  <Select value={d.defaultOptionId} disabled={ro} onChange={(e) => setDropdown(key, { defaultOptionId: e.target.value })} aria-label={`${meta.title} opens with`}>
                    <option value="all">{d.allLabel}</option>
                    {visible.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </Select>
                </label>
                <div className="grid content-start gap-2 text-[0.8125rem]">
                  <span className="flex items-center justify-between gap-3"><span className="font-medium text-fg">Shown on the Employees list</span><Switch checked={d.enabled} disabled={ro} onChange={(v) => setDropdown(key, { enabled: v })} label={`Show ${meta.title}`} testId={`filters-enabled-${key}`} /></span>
                  {meta.auto && <span className="flex items-center justify-between gap-3"><span className="text-fg-muted">{meta.auto}</span><Switch checked={d.autoOptions} disabled={ro} onChange={(v) => setDropdown(key, { autoOptions: v })} label={meta.auto} /></span>}
                </div>
              </div>

              <ul className="divide-y divide-border rounded-lg border border-border" data-testid={`filters-options-${key}`}>
                {d.options.map((o, i) => (
                  <li key={o.id} className={cn('grid gap-2 px-3 py-2.5', o.hidden && 'bg-surface-sunken/60')} data-option={o.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex shrink-0 flex-col">
                        <button type="button" className="rounded p-0.5 text-fg-subtle hover:text-fg disabled:opacity-30" disabled={ro || i === 0} onClick={() => move(key, i, -1)} aria-label={`Move ${o.label} up`}><ArrowUp className="size-3.5" /></button>
                        <button type="button" className="rounded p-0.5 text-fg-subtle hover:text-fg disabled:opacity-30" disabled={ro || i === d.options.length - 1} onClick={() => move(key, i, 1)} aria-label={`Move ${o.label} down`}><ArrowDown className="size-3.5" /></button>
                      </span>
                      <Input className="h-8 min-w-40 flex-[2_1_10rem]" value={o.label} maxLength={60} disabled={ro} onChange={(e) => setOption(key, o.id, { label: e.target.value })} aria-label="Option name" />
                      <Input className="h-8 min-w-40 flex-[3_1_12rem]" value={o.description ?? ''} maxLength={160} disabled={ro} placeholder="Short note under the name (optional)" onChange={(e) => setOption(key, o.id, { description: e.target.value })} aria-label={`${o.label} note`} />
                      <span className="flex shrink-0 items-center gap-1">
                        {o.auto && <Badge tone="info">{key === 'department' ? 'Department' : 'HR Workspace'}</Badge>}
                        {o.archived && <Badge tone="neutral">Archived</Badge>}
                        {d.defaultOptionId === o.id && <Badge tone="success">Opens with</Badge>}
                        <button type="button" className={cn('rounded-md p-1.5 hover:bg-surface-sunken', o.hidden ? 'text-fg-subtle' : 'text-fg-muted')} disabled={ro || d.defaultOptionId === o.id} onClick={() => setOption(key, o.id, { hidden: !o.hidden })} aria-label={o.hidden ? `Show ${o.label}` : `Hide ${o.label}`} title={o.hidden ? 'Hidden: click to show' : 'Shown: click to hide'}>
                          {o.hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                        </button>
                        {!o.auto && (
                          <button type="button" className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-fg-muted hover:bg-surface-sunken" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id} aria-label={`Who ${o.label} shows`}>
                            Who it shows <ChevronDown className={cn('size-3.5 transition-transform', open === o.id && 'rotate-180')} />
                          </button>
                        )}
                        {!o.auto && !ro && (
                          <button type="button" className="rounded-md p-1.5 text-fg-subtle hover:bg-danger/10 hover:text-danger" onClick={() => remove(key, o.id)} aria-label={`Delete ${o.label}`}><Trash2 className="size-4" /></button>
                        )}
                      </span>
                    </div>
                    <p className="pl-7 text-xs text-fg-subtle">{o.auto ? (key === 'department' ? 'Everyone in this department' : 'Everyone who belongs to this HR Workspace') : describeFilterRule(o.rule, names)}{o.hidden ? ' · hidden' : ''}</p>
                    {open === o.id && !o.auto && <RuleEditor rule={o.rule} disabled={ro} departments={departments} hrWorkspaces={hrWorkspaces} onChange={(rule) => setOption(key, o.id, { rule })} />}
                  </li>
                ))}
              </ul>
              {!ro && (
                <div>
                  <Button variant="secondary" size="sm" onClick={() => add(key)} data-testid={`filters-add-${key}`}><Plus className="size-3.5" /> Add option</Button>
                </div>
              )}
            </div>
          </Card>
        );
      })}

      {!ro && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-border bg-surface/95 px-4 py-3 shadow-pop backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[0.8125rem] text-fg-muted">
              {dirty ? 'You have changes that are not saved yet.' : view.updatedAt ? `Last changed${view.updatedBy ? ` by ${view.updatedBy}` : ''} on ${new Date(view.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'Using the SampCrew defaults.'}
            </span>
            <span className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={!dirty || pending} onClick={() => setDraft(toDraft(view))}>Undo changes</Button>
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => reset()}>All back to defaults</Button>
              <Button size="sm" disabled={!dirty} loading={pending} onClick={save} data-testid="filters-save">Save filters</Button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/** The conditions of one option: everyone who matches all ticked groups is shown. */
function RuleEditor({ rule, onChange, disabled, departments, hrWorkspaces }: { rule: EmployeeFilterRule; onChange: (r: EmployeeFilterRule) => void; disabled: boolean; departments: Named[]; hrWorkspaces: Named[] }) {
  const toggle = <K extends keyof EmployeeFilterRule>(k: K, v: string) => {
    const list = ((rule[k] as string[] | undefined) ?? []);
    const next = list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
    const out = { ...rule, [k]: next } as EmployeeFilterRule;
    if (!next.length) delete out[k];
    onChange(out);
  };
  const num = (k: 'leftWithinDays' | 'shortNoticeDays', v: string) => {
    const out = { ...rule };
    const n = Number.parseInt(v, 10);
    if (Number.isFinite(n) && n > 0) out[k] = Math.min(n, k === 'leftWithinDays' ? 3650 : 365);
    else delete out[k];
    onChange(out);
  };
  const group = (title: string, k: keyof EmployeeFilterRule, items: readonly { value: string; label: string }[]) => (
    <fieldset className="grid content-start gap-1.5" disabled={disabled}>
      <legend className="mb-1 text-xs font-semibold text-fg">{title}</legend>
      {items.map((it) => (
        <label key={it.value} className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
          <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" checked={((rule[k] as string[] | undefined) ?? []).includes(it.value)} onChange={() => toggle(k, it.value)} />
          {it.label}
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="ml-7 grid gap-4 rounded-lg border border-dashed border-border bg-surface-sunken/40 p-3" data-testid="rule-editor">
      <p className="text-xs text-fg-subtle">Shows the people who match every group you tick. A group with nothing ticked does not limit anyone.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {group('Status', 'statuses', EMPLOYEE_STATUSES.map((s) => ({ value: s, label: FILTER_STATUS_LABEL[s] })))}
        {group('Employment type', 'employmentTypes', EMPLOYMENT_TYPES.map((t) => ({ value: t, label: EMPLOYMENT_TYPE_LABEL[t] })))}
        {group('Workspace access', 'levels', FILTER_LEVELS.map((l) => ({ value: l, label: FILTER_LEVEL_LABEL[l] })))}
        <fieldset className="grid content-start gap-1.5" disabled={disabled}>
          <legend className="mb-1 text-xs font-semibold text-fg">How they left</legend>
          <label className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
            <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" checked={!!rule.leftBeforeConfirmation} onChange={(e) => { const out = { ...rule }; if (e.target.checked) out.leftBeforeConfirmation = true; else delete out.leftBeforeConfirmation; onChange(out); }} />
            Left during probation
          </label>
          <label className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
            Within <Input type="number" min={1} max={3650} className="h-7 w-20" value={rule.leftWithinDays ?? ''} onChange={(e) => num('leftWithinDays', e.target.value)} aria-label="Left within days of joining" /> days of joining
          </label>
          <label className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
            Notice under <Input type="number" min={1} max={365} className="h-7 w-20" value={rule.shortNoticeDays ?? ''} onChange={(e) => num('shortNoticeDays', e.target.value)} aria-label="Notice under days" /> days
          </label>
        </fieldset>
        {group('Left as', 'exitTypes', EXIT_TYPES.map((t) => ({ value: t, label: EXIT_TYPE_LABEL[t] })))}
        <fieldset className="grid content-start gap-1.5 sm:col-span-1 lg:col-span-2" disabled={disabled}>
          <legend className="mb-1 text-xs font-semibold text-fg">Departments</legend>
          <div className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {departments.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
                <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" checked={(rule.departmentIds ?? []).includes(d.id)} onChange={() => toggle('departmentIds', d.id)} />
                {d.name}
              </label>
            ))}
            <label className="flex items-center gap-2 text-[0.8125rem] text-fg-muted">
              <input type="checkbox" className="size-4 rounded border-border-strong accent-[var(--accent)]" checked={!!rule.noDepartment} onChange={(e) => { const out = { ...rule }; if (e.target.checked) out.noDepartment = true; else delete out.noDepartment; onChange(out); }} />
              No department
            </label>
          </div>
        </fieldset>
        {group('Belongs to', 'hrWorkspaceIds', [{ value: CENTRAL_GROUP, label: 'Central group' }, ...hrWorkspaces.map((w) => ({ value: w.id, label: w.name }))])}
      </div>
    </div>
  );
}
