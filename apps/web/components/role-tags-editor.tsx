'use client';
import { MAX_ROLE_TAGS, ROLE_TAG_KINDS, ROLE_TAG_STYLE, suggestRoleTag, type RoleTag, type RoleTagKind } from '@crew/contracts';
import { Alert, Button, Dialog, Field, Input, cn } from '@crew/ui';
import { Plus, Tags, Trash2, Wand2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveRoleTagsAction } from '@/app/(app)/organization-hierarchy/actions';
import { RoleTagPill, TAG_ICONS, TONE_CLASS } from './role-tags';

const IDEAS: RoleTag[] = [
  { label: 'CEO & Founder', kind: 'founder' }, { label: 'Director of IT', kind: 'director' }, { label: 'Head of Sales', kind: 'head' },
  { label: 'HR Manager', kind: 'hr_manager' }, { label: 'Sales Manager', kind: 'manager' }, { label: 'IT Manager', kind: 'manager' },
  { label: 'Team Lead', kind: 'lead' }, { label: 'Senior Developer', kind: 'specialist' },
];

/**
 * Gives a person up to three role tags ("Sales Manager", "Director of IT"). Opens from the profile, the employee record
 * and the Organization Hierarchy, for the Super Workspace and an HR Workspace it handed the hierarchy to.
 */
export function RoleTagsEditor({ employeeId, name, tags, designation, department, compact }: {
  employeeId: string; name: string; tags: RoleTag[]; designation?: string | null; department?: string | null; compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RoleTag[]>(tags);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<RoleTagKind>('manager');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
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

  return (
    <>
      <Button type="button" size="sm" variant={compact ? 'ghost' : 'secondary'} data-testid="edit-role-tags" onClick={() => { setDraft(tags); setError(null); setOpen(true); }}>
        <Tags className="size-3.5" aria-hidden />{tags.length ? 'Role tags' : 'Add role tag'}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Role tags for ${name}`}
        description="Tags show next to the name everywhere in SampCrew and in the Organization Hierarchy, so everyone knows who leads what. Up to three."
        size="lg"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={pending} onClick={save} data-testid="save-role-tags">Save tags</Button></>}
      >
        <div className="grid gap-5">
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="rounded-xl border border-dashed border-border bg-bg-subtle/60 p-4">
            <div className="mb-2 text-xs font-medium text-fg-muted">How it looks</div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{name}</span>
              {draft.length ? draft.map((t) => (
                <span key={t.label} className="inline-flex items-center gap-1">
                  <RoleTagPill tag={t} size="md" />
                  <button type="button" aria-label={`Remove ${t.label}`} className="rounded-full p-1 text-fg-subtle hover:bg-danger/10 hover:text-danger" onClick={() => setDraft(draft.filter((x) => x !== t))}><Trash2 className="size-3.5" /></button>
                </span>
              )) : <span className="text-sm text-fg-subtle">No tags yet</span>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Tag" hint="For example Sales Manager, Director of IT, HR Manager">
              {(p) => <Input {...p} value={label} maxLength={40} placeholder="Sales Manager" data-testid="role-tag-label" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add({ label, kind }); } }} />}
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
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[0.8125rem] font-medium"><Wand2 className="size-3.5 text-accent" aria-hidden />Quick picks</div>
            <div className="flex flex-wrap gap-1.5">
              {suggestion && !has(suggestion.label) && (
                <button type="button" disabled={full} onClick={() => add(suggestion)} className="rounded-full outline-offset-2 disabled:opacity-40" title="From their designation" data-testid="role-tag-suggestion">
                  <RoleTagPill tag={suggestion} size="sm" className="ring-2 ring-accent/60" />
                </button>
              )}
              {IDEAS.filter((t) => !has(t.label) && t.label !== suggestion?.label).map((t) => (
                <button key={t.label} type="button" disabled={full} onClick={() => add(t)} className="rounded-full opacity-90 outline-offset-2 hover:opacity-100 disabled:opacity-40"><RoleTagPill tag={t} size="sm" /></button>
              ))}
            </div>
            {full && <p className="mt-2 text-xs text-fg-subtle">Three tags is the most. Remove one to add another.</p>}
          </div>
        </div>
      </Dialog>
    </>
  );
}
