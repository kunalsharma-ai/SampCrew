'use client';
import { ROLE_TAG_KINDS, ROLE_TAG_STYLE, type RoleTagCatalogueItem, type RoleTagKind, type RoleTagSettings, type RoleTagSetup } from '@crew/contracts';
import { Alert, Button, Dialog, Input, Select, Switch } from '@crew/ui';
import { Plus, Tags, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { RoleTagPill } from '@/components/role-tags';
import { saveCatalogueAction, saveTagSettingsAction, tagSetupAction } from './actions';

const AUTO: { key: keyof RoleTagSettings; label: string; hint: string }[] = [
  { key: 'reportingManager', label: 'Reporting Manager', hint: 'Everyone who has someone reporting to them.' },
  { key: 'departmentHead', label: 'Head of <department>', hint: 'The head each department names.' },
  { key: 'hrManager', label: 'HR Manager', hint: 'Everyone who is someone’s HR manager.' },
];

/**
 * The Super Workspace's leadership designations (1 December 2026, Kunal): the list of tags people may be given
 * (Founder, Director, IT Head, HR Manager, Team Leader ... and any the company adds), the tags SampCrew gives by
 * itself from the hierarchy, and whether an HR Workspace must pick from the list. HR sees the list read only.
 */
export function TagSetupButton({ variant = 'hero' }: { variant?: 'hero' | 'plain' }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [setup, setSetup] = useState<RoleTagSetup | null>(null);
  const [items, setItems] = useState<RoleTagCatalogueItem[]>([]);
  const [settings, setSettings] = useState<RoleTagSettings | null>(null);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<RoleTagKind>('head');
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    void tagSetupAction().then((r) => {
      if (r.ok && r.data) { setSetup(r.data); setItems(r.data.catalogue); setSettings(r.data.settings); }
    });
  }, [open]);

  const can = Boolean(setup?.canConfigure);
  const has = (l: string) => items.some((i) => i.label.toLowerCase() === l.trim().toLowerCase());
  const add = () => {
    if (!label.trim() || has(label)) return;
    setItems([...items, { label: label.trim().slice(0, 40), kind, description: null }]);
    setLabel('');
  };
  const save = () => start(async () => {
    const a = await saveCatalogueAction(items);
    const b = a.ok && settings ? await saveTagSettingsAction(settings) : a;
    setNotice(a.ok && b.ok ? { tone: 'success', text: 'Saved. Every screen shows the change on its next load.' } : { tone: 'danger', text: (a.ok ? b : a).message ?? 'Could not save' });
    if (a.ok && b.ok) router.refresh();
  });

  return (
    <>
      <Button variant="secondary" size="sm" data-testid="oh-tag-setup" onClick={() => setOpen(true)}
        className={variant === 'hero' ? 'bg-white/15 text-white ring-1 ring-white/30 hover:bg-white/25' : undefined}>
        <Tags className="size-3.5" aria-hidden />Leadership tags
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Leadership tags"
        description="The designations people may be given, shown next to their name on every screen. Tags say who someone is; access stays with Workspace Permissions."
        footer={can ? <><Button variant="ghost" onClick={() => setOpen(false)}>Close</Button><Button loading={pending} onClick={save} data-testid="oh-tag-setup-save">Save</Button></> : <Button variant="ghost" onClick={() => setOpen(false)}>Close</Button>}
      >
        {!setup || !settings ? <p className="text-sm text-fg-subtle">Loading…</p> : (
          <div className="grid gap-6">
            {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
            {!can && <Alert tone="info">Your Super Workspace sets this list. You give people tags from it.</Alert>}
            <section>
              <h3 className="mb-2 text-[0.8125rem] font-semibold">Leadership designations</h3>
              <ul className="grid gap-1.5" data-testid="oh-catalogue">
                {items.map((it, i) => (
                  <li key={`${it.label}-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5">
                    <RoleTagPill tag={it} size="sm" />
                    {can && (
                      <>
                        <div className="ml-auto w-44 shrink-0">
                          <Select aria-label={`Style of ${it.label}`} className="h-8 text-xs" value={it.kind} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, kind: e.target.value as RoleTagKind } : x)))}>
                            {ROLE_TAG_KINDS.map((k) => <option key={k} value={k}>{ROLE_TAG_STYLE[k].label}</option>)}
                          </Select>
                        </div>
                        <button type="button" aria-label={`Remove ${it.label}`} className="rounded p-1 text-fg-subtle hover:bg-danger/10 hover:text-danger" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {can && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="min-w-48 flex-1"><Input aria-label="New designation" value={label} maxLength={40} placeholder="Project Management Head" data-testid="oh-catalogue-label" onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /></div>
                  <div className="w-44 shrink-0">
                    <Select aria-label="Style" value={kind} onChange={(e) => setKind(e.target.value as RoleTagKind)}>
                      {ROLE_TAG_KINDS.map((k) => <option key={k} value={k}>{ROLE_TAG_STYLE[k].label}</option>)}
                    </Select>
                  </div>
                  <Button type="button" variant="secondary" disabled={!label.trim() || has(label)} onClick={add} data-testid="oh-catalogue-add"><Plus className="size-4" />Add</Button>
                </div>
              )}
            </section>
            <section>
              <h3 className="mb-1 text-[0.8125rem] font-semibold">Tags SampCrew adds from the hierarchy</h3>
              <p className="mb-2 text-xs text-fg-muted">They follow the records: change someone’s reporting manager or a department’s head and the tag moves at once, everywhere.</p>
              <div className="grid gap-2">
                {AUTO.map((a) => (
                  <div key={a.key} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                    <span><span className="block text-[0.8125rem] font-medium">{a.label}</span><span className="block text-xs text-fg-muted">{a.hint}</span></span>
                    <Switch checked={settings[a.key]} disabled={!can} onChange={(v) => setSettings({ ...settings, [a.key]: v })} label={a.label} testId={`oh-auto-${a.key}`} />
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                  <span><span className="block text-[0.8125rem] font-medium">HR Workspaces pick from this list only</span><span className="block text-xs text-fg-muted">Off: an HR Workspace handed the hierarchy may also type its own. Nobody tags themselves.</span></span>
                  <Switch checked={settings.hrCatalogueOnly} disabled={!can} onChange={(v) => setSettings({ ...settings, hrCatalogueOnly: v })} label="HR Workspaces pick from this list only" testId="oh-auto-hrCatalogueOnly" />
                </div>
              </div>
            </section>
          </div>
        )}
      </Dialog>
    </>
  );
}
