'use client';
import { ORG_NODE_KINDS, ORG_NODE_LABEL, ORG_NODE_STYLE, ORG_TONES, type OrgNodeKind, type OrgNodeView, type OrgPersonView, type OrgTone } from '@crew/contracts';
import { Alert, Button, Dialog, Field, Input, Select, Textarea, cn } from '@crew/ui';
import { Check, Search } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { RoleTags, TAG_ICONS, TONE_CLASS } from '@/components/role-tags';
import { addNodeAction, saveNodeAction, searchPeopleAction } from './actions';

type Person = OrgPersonView & { onChart: boolean };

/**
 * Adds or changes one box of the hierarchy: what it is (founder, CEO, director, department, manager...), who is in it
 * (an employee, or a name typed for someone not on SampCrew), the title shown, its colour and where it sits.
 */
export function NodeEditor({ open, onClose, node, parent, nodes, departments, onSaved }: {
  open: boolean; onClose: () => void; node: OrgNodeView | null; parent: OrgNodeView | null; nodes: OrgNodeView[];
  departments: { id: string; name: string }[]; onSaved: (message: string) => void;
}) {
  const [kind, setKind] = useState<OrgNodeKind>('employee');
  const [personMode, setPersonMode] = useState<'employee' | 'typed'>('employee');
  const [person, setPerson] = useState<Person | OrgPersonView | null>(null);
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [description, setDescription] = useState('');
  const [tone, setTone] = useState<OrgTone | null>(null);
  const [parentId, setParentId] = useState<string>('');
  const [adopt, setAdopt] = useState(true);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [error, setError] = useState<{ text: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    setError(null);
    setQ('');
    setKind(node?.kind ?? (parent ? (parent.kind === 'founder' || parent.kind === 'ceo' ? 'director' : parent.kind === 'director' ? 'department' : parent.kind === 'department' || parent.kind === 'head' ? 'manager' : 'employee') : 'founder'));
    setPerson(node?.person ?? null);
    setPersonMode(node && !node.employeeId && node.kind !== 'department' ? 'typed' : 'employee');
    setName(node && !node.employeeId ? node.name : '');
    setTitle(node?.title && node.title !== node.person?.designation && node.title !== ORG_NODE_LABEL[node.kind] ? node.title : '');
    setDepartmentId(node?.departmentId ?? '');
    setDescription(node?.description ?? '');
    setTone(node ? node.tone : null);
    setParentId(node ? (node.parentId ?? '') : (parent?.id ?? ''));
    setAdopt(true);
  }, [open, node, parent]);

  // Employees matching what is typed (debounced).
  useEffect(() => {
    if (!open || kind === 'department' || personMode !== 'employee') return;
    let live = true;
    const t = setTimeout(() => { void searchPeopleAction(q).then((r) => { if (live && r.ok && r.data) setResults(r.data); }); }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, open, kind, personMode]);

  // Where a box may go: anywhere except itself and its own branch.
  const branch = new Set<string>();
  if (node) {
    branch.add(node.id);
    for (let grew = true; grew;) { grew = false; for (const n of nodes) if (n.parentId && branch.has(n.parentId) && !branch.has(n.id)) { branch.add(n.id); grew = true; } }
  }
  const parents = nodes.filter((n) => !branch.has(n.id));

  // A new box at the top can head the tree (a founder or CEO above everyone else).
  const tops = nodes.filter((n) => n.parentId === null);
  const canHead = !node && !parentId && tops.length > 0 && kind !== 'department' && kind !== 'employee';

  const save = () => {
    const dept = kind === 'department';
    const body = {
      parentId: parentId || null, kind,
      employeeId: !dept && personMode === 'employee' ? (person?.employeeId ?? null) : null,
      name: dept ? (name.trim() || null) : personMode === 'typed' ? name.trim() || null : null,
      title: title.trim() || null,
      departmentId: dept ? departmentId || null : null,
      description: description.trim() || null,
      tone,
      ...(canHead ? { adoptTop: adopt } : {}),
    };
    start(async () => {
      const r = node ? await saveNodeAction(node.id, body) : await addNodeAction(body);
      if (r.ok) { onSaved(r.message ?? 'Saved.'); onClose(); } else setError({ text: r.message, fields: r.fieldErrors });
    });
  };

  const effectiveTone = tone ?? (ORG_NODE_STYLE[kind].tone as OrgTone);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={node ? `Change ${node.name}` : parent ? `Add under ${parent.name}` : 'Add a box at the top'}
      description="People come from your employees, so their photo, designation and role tags stay up to date. Type a name for someone who is not on SampCrew, such as a founder."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={pending} onClick={save} data-testid="oh-save">{node ? 'Save' : 'Add to the hierarchy'}</Button></>}
    >
      <div className="grid gap-5">
        {error && <Alert tone="danger">{error.text}{error.fields && <ul className="mt-1 list-disc pl-5 text-xs">{Object.values(error.fields).slice(0, 6).map((m) => <li key={m}>{m}</li>)}</ul>}</Alert>}
        <div>
          <div className="mb-2 text-[0.8125rem] font-medium">What is it?</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Kind of box">
            {ORG_NODE_KINDS.map((k) => {
              const st = ORG_NODE_STYLE[k];
              const Icon = TAG_ICONS[st.icon]!;
              return (
                <button key={k} type="button" role="radio" aria-checked={kind === k} data-testid={`oh-kind-${k}`} onClick={() => setKind(k)}
                  className={cn('flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-xs transition-all', kind === k ? 'scale-[1.02] border-accent bg-accent/10 font-semibold shadow-sm' : 'border-border hover:border-accent/50')}>
                  <span className={cn('grid size-8 place-items-center rounded-lg bg-gradient-to-br text-white shadow', TONE_CLASS[st.tone]!.pill)}><Icon className="size-4" aria-hidden /></span>
                  {ORG_NODE_LABEL[k]}
                </button>
              );
            })}
          </div>
        </div>

        {kind === 'department' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Department" hint="Pick one of your departments, or type a name below.">
              {(f) => <Select {...f} value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); if (!name) setName(''); }} data-testid="oh-department"><option value="">Type a name instead</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>}
            </Field>
            <Field label="Name shown" hint={departmentId ? 'Leave empty to use the department name.' : undefined}>
              {(f) => <Input {...f} value={name} maxLength={120} placeholder={departments.find((d) => d.id === departmentId)?.name ?? 'Information Technology'} onChange={(e) => setName(e.target.value)} data-testid="oh-name" />}
            </Field>
          </div>
        ) : (
          <div className="grid gap-3">
            <div className="flex gap-1 rounded-lg bg-bg-subtle p-1 text-xs font-medium" role="tablist">
              {(['employee', 'typed'] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={personMode === m} onClick={() => setPersonMode(m)} className={cn('flex-1 rounded-md px-3 py-1.5', personMode === m ? 'bg-surface-raised shadow-sm' : 'text-fg-muted')}>
                  {m === 'employee' ? 'An employee' : 'Someone not on SampCrew'}
                </button>
              ))}
            </div>
            {personMode === 'employee' ? (
              <div className="grid gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
                  <Input aria-label="Find an employee" className="pl-8" value={q} placeholder="Find by name or employee ID" onChange={(e) => setQ(e.target.value)} data-testid="oh-person-search" />
                </div>
                <ul className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-border p-1" aria-label="Employees">
                  {results.map((r) => (
                    <li key={r.employeeId}>
                      <button type="button" data-testid="oh-person-option" onClick={() => setPerson(r)} className={cn('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-bg-subtle', person?.employeeId === r.employeeId && 'bg-accent/10')}>
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{r.name}</span>
                          <span className="block truncate text-xs text-fg-muted">{[r.designation, r.department, r.code].filter(Boolean).join(' · ')}</span>
                        </span>
                        <RoleTags tags={r.roleTags} size="xs" max={1} />
                        {r.onChart && <span className="text-[0.625rem] text-fg-subtle">on the tree</span>}
                        {person?.employeeId === r.employeeId && <Check className="size-4 text-accent" aria-hidden />}
                      </button>
                    </li>
                  ))}
                  {!results.length && <li className="px-2 py-3 text-center text-xs text-fg-subtle">No employee matches.</li>}
                </ul>
                {person && <p className="text-xs text-fg-muted">Chosen: <b className="text-fg">{person.name}</b>{person.designation ? `, ${person.designation}` : ''}</p>}
              </div>
            ) : (
              <Field label="Name">{(f) => <Input {...f} value={name} maxLength={120} placeholder="Manish Arora" onChange={(e) => setName(e.target.value)} data-testid="oh-name" />}</Field>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title shown" hint={kind === 'department' ? 'For example: 6 engineers, Noida office' : 'Leave empty to show their designation.'}>
            {(f) => <Input {...f} value={title} maxLength={120} placeholder={kind === 'founder' ? 'CEO & Founder' : kind === 'director' ? 'Director of IT' : kind === 'manager' ? 'IT Manager' : ''} onChange={(e) => setTitle(e.target.value)} data-testid="oh-title" />}
          </Field>
          <Field label="Sits under">
            {(f) => <Select {...f} value={parentId} onChange={(e) => setParentId(e.target.value)} data-testid="oh-parent"><option value="">The top of the hierarchy</option>{parents.map((n) => <option key={n.id} value={n.id}>{n.name}{n.title ? ` (${n.title})` : ''}</option>)}</Select>}
          </Field>
        </div>
        {canHead && (
          <label className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3 text-[0.8125rem]">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-accent,#6366f1)]" checked={adopt} onChange={(e) => setAdopt(e.target.checked)} data-testid="oh-adopt-top" />
            <span><span className="font-medium">Head the whole tree</span><span className="block text-fg-muted">{tops.length === 1 ? `${tops[0]!.name} moves` : `The ${tops.length} boxes now at the top move`} under this box, with everyone below them.</span></span>
          </label>
        )}
        <Field label="About (optional)" hint="Shown when someone opens the box.">{(f) => <Textarea {...f} rows={2} value={description} maxLength={400} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <div>
          <div className="mb-2 text-[0.8125rem] font-medium">Colour</div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
            {ORG_TONES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={effectiveTone === t} aria-label={t} onClick={() => setTone(t)}
                className={cn('size-8 rounded-full bg-gradient-to-br shadow-sm ring-offset-2 ring-offset-surface-raised transition-transform hover:scale-110', TONE_CLASS[t]!.pill, effectiveTone === t && 'ring-2 ring-accent')} />
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** Moves a box (with everything under it) under another box. */
export function MoveDialog({ node, nodes, onClose, onMove }: { node: OrgNodeView | null; nodes: OrgNodeView[]; onClose: () => void; onMove: (parentId: string | null) => void }) {
  const [to, setTo] = useState('');
  useEffect(() => { setTo(node?.parentId ?? ''); }, [node]);
  if (!node) return null;
  const branch = new Set<string>([node.id]);
  for (let grew = true; grew;) { grew = false; for (const n of nodes) if (n.parentId && branch.has(n.parentId) && !branch.has(n.id)) { branch.add(n.id); grew = true; } }
  return (
    <Dialog open onClose={onClose} title={`Move ${node.name}`} description={node.descendants ? `The ${node.descendants} under ${node.name} move with it.` : undefined}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => onMove(to || null)} data-testid="oh-move-save">Move</Button></>}>
      <Field label="Put it under">
        {(f) => <Select {...f} value={to} onChange={(e) => setTo(e.target.value)} data-testid="oh-move-parent"><option value="">The top of the hierarchy</option>{nodes.filter((n) => !branch.has(n.id)).map((n) => <option key={n.id} value={n.id}>{n.name}{n.title ? ` (${n.title})` : ''}</option>)}</Select>}
      </Field>
    </Dialog>
  );
}

/** Removing a box: only the box (its people move up a level) or the whole branch. */
export function RemoveDialog({ node, onClose, onRemove, pending }: { node: OrgNodeView | null; onClose: () => void; onRemove: (branch: boolean) => void; pending: boolean }) {
  if (!node) return null;
  return (
    <Dialog open onClose={onClose} title={`Remove ${node.name}?`} description="This changes the hierarchy only. Employee records stay as they are."
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        {node.descendants > 0 && <Button variant="secondary" loading={pending} onClick={() => onRemove(true)} data-testid="oh-remove-branch">Remove with the {node.descendants} under it</Button>}
        <Button variant="danger" loading={pending} onClick={() => onRemove(false)} data-testid="oh-remove-one">{node.descendants ? 'Remove only this box' : 'Remove'}</Button>
      </>}>
      {node.descendants > 0 ? <p className="text-sm">The {node.descendants} under {node.name} move up a level unless you remove the whole branch.</p> : <p className="text-sm">{node.name} leaves the hierarchy.</p>}
    </Dialog>
  );
}
