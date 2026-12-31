'use client';
import { LocalTime } from '@/components/local-time';
import type { EmployeeDefaultsView, FeatureBadge, FieldRuleRow, FieldState, LoginInfo, PersonSectionState } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, cn, Switch } from '@crew/ui';
import { CheckCircle2, ChevronDown, KeyRound, Lock, Mail, MinusCircle, PlusCircle, ShieldCheck, ShieldOff } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { loginLabel, loginTone } from './login-status';
import { sendPasswordResetAction, setDefaultsAction, setFieldRulesAction, setHrFeaturesAction, setSectionsAction } from './actions';

type Flash = { tone: 'success' | 'danger'; text: string } | null;
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** Groups items under expandable parents, so related things sit together (Leave ▾, My work ▾ ...). */
function groupsOf<T extends { group: string }>(items: T[]): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const i of items) out.set(i.group, [...(out.get(i.group) ?? []), i]);
  return [...out.entries()];
}

function Group({ title, count, total, children, testId, open: startOpen, anchors }: { title: string; count: number; total: number; children: React.ReactNode; testId: string; open?: boolean; anchors?: string[] }) {
  const [open, setOpen] = useState(startOpen ?? true);
  // Opened from a link to one item ("Give" on the permission centre): open its group and show the item.
  const anchorKey = anchors?.join(',') ?? '';
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (!hash || !anchorKey.split(',').includes(hash)) return;
    setOpen(true);
    requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ block: 'center' }));
  }, [anchorKey]);
  return (
    <div className="crew-ws-group overflow-hidden rounded-xl border border-border bg-surface" data-testid={testId}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[0.8125rem] font-semibold hover:bg-bg-subtle">
        <ChevronDown className={cn('size-4 text-fg-subtle transition-transform duration-200', !open && '-rotate-90')} aria-hidden />
        <span className="flex-1">{title}</span>
        <span className="rounded-full bg-bg-subtle px-2 py-0.5 text-[0.6875rem] font-medium text-fg-muted tabular">{count} of {total} on</span>
      </button>
      {open && <div className="grid gap-2 border-t border-border p-3 sm:grid-cols-2 animate-fade-in">{children}</div>}
    </div>
  );
}

const SOURCE: Record<PersonSectionState['source'], { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info' }> = {
  basic: { label: 'Always on', tone: 'neutral' },
  default: { label: 'Default', tone: 'info' },
  added: { label: 'Added by Super Workspace', tone: 'success' },
  removed: { label: 'Removed by Super Workspace', tone: 'danger' },
  off: { label: 'Not given', tone: 'neutral' },
};

/**
 * Runs saves one after another with the newest version, so quick clicks never clash with each other (each save used
 * to send the version the page was opened with, and the second click in a row was refused as someone else's change).
 */
function useSaveQueue(serverVersion: number) {
  const version = useRef(serverVersion);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [busy, setBusy] = useState(0);
  useEffect(() => { if (serverVersion > version.current) version.current = serverVersion; }, [serverVersion]);
  const run = useCallback(<T,>(job: (v: number) => Promise<T & { nextVersion?: number }>) => {
    setBusy((n) => n + 1);
    const p = chain.current.then(() => job(version.current)).then((r) => {
      if (typeof r.nextVersion === 'number') version.current = r.nextVersion;
      return r;
    }).finally(() => setBusy((n) => n - 1));
    chain.current = p.catch(() => undefined);
    return p;
  }, []);
  return { run, busy: busy > 0 };
}

