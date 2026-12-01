'use client';
import { MAX_ROLE_TAGS, ROLE_TAG_KINDS, ROLE_TAG_STYLE, suggestRoleTag, type RoleTag, type RoleTagHistoryEntry, type RoleTagKind, type RoleTagSetup, type ShownRoleTag } from '@crew/contracts';
import { Alert, Button, Dialog, Field, Input, cn } from '@crew/ui';
import { GitBranch, History, Lock, Plus, Tags, Trash2, Wand2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { saveRoleTagsAction, tagHistoryAction, tagSetupAction } from '@/app/(app)/organization-hierarchy/actions';
import { RoleTagPill, TAG_ICONS, TONE_CLASS } from './role-tags';

const AUTO_WHY: Record<string, string> = {
  reporting_manager: 'someone reports to them',
  department_head: 'their department names them its head',
  hr_manager: 'someone has them as HR manager',
};

/**
 * Gives a person up to three leadership tags ("IT Head", "Director", "HR Manager"). Opens from the profile, the
 * employee record and the Organization Hierarchy, for the Super Workspace and an HR Workspace it handed the hierarchy
 * to. The tags come from the Super Workspace's list of leadership designations (the Super Workspace may also type a new
 * one). Tags SampCrew adds from the hierarchy (Reporting Manager, Head of a department, HR Manager) show here but are
 * not edited: they follow the records by themselves. A tag says who someone is; it never gives access.
 */
export function RoleTagsEditor({ employeeId, name, tags, designation, department, compact }: {
  employeeId: string; name: string; tags: ShownRoleTag[]; designation?: string | null; department?: string | null; compact?: boolean;
}) {
  const router = useRouter();
  const given = tags.filter((t) => !t.auto).map((t) => ({ label: t.label, kind: t.kind }));
  const auto = tags.filter((t) => t.auto);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RoleTag[]>(given);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<RoleTagKind>('head');
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<RoleTagSetup | null>(null);
  const [history, setHistory] = useState<RoleTagHistoryEntry[] | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    let live = true;
    void tagSetupAction().then((r) => { if (live && r.ok && r.data) setSetup(r.data); });
    void tagHistoryAction(employeeId).then((r) => { if (live && r.ok && r.data) setHistory(r.data); });
    return () => { live = false; };
  }, [open, employeeId]);

  // An HR Workspace picks from the Super Workspace's list when the list is required; the Super Workspace may type.
  const listOnly = Boolean(setup && !setup.canConfigure && setup.settings.hrCatalogueOnly);
  const suggestion = suggestRoleTag(designation, department);
  const full = draft.length >= MAX_ROLE_TAGS;
  const has = (l: string) => draft.some((t) => t.label.toLowerCase() === l.trim().toLowerCase());
  const add = (t: RoleTag) => {
    if (full || !t.label.trim() || has(t.label)) return;
    setDraft([...draft, { label: t.label.trim().slice(0, 40), kind: t.kind }]);
    setLabel('');
  };
  const save = () => start(async () => {
    const r = await saveRoleTagsAction(employeeId, draft);
    if (r.ok) { setOpen(false); setError(null); router.refresh(); } else setError(r.message);
  });
  const picks = setup?.catalogue ?? [];

  return (
    <>
      <Button type="button" size="sm" variant={compact ? 'ghost' : 'secondary'} data-testid="edit-role-tags" onClick={() => { setDraft(given); setError(null); setOpen(true); }}>
        <Tags className="size-3.5" aria-hidden />{given.length ? 'Leadership tags' : 'Add leadership tag'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Leadership tags for ${name}`}
        description="Tags show next to the name on every screen of SampCrew, so everyone knows who leads what. Up to three. A tag says who someone is; it never gives access."
        size="lg"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={save} data-testid="save-role-tags">Save tags</Button></>}
      >
        <div className="grid gap-5">
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="rounded-xl border border-dashed border-border bg-bg-subtle/60 p-4">
            <div className="mb-2 text-xs font-medium text-fg-muted">How it looks</div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{name}</span>
              {draft.map((t) => (
                <span key={t.label} className="inline-flex items-center gap-1">
                  <RoleTagPill tag={t} size="md" />
                  <button type="button" aria-label={`Remove ${t.label}`} className="rounded-full p-1 text-fg-subtle hover:bg-danger/10 hover:text-danger" onClick={() => setDraft(draft.filter((x) => x !== t))}><Trash2 className="size-3.5" /></button>
                </span>
              ))}
              {auto.filter((a) => !draft.some((t) => t.kind === a.kind || t.label.toLowerCase() === a.label.toLowerCase())).map((t) => <RoleTagPill key={t.label} tag={t} size="md" className="opacity-90" />)}
              {!draft.length && !auto.length && <span className="text-sm text-fg-subtle">No tags yet</span>}
            </div>
            {auto.length > 0 && (
              <p className="mt-3 flex items-start gap-1.5 text-xs text-fg-muted" data-testid="auto-tags-note">
                <GitBranch className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                <span>{auto.map((a) => `${a.label} comes from the Organization Hierarchy (${AUTO_WHY[a.auto!] ?? 'the records'})`).join('. ')}. It changes by itself when that changes, and steps aside when a tag you give says the same.</span>
              </p>
            )}
          </div>

          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-medium"><Wand2 className="size-3.5 text-accent" aria-hidden />Leadership designations{listOnly && <span className="inline-flex items-center gap-1 text-xs font-normal text-fg-muted"><Lock className="size-3" aria-hidden />set by your Super Workspace</span>}</div>
            <div className="flex flex-wrap gap-1.5" data-testid="role-tag-catalogue">
              {suggestion && !has(suggestion.label) && !listOnly && (
                <button type="button" disabled={full} onClick={() => add(suggestion)} className="rounded-full outline-offset-2 disabled:opacity-40" title="From their designation" data-testid="role-tag-suggestion">
                  <RoleTagPill tag={suggestion} size="sm" className="ring-2 ring-accent/60" />
                </button>
              )}
              {picks.filter((t) => !has(t.label)).map((t) => (
                <button key={t.label} type="button" disabled={full} onClick={() => add(t)} title={t.description ?? undefined} className="rounded-full opacity-90 outline-offset-2 hover:opacity-100 disabled:opacity-40" data-testid="role-tag-pick"><RoleTagPill tag={t} size="sm" /></button>
              ))}
              {!setup && <span className="text-xs text-fg-subtle">Loading the list…</span>}
            </div>
            {full && <p className="mt-2 text-xs text-fg-subtle">Three tags is the most. Remove one to add another.</p>}
          </div>

          {!listOnly && (
            <>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <Field label="Or type one" hint={setup?.canConfigure ? 'As the Super Workspace you may give a designation that is not on the list.' : 'For example IT Head, Director, HR Manager'}>
                  {(p) => <Input {...p} value={label} maxLength={40} placeholder="IT Head" data-testid="role-tag-label" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add({ label, kind }); } }} />}
                </Field>
                <Button type="button" variant="secondary" disabled={full || !label.trim() || has(label)} onClick={() => add({ label, kind })} data-testid="add-role-tag"><Plus className="size-4" />Add</Button>
              </div>
              <div>
                <div className="mb-2 text-[0.8125rem] font-medium">Style</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Tag style">
                  {ROLE_TAG_KINDS.map((k) => {
                    const st = ROLE_TAG_STYLE[k];
                    const Icon = TAG_ICONS[st.icon]!;
                    return (
                      <button
                        key={k} type="button" role="radio" aria-checked={kind === k} data-testid={`role-kind-${k}`}
                        onClick={() => setKind(k)}
                        className={cn('flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors', kind === k ? 'border-accent bg-accent/10 font-semibold' : 'border-border hover:border-accent/50')}
                      >
                        <span className={cn('grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br text-white', TONE_CLASS[st.tone]!.pill)}><Icon className="size-3.5" aria-hidden /></span>
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {history && (
            <div data-testid="role-tag-history">
              <div className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-medium"><History className="size-3.5 text-accent" aria-hidden />History</div>
              {history.length ? (
                <ol className="grid gap-1.5 text-xs text-fg-muted">
                  {history.slice(0, 8).map((h) => (
                    <li key={h.at} className="flex flex-wrap gap-x-1.5">
                      <span className="font-medium text-fg" suppressHydrationWarning>{new Date(h.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      <span>{h.by ?? 'Someone'}:</span>
                      <span>{h.from.length ? h.from.join(', ') : 'no tags'} → {h.to.length ? h.to.join(', ') : 'no tags'}</span>
                    </li>
                  ))}
                </ol>
              ) : <p className="text-xs text-fg-subtle">No changes yet.</p>}
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