/** One person's sections as badges, grouped, with a switch on each (the Super Workspace's override). */
export function SectionBoard({ employeeId, sections, version, hasLogin }: { employeeId: string; sections: PersonSectionState[]; version: number; hasLogin: boolean }) {
  const router = useRouter();
  const [flash, setFlash] = useState<Flash>(null);
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(sections.map((x) => [x.key, x.on])));
  useEffect(() => setOn(Object.fromEntries(sections.map((x) => [x.key, x.on]))), [sections]);
  const queue = useSaveQueue(version);
  const toggle = (s: PersonSectionState, next: boolean) => {
    setOn((m) => ({ ...m, [s.key]: next }));
    void queue.run(async (v) => {
      const r = await setSectionsAction(employeeId, next ? { add: [s.key], remove: [] } : { add: [], remove: [s.key] }, v);
      setFlash(r.ok ? { tone: 'success', text: `${s.label}: ${r.message}` } : { tone: 'danger', text: r.message });
      if (!r.ok) setOn((m) => ({ ...m, [s.key]: !next }));
      return { ...r, nextVersion: r.ok ? r.data?.version : undefined };
    }).then(() => router.refresh());
  };
  return (
    <div className="space-y-3" data-testid="section-board" aria-busy={queue.busy}>
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      {!hasLogin && <Alert tone="info">No SampCrew login yet: they get these sections when they are invited.</Alert>}
      {groupsOf(sections).map(([group, items]) => (
        <Group key={group} title={group} count={items.filter((i) => on[i.key]).length} total={items.length} testId={`section-group-${group.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
          {items.map((s) => {
            const isOn = Boolean(on[s.key]);
            const src = SOURCE[isOn === s.on ? s.source : isOn ? 'added' : 'removed'];
            return (
              <div key={s.key} data-testid={`section-${s.key}`} data-source={s.source} className={cn('flex items-start gap-3 rounded-lg border p-3 transition-colors', isOn ? 'border-border bg-bg' : 'border-dashed border-border bg-bg-subtle/50')}>
                <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full', isOn ? 'bg-success-subtle text-success' : 'bg-bg-subtle text-fg-subtle')}>
                  {s.source === 'basic' ? <Lock className="size-3.5" aria-hidden /> : isOn ? <CheckCircle2 className="size-4" aria-hidden /> : <MinusCircle className="size-4" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[0.8125rem] font-medium">{s.label}</span>
                    <Badge tone={src.tone}>{src.label}</Badge>
                    {s.unavailable && <Badge tone="warning">Not in your plan</Badge>}
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-fg-muted">{s.hint}</p>
                  {s.changed && isOn === s.on && <p className="mt-0.5 text-[0.6875rem] text-fg-subtle" data-testid={`section-changed-${s.key}`}>{s.source === 'added' ? 'Given' : 'Taken away'} by {s.changed.by ?? 'the Super Workspace'}{s.changed.at ? ` on ${when(s.changed.at)}` : ''}</p>}
                </div>
                {s.source !== 'basic' && hasLogin && (
                  <Switch checked={isOn} onChange={(v) => toggle(s, v)} label={`${isOn ? 'Take away' : 'Give'} ${s.label}`} testId={`section-switch-${s.key}`} />
                )}
              </div>
            );
          })}
        </Group>
      ))}
    </div>
  );
}

const FEATURE_STATE: Record<FeatureBadge['state'], { label: string; tone: 'neutral' | 'success' | 'info' | 'warning' }> = {
  default: { label: 'Default', tone: 'info' },
  added: { label: 'Added', tone: 'success' },
  off: { label: 'Not given', tone: 'neutral' },
  locked: { label: 'Not available', tone: 'warning' },
};

/**
 * An HR Workspace's modules as badges, grouped by area, with a switch on each (Super Workspace). Each module says which
 * menu tabs it puts in front of the HR Workspace ("Shows: Leave › Leave Management ..."). A switch changes at once on
 * screen; saves run one after another, so quick clicks are never lost.
 */
export function FeatureBoard({ id, features, version, editable, opens = {} }: { id: string; features: FeatureBadge[]; version: number; editable: boolean; opens?: Record<string, string[]> }) {
  const router = useRouter();
  const [flash, setFlash] = useState<Flash>(null);
  const serverOn = useMemo(() => new Set(features.filter((f) => f.state === 'default' || f.state === 'added').map((f) => f.key)), [features]);
  const [on, setOn] = useState<Set<string>>(serverOn);
  useEffect(() => setOn(serverOn), [serverOn]);
  const current = useRef(on);
  current.current = on;
  const queue = useSaveQueue(version);
  const toggle = (f: FeatureBadge, next: boolean) => {
    const nextSet = new Set(current.current);
    if (next) nextSet.add(f.key);
    else nextSet.delete(f.key);
    current.current = nextSet;
    setOn(nextSet);
    void queue.run(async (v) => {
      const r = await setHrFeaturesAction(id, [...current.current], v);
      setFlash(r.ok ? { tone: 'success', text: `${f.name}: ${r.message}` } : { tone: 'danger', text: r.message });
      return { ...r, nextVersion: r.ok ? r.data?.version : undefined };
    }).then(() => router.refresh());
  };
  return (
    <div className="space-y-3" data-testid="feature-board" aria-busy={queue.busy}>
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      {groupsOf(features).map(([group, items]) => (
        <Group key={group} title={group} count={items.filter((i) => on.has(i.key)).length} total={items.length} testId={`feature-group-${group.toLowerCase().replace(/[^a-z]+/g, '-')}`} open={items.some((i) => on.has(i.key))} anchors={items.map((i) => `feature-${i.key}`)}>
          {items.map((f) => {
            const isOn = f.state !== 'locked' && on.has(f.key);
            const shownState: FeatureBadge['state'] = f.state === 'locked' ? 'locked' : isOn ? (serverOn.has(f.key) ? f.state : 'added') : 'off';
            const st = FEATURE_STATE[shownState];
            const tabs = opens[f.key] ?? [];
            return (
              <div key={f.key} id={`feature-${f.key}`} data-testid={`feature-${f.key}`} data-state={shownState} className={cn('flex items-start gap-3 rounded-lg border p-3', isOn ? 'border-border bg-bg' : 'border-dashed border-border bg-bg-subtle/50')}>
                <span className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full', isOn ? 'bg-success-subtle text-success' : 'bg-bg-subtle text-fg-subtle')}>
                  {f.state === 'locked' ? <Lock className="size-3.5" aria-hidden /> : isOn ? <ShieldCheck className="size-4" aria-hidden /> : <ShieldOff className="size-4" aria-hidden />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5"><span className="text-[0.8125rem] font-medium">{f.name}</span><Badge tone={st.tone}>{st.label}</Badge></div>
                  {tabs.length > 0 && <p className="mt-0.5 break-words text-[0.6875rem] text-fg-muted" data-testid={`feature-opens-${f.key}`}><span className="font-medium">{isOn ? 'Shows in their menu:' : 'Would show:'}</span> {tabs.slice(0, 4).join(', ')}{tabs.length > 4 ? ` and ${tabs.length - 4} more` : ''}</p>}
                  {f.changed && isOn && serverOn.has(f.key) && <p className="mt-0.5 text-[0.6875rem] text-fg-subtle">{f.state === 'added' ? 'Added' : 'Given at setup'}{f.changed.by ? ` by ${f.changed.by}` : ''}{f.changed.at ? ` on ${when(f.changed.at)}` : ''}</p>}
                  {f.state === 'locked' && <p className="mt-0.5 text-[0.6875rem] text-fg-subtle">Your plan or SAMPLEDGE keeps this at company level.</p>}
                </div>
                {editable && f.state !== 'locked' && <Switch checked={isOn} onChange={(v) => toggle(f, v)} label={`${isOn ? 'Take away' : 'Give'} ${f.name}`} testId={`feature-switch-${f.key}`} />}
              </div>
            );
          })}
        </Group>
      ))}
    </div>
  );
}


/** Login details: email, status, last sign-in, two-step sign-in, and a reset link. Passwords are never shown. */
export function LoginCard({ membershipId, login, name }: { membershipId: string | null; login: LoginInfo; name: string }) {
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<Flash>(null);
  return (
    <div className="space-y-2 text-[0.8125rem]" data-testid="login-card">
      <div className="flex items-center gap-2"><Mail className="size-4 text-fg-subtle" aria-hidden /><span className="truncate" data-testid="login-email">{login.email ?? 'No login email'}</span></div>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={loginTone(login.status)} dot>{loginLabel(login.status)}</Badge>
        {login.status !== 'none' && <Badge tone={login.mfaEnabled ? 'success' : 'neutral'}>{login.mfaEnabled ? 'Two-step sign-in on' : 'Two-step sign-in off'}</Badge>}
      </div>
      {login.status !== 'none' && <p className="text-[0.75rem] text-fg-muted">Last sign-in: {login.lastLoginAt ? <LocalTime value={login.lastLoginAt} /> : 'never'}</p>}
      <p className="flex items-center gap-1.5 text-[0.6875rem] text-fg-subtle"><KeyRound className="size-3" aria-hidden /> Passwords are stored encrypted and can never be shown, also not to you.</p>
      {membershipId && login.status === 'active' && (
        <Button size="sm" variant="secondary" loading={pending} data-testid="send-password-reset" onClick={() => start(async () => {
          const r = await sendPasswordResetAction(membershipId);
          setFlash(r.ok ? { tone: 'success', text: `${name}: ${r.message}` } : { tone: 'danger', text: r.message });
        })}>Send a password reset link</Button>
      )}
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
    </div>
  );
}

/** The predefined Employee Workspace set: which sections every employee (and My Day) gets. */
export function DefaultsEditor({ view }: { view: EmployeeDefaultsView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<Flash>(null);
  const [on, setOn] = useState<string[]>(view.sections);
  const changed = on.slice().sort().join() !== view.sections.slice().sort().join();
  const items = useMemo(() => view.catalogue.map((c) => ({ ...c, group: c.group as string })), [view.catalogue]);
  const save = (sections: string[] | null) => start(async () => {
    const r = await setDefaultsAction(sections);
    setFlash(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
    if (r.ok && r.data) setOn(r.data.sections);
    router.refresh();
  });
  return (
    <div className="space-y-3" data-testid="defaults-editor">
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      {groupsOf(items).map(([group, list]) => (
        <Group key={group} title={group} count={list.filter((i) => on.includes(i.key)).length} total={list.length} testId={`default-group-${group.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
          {list.map((c) => (
            <div key={c.key} className="flex items-start gap-3 rounded-lg border border-border bg-bg p-3" data-testid={`default-${c.key}`}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5"><span className="text-[0.8125rem] font-medium">{c.label}</span>{c.basic && <Badge tone="neutral">Always on</Badge>}{c.unavailable && <Badge tone="warning">Not in your plan</Badge>}</div>
                <p className="mt-0.5 text-[0.75rem] text-fg-muted">{c.hint}</p>
              </div>
              {!c.basic && <Switch checked={on.includes(c.key)} disabled={pending} onChange={(v) => setOn((x) => (v ? [...x, c.key] : x.filter((k) => k !== c.key)))} label={`${c.label} in the Employee Workspace basics`} testId={`default-switch-${c.key}`} />}
            </div>
          ))}
        </Group>
      ))}
      <div className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/95 p-3 shadow-pop backdrop-blur">
        <span className="flex-1 text-[0.75rem] text-fg-muted">{view.customised ? `Changed${view.updatedBy ? ` by ${view.updatedBy}` : ''}${view.updatedAt ? ` on ${when(view.updatedAt)}` : ''}.` : 'SampCrew basics.'} People with their own additions or removals keep them.</span>
        {view.customised && <Button variant="secondary" size="sm" disabled={pending} onClick={() => save(null)} data-testid="defaults-reset">Reset to SampCrew basics</Button>}
        <Button size="sm" disabled={!changed} loading={pending} onClick={() => save(on)} data-testid="defaults-save">Save basics</Button>
      </div>
    </div>
  );
}

const STATE_LABEL: Record<FieldState, string> = { optional: 'Optional', required: 'Required', hidden: 'Hidden', locked: 'Locked' };
const STATE_TONE: Record<FieldState, 'neutral' | 'accent' | 'warning' | 'danger'> = { optional: 'neutral', required: 'accent', hidden: 'warning', locked: 'danger' };

/** Field rules: each Add Employee field optional, required, hidden or locked, for every HR Workspace or one. */
export function FieldRulesEditor({ scope, rows, scopeName }: { scope: string; rows: FieldRuleRow[]; scopeName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [flash, setFlash] = useState<Flash>(null);
  const all = scope === 'all';
  const [draft, setDraft] = useState<Record<string, FieldState | null>>(() => Object.fromEntries(rows.map((r) => [r.key, all ? r.company : r.own])));
  const changed = rows.some((r) => (draft[r.key] ?? null) !== (all ? r.company : r.own));
  const groups = groupsOf(rows.map((r) => ({ ...r, group: r.step })));
  const save = () => start(async () => {
    const fields = Object.fromEntries(rows.filter((r) => !r.fixed).map((r) => [r.key, draft[r.key] ?? null]));
    const r = await setFieldRulesAction(scope, fields);
    setFlash(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
    router.refresh();
  });
  return (
    <div className="space-y-3" data-testid="field-rules">
      {flash && <Alert tone={flash.tone}>{flash.text}</Alert>}
      <p className="text-[0.75rem] text-fg-muted">
        {all ? 'These rules apply to every HR Workspace unless one has its own. ' : `Rules for ${scopeName} only. "Follow company form" uses the rule for every HR Workspace. `}
        Locked: shown on records, but only the Super Workspace fills it.
      </p>
      {groups.map(([group, list]) => (
        <Group key={group} title={group} count={list.filter((r) => (draft[r.key] ?? r.company) !== 'hidden').length} total={list.length} testId={`field-group-${group.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
          {list.map((r) => {
            const value = draft[r.key] ?? null;
            const effective = value ?? r.company;
            return (
              <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-bg p-3" data-testid={`field-rule-${r.key}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-[0.8125rem] font-medium">{r.label}</div>
                  <Badge tone={STATE_TONE[effective]}>{STATE_LABEL[effective]}</Badge>
                </div>
                {r.fixed ? <span className="text-[0.6875rem] text-fg-subtle">Always required</span> : (
                  <select aria-label={`Rule for ${r.label}`} data-testid={`field-select-${r.key}`} disabled={pending} value={value ?? ''} onChange={(e) => setDraft((d) => ({ ...d, [r.key]: (e.target.value || null) as FieldState | null }))}
                    className="h-8 rounded-md border border-border bg-surface px-2 text-[0.75rem]">
                    {!all && <option value="">Follow company form ({STATE_LABEL[r.company].toLowerCase()})</option>}
                    {(['optional', 'required', 'hidden', 'locked'] as FieldState[]).map((st) => <option key={st} value={st}>{STATE_LABEL[st]}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </Group>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!changed} loading={pending} onClick={save} data-testid="field-rules-save">Save field rules</Button>
        <Link href="/settings/forms" className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-accent hover:underline"><PlusCircle className="size-3.5" aria-hidden /> Add, edit or remove custom fields</Link>
      </div>
    </div>
  );
}

/** A bold number card for the overview. */
export function CountCard({ label, value, hint, href, tone = 'indigo', testId, icon }: { label: string; value: number | string; hint?: string; href?: string; tone?: 'indigo' | 'teal' | 'amber' | 'rose' | 'sky' | 'violet'; testId: string; icon?: React.ReactNode }) {
  const tones = {
    indigo: 'from-indigo-500/15 to-violet-500/5 text-indigo-600 dark:text-indigo-300',
    teal: 'from-teal-500/15 to-emerald-500/5 text-teal-600 dark:text-teal-300',
    amber: 'from-amber-500/15 to-orange-500/5 text-amber-600 dark:text-amber-300',
    rose: 'from-rose-500/15 to-pink-500/5 text-rose-600 dark:text-rose-300',
    sky: 'from-sky-500/15 to-blue-500/5 text-sky-600 dark:text-sky-300',
    violet: 'from-violet-500/15 to-fuchsia-500/5 text-violet-600 dark:text-violet-300',
  };
  const body = (
    <Card className={cn('crew-ws-card h-full bg-gradient-to-br transition-transform duration-200 hover:-translate-y-0.5', tones[tone])}>
      <CardBody className="flex items-start gap-3">
        {icon && <span className="mt-0.5 rounded-lg bg-surface/80 p-2 shadow-card">{icon}</span>}
        <div className="min-w-0">
          <div className="text-[0.75rem] font-medium text-fg-muted">{label}</div>
          <div className="text-2xl font-semibold text-fg tabular" data-testid={testId}>{value}</div>
          {hint && <div className="text-[0.6875rem] text-fg-subtle">{hint}</div>}
        </div>
      </CardBody>
    </Card>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

