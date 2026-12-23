'use client';
import {
  STUDIO_CAPABILITIES,
  STUDIO_CAPABILITY_LABEL,
  STUDIO_CATEGORIES,
  STUDIO_CATEGORY_INFO,
  STUDIO_DESIGN_LIST,
  type StudioAnalyticsView,
  type StudioBlock,
  type StudioCapability,
  type StudioCategory,
  type StudioLogRow,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, Select, Textarea } from '@crew/ui';
import { Download, Mail } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { LocalTime } from '@/components/local-time';
import { loadDefaultTemplateAction, previewDefaultAction, resetDefaultTemplateAction, saveCompanyStudioAction, saveDefaultTemplateAction, saveStudioSettingsAction } from './actions';
import { LabeledSwitch } from './labeled-switch';

export interface ConsoleStudioSettings {
  enabled: boolean;
  allowTransfer: { hr: boolean; employee: boolean };
  ceilings: { hr: StudioCapability[]; employee: StudioCapability[] };
  allowBranding: boolean;
  allowCustomHtml: boolean;
  disabledCategories: StudioCategory[];
  disabledEvents: string[];
  dailyLimit: number;
  brand: { companyName?: string; tagline?: string; website?: string; email?: string; primary?: string | null; footerText?: string };
  updatedAt: string | null;
  updatedBy: string | null;
}
export interface ConsoleStudioCompany {
  id: string;
  name: string;
  status: string;
  on: boolean;
  reason: string | null;
  override: {
    access: 'inherit' | 'on' | 'off';
    dailyLimit: number | null;
    allowTransfer: { hr: boolean; employee: boolean } | null;
    allowBranding: boolean | null;
    allowCustomHtml: boolean | null;
    disabledCategories: StudioCategory[] | null;
    note?: string | null;
  };
  sent30d: number;
  failed30d: number;
}
export interface ConsoleStudioTemplate {
  key: string;
  category: StudioCategory;
  name: string;
  audience: string;
  security: boolean;
  trigger: string;
  design: string;
  custom: boolean;
  status: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

type Note = { tone: 'success' | 'danger'; text: string } | null;
const NoteLine = ({ note }: { note: Note }) =>
  note ? (
    <p role="status" data-testid="console-studio-note" className={note.tone === 'danger' ? 'text-sm text-danger' : 'text-sm text-success'}>
      {note.text}
    </p>
  ) : null;

// ---------------------------------------------------------------------------------------------------------------------
export function SettingsView({ data }: { data: ConsoleStudioSettings }) {
  const router = useRouter();
  const [s, setS] = useState(data);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await saveStudioSettingsAction({
        enabled: s.enabled,
        allowTransfer: s.allowTransfer,
        ceilings: s.ceilings,
        allowBranding: s.allowBranding,
        allowCustomHtml: s.allowCustomHtml,
        disabledCategories: s.disabledCategories,
        disabledEvents: s.disabledEvents,
        dailyLimit: s.dailyLimit,
        brand: {
          companyName: s.brand.companyName ?? '',
          tagline: s.brand.tagline ?? '',
          website: s.brand.website ?? '',
          email: s.brand.email ?? '',
          primary: s.brand.primary || null,
          footerText: s.brand.footerText ?? '',
        },
      });
      setNote(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
      router.refresh();
    });
  const ceiling = (lvl: 'hr' | 'employee') => (
    <div className="grid gap-2 sm:grid-cols-2">
      {STUDIO_CAPABILITIES.map((c) => (
        <Checkbox
          key={c}
          label={STUDIO_CAPABILITY_LABEL[c].name}
          description={STUDIO_CAPABILITY_LABEL[c].hint}
          checked={s.ceilings[lvl].includes(c)}
          onChange={(e) => setS({ ...s, ceilings: { ...s.ceilings, [lvl]: e.target.checked ? [...s.ceilings[lvl], c] : s.ceilings[lvl].filter((x) => x !== c) } })}
          data-testid={`ceiling-${lvl}-${c}`}
        />
      ))}
    </div>
  );
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Email Studio for every company" description="Off: every company’s emails go out in SampCrew’s standard design, and nobody sees Email Studio." />
        <CardBody className="space-y-3">
          <LabeledSwitch checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label="Email Studio is on" testId="studio-enabled" />
          <Field label="Emails a company may send through Email Studio per day" hint="0: no limit. Security emails always go out; the rest waits for the next day.">
            {(p) => <Input {...p} type="number" min={0} value={s.dailyLimit} onChange={(e) => setS({ ...s, dailyLimit: Math.max(0, Number(e.target.value) || 0) })} className="max-w-40" />}
          </Field>
          <LabeledSwitch checked={s.allowBranding} onChange={(v) => setS({ ...s, allowBranding: v })} label="Companies may use their own branding (logo, colours, pictures)" />
          <LabeledSwitch checked={s.allowCustomHtml} onChange={(v) => setS({ ...s, allowCustomHtml: v })} label="Companies may write their own HTML" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="What the Super Workspace may hand down" description="The most the HR and Employee Workspaces can be given. The Super Workspace chooses within this." />
        <CardBody className="space-y-5">
          <div className="space-y-2">
            <LabeledSwitch
              checked={s.allowTransfer.hr}
              onChange={(v) => setS({ ...s, allowTransfer: { ...s.allowTransfer, hr: v } })}
              label="May hand Email Studio to HR Workspaces"
              testId="transfer-hr"
            />
            {s.allowTransfer.hr && ceiling('hr')}
          </div>
          <div className="space-y-2 border-t border-border pt-4">
            <LabeledSwitch
              checked={s.allowTransfer.employee}
              onChange={(v) => setS({ ...s, allowTransfer: { ...s.allowTransfer, employee: v } })}
              label="May hand Email Studio to Employee Workspaces"
              testId="transfer-employee"
            />
            {s.allowTransfer.employee && ceiling('employee')}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Kinds of email switched off" description="Off here: no company sends them, whatever their own settings say. Security emails in a category still go out." />
        <CardBody className="flex flex-wrap gap-x-5 gap-y-2">
          {STUDIO_CATEGORIES.map((c) => (
            <Checkbox
              key={c}
              label={STUDIO_CATEGORY_INFO[c].label}
              checked={s.disabledCategories.includes(c)}
              onChange={(e) => setS({ ...s, disabledCategories: e.target.checked ? [...s.disabledCategories, c] : s.disabledCategories.filter((x) => x !== c) })}
            />
          ))}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="SampCrew’s own emails" description="Password resets and new-company emails, sent before a company exists or outside one." />
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <Field label="Name in the header">
            {(p) => <Input {...p} value={s.brand.companyName ?? ''} placeholder="SampCrew" onChange={(e) => setS({ ...s, brand: { ...s.brand, companyName: e.target.value } })} />}
          </Field>
          <Field label="Tagline">
            {(p) => <Input {...p} value={s.brand.tagline ?? ''} placeholder="by SAMPLEDGE" onChange={(e) => setS({ ...s, brand: { ...s.brand, tagline: e.target.value } })} />}
          </Field>
          <Field label="Website">{(p) => <Input {...p} value={s.brand.website ?? ''} onChange={(e) => setS({ ...s, brand: { ...s.brand, website: e.target.value } })} />}</Field>
          <Field label="Support email">{(p) => <Input {...p} value={s.brand.email ?? ''} onChange={(e) => setS({ ...s, brand: { ...s.brand, email: e.target.value } })} />}</Field>
          <Field label="Footer" className="sm:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={s.brand.footerText ?? ''} onChange={(e) => setS({ ...s, brand: { ...s.brand, footerText: e.target.value } })} />}
          </Field>
        </CardBody>
      </Card>
      <NoteLine note={note} />
      <div className="flex items-center gap-3">
        <Button onClick={save} loading={pending} data-testid="studio-settings-save">
          Save
        </Button>
        {data.updatedAt && (
          <span className="text-xs text-fg-muted">
            Last saved <LocalTime value={data.updatedAt} />
            {data.updatedBy ? ` by ${data.updatedBy}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
export function CompaniesView({ rows }: { rows: ConsoleStudioCompany[] }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<ConsoleStudioCompany | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const list = rows.filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  const save = () =>
    edit &&
    start(async () => {
      const o = edit.override;
      const r = await saveCompanyStudioAction(edit.id, {
        access: o.access,
        dailyLimit: o.dailyLimit,
        allowTransfer: o.allowTransfer,
        allowBranding: o.allowBranding,
        allowCustomHtml: o.allowCustomHtml,
        disabledCategories: o.disabledCategories,
        note: o.note ?? '',
      });
      setNote(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
      if (r.ok) {
        setEdit(null);
        router.refresh();
      }
    });
  const set = (patch: Partial<ConsoleStudioCompany['override']>) => setEdit((e) => (e ? { ...e, override: { ...e.override, ...patch } } : e));
  return (
    <div className="space-y-4">
      <Input className="max-w-sm" placeholder="Find a company" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a company" />
      <NoteLine note={note} />
      <Card>
        <CardBody className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="studio-companies">
            <thead>
              <tr className="text-left text-xs text-fg-muted">
                <th className="py-2 pr-3">Company</th>
                <th className="pr-3">Email Studio</th>
                <th className="pr-3">Own settings</th>
                <th className="pr-3">Last 30 days</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.map((c) => (
                <tr key={c.id} data-testid="studio-company" data-on={c.on ? 'yes' : 'no'}>
                  <td className="py-2 pr-3 font-medium">{c.name}</td>
                  <td className="pr-3">
                    <Badge tone={c.on ? 'success' : 'neutral'}>{c.on ? 'On' : 'Off'}</Badge>
                    {!c.on && c.reason && <span className="block text-xs text-fg-muted">{c.reason}</span>}
                  </td>
                  <td className="pr-3 text-xs text-fg-muted">
                    {c.override.access === 'inherit' ? 'As for everyone' : c.override.access === 'on' ? 'Always on' : 'Switched off'}
                    {c.override.dailyLimit !== null ? ` · ${c.override.dailyLimit}/day` : ''}
                    {c.override.note ? ` · ${c.override.note}` : ''}
                  </td>
                  <td className="pr-3 text-xs">
                    {c.sent30d} delivered{c.failed30d ? <span className="text-danger"> · {c.failed30d} failed</span> : ''}
                  </td>
                  <td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => setEdit(structuredClone(c))}>
                      Change
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
      </Card>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit ? `Email Studio for ${edit.name}` : ''}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending} data-testid="company-studio-save">
              Save
            </Button>
          </>
        }
      >
        {edit && (
          <div className="space-y-3">
            <Field label="Email Studio">
              {(p) => (
                <Select {...p} value={edit.override.access} onChange={(e) => set({ access: e.target.value as 'inherit' })} data-testid="company-access">
                  <option value="inherit">As for every company (and the plan)</option>
                  <option value="on">On, whatever the plan</option>
                  <option value="off">Off for this company</option>
                </Select>
              )}
            </Field>
            <Field label="Daily limit" hint="Empty: the global limit">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  value={edit.override.dailyLimit ?? ''}
                  onChange={(e) => set({ dailyLimit: e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0) })}
                />
              )}
            </Field>
            <Field label="Branding">
              {(p) => (
                <Select
                  {...p}
                  value={edit.override.allowBranding === null ? '' : String(edit.override.allowBranding)}
                  onChange={(e) => set({ allowBranding: e.target.value === '' ? null : e.target.value === 'true' })}
                >
                  <option value="">As for every company</option>
                  <option value="true">Allowed</option>
                  <option value="false">Not allowed</option>
                </Select>
              )}
            </Field>
            <Field label="Own HTML">
              {(p) => (
                <Select
                  {...p}
                  value={edit.override.allowCustomHtml === null ? '' : String(edit.override.allowCustomHtml)}
                  onChange={(e) => set({ allowCustomHtml: e.target.value === '' ? null : e.target.value === 'true' })}
                >
                  <option value="">As for every company</option>
                  <option value="true">Allowed</option>
                  <option value="false">Not allowed</option>
                </Select>
              )}
            </Field>
            <Field label="Hand down to HR and Employee Workspaces">
              {(p) => (
                <Select
                  {...p}
                  value={edit.override.allowTransfer === null ? '' : `${edit.override.allowTransfer.hr}-${edit.override.allowTransfer.employee}`}
                  onChange={(e) => set({ allowTransfer: e.target.value === '' ? null : { hr: e.target.value.startsWith('true'), employee: e.target.value.endsWith('true') } })}
                >
                  <option value="">As for every company</option>
                  <option value="true-true">HR and Employee Workspaces</option>
                  <option value="true-false">HR Workspaces only</option>
                  <option value="false-false">Neither</option>
                </Select>
              )}
            </Field>
            <Field label="Note (why)">{(p) => <Input {...p} value={edit.override.note ?? ''} onChange={(e) => set({ note: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
type Editing = { eventKey: string; name: string; subject: string; preheader: string; design: string; useBrandColours: boolean; blocks: StudioBlock[]; status: string; custom: boolean };

export function TemplatesView({ rows }: { rows: ConsoleStudioTemplate[] }) {
  const router = useRouter();
  const [cat, setCat] = useState<StudioCategory>('account');
  const [edit, setEdit] = useState<Editing | null>(null);
  const [html, setHtml] = useState('');
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!edit) return;
    const h = setTimeout(async () => {
      const r = await previewDefaultAction({
        name: edit.name,
        subject: edit.subject,
        preheader: edit.preheader,
        design: edit.design,
        useBrandColours: edit.useBrandColours,
        blocks: edit.blocks,
        html: null,
      });
      if (r.ok && r.data) setHtml(r.data.html);
    }, 400);
    return () => clearTimeout(h);
  }, [edit]);
  const open = (key: string) =>
    start(async () => {
      const r = await loadDefaultTemplateAction(key);
      if (r.ok && r.data)
        setEdit({
          eventKey: key,
          name: r.data.name,
          subject: r.data.subject,
          preheader: r.data.preheader,
          design: r.data.design,
          useBrandColours: r.data.useBrandColours,
          blocks: r.data.blocks,
          status: r.data.status === 'built_in' ? 'active' : r.data.status,
          custom: r.data.custom,
        });
    });
  const save = () =>
    edit &&
    start(async () => {
      const r = await saveDefaultTemplateAction(edit.eventKey, {
        name: edit.name,
        subject: edit.subject,
        preheader: edit.preheader,
        design: edit.design,
        useBrandColours: edit.useBrandColours,
        blocks: edit.blocks,
        html: null,
        status: edit.status,
      });
      setNote(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message });
      if (r.ok) {
        setEdit(null);
        router.refresh();
      }
    });
  const reset = (key: string) =>
    start(async () => {
      const r = await resetDefaultTemplateAction(key);
      setNote(r.ok ? { tone: 'success', text: r.message ?? 'Done.' } : { tone: 'danger', text: r.message });
      setEdit(null);
      router.refresh();
    });
  const setBlock = (i: number, patch: Record<string, unknown>) => setEdit((e) => (e ? { ...e, blocks: e.blocks.map((b, j) => (j === i ? ({ ...b, ...patch } as StudioBlock) : b)) } : e));
  return (
    <div className="space-y-4">
      <p className="text-sm text-fg-muted">The design every company starts from. A company that made its own version keeps it; the rest use the default from the next email on.</p>
      <div className="flex flex-wrap gap-1">
        {STUDIO_CATEGORIES.map((c) => (
          <Button key={c} size="sm" variant={cat === c ? 'primary' : 'ghost'} onClick={() => setCat(c)}>
            {STUDIO_CATEGORY_INFO[c].letter}. {STUDIO_CATEGORY_INFO[c].label}
          </Button>
        ))}
      </div>
      <NoteLine note={note} />
      <Card>
        <CardBody>
          <ul className="divide-y divide-border text-sm" data-testid="console-templates">
            {rows
              .filter((r) => r.category === cat)
              .map((r) => (
                <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    <span className="font-medium">{r.name}</span>
                    {r.security && (
                      <Badge tone="info" className="ml-1">
                        Security
                      </Badge>
                    )}
                    <span className="block text-xs text-fg-muted">{r.trigger}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={r.custom ? 'accent' : 'neutral'}>{r.custom ? `Changed by SAMPLEDGE (${r.status})` : 'Built-in'}</Badge>
                    <Button size="sm" variant="secondary" onClick={() => open(r.key)} data-testid="console-template-open">
                      Edit
                    </Button>
                    {r.custom && (
                      <Button size="sm" variant="ghost" onClick={() => reset(r.key)}>
                        Reset
                      </Button>
                    )}
                  </span>
                </li>
              ))}
          </ul>
        </CardBody>
      </Card>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.name ?? ''}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} loading={pending} data-testid="console-template-save">
              Save for every company
            </Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <Field label="Subject">{(p) => <Input {...p} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />}</Field>
              <Field label="Preview text">{(p) => <Input {...p} value={edit.preheader} onChange={(e) => setEdit({ ...edit, preheader: e.target.value })} />}</Field>
              <Field label="Design">
                {(p) => (
                  <Select {...p} value={edit.design} onChange={(e) => setEdit({ ...edit, design: e.target.value })}>
                    {STUDIO_DESIGN_LIST.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Status">
                {(p) => (
                  <Select {...p} value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                    <option value="active">In use</option>
                    <option value="draft">Draft (not used yet)</option>
                    <option value="inactive">Not used</option>
                  </Select>
                )}
              </Field>
              {edit.blocks.map((b, i) =>
                b.type === 'heading' || b.type === 'text' || b.type === 'callout' ? (
                  <Field key={i} label={b.type === 'heading' ? 'Heading' : b.type === 'callout' ? 'Highlight box' : 'Text'}>
                    {(p) => <Textarea {...p} rows={b.type === 'heading' ? 1 : 3} value={b.text} onChange={(e) => setBlock(i, { text: e.target.value })} />}
                  </Field>
                ) : b.type === 'button' ? (
                  <Field key={i} label="Button label">
                    {(p) => <Input {...p} value={b.label} onChange={(e) => setBlock(i, { label: e.target.value })} />}
                  </Field>
                ) : null,
              )}
              <p className="text-xs text-fg-muted">Companies rearrange blocks and add their own in their Email Studio editor.</p>
            </div>
            <iframe title="Preview" srcDoc={html} sandbox="" className="h-[40rem] w-full rounded-lg border border-border bg-white" />
          </div>
        )}
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
const STATUS_TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = { sent: 'success', failed: 'danger', bounced: 'danger', skipped: 'warning', queued: 'neutral' };

export function ReportsView({
  analytics: a,
  logs,
  query,
  companies,
  filters,
}: {
  analytics: StudioAnalyticsView;
  logs: { rows: StudioLogRow[]; total: number };
  query: string;
  companies: { id: string; name: string }[];
  filters: { tenantId: string; status: string; from: string; to: string };
}) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const apply = () => router.push(`/email-studio?tab=reports&${new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()}`);
  const tile = (label: string, value: number | string, cls = '') => (
    <Card>
      <CardBody>
        <p className="text-xs text-fg-muted">{label}</p>
        <p className={`text-2xl font-semibold ${cls}`}>{value}</p>
      </CardBody>
    </Card>
  );
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="flex flex-wrap items-end gap-2">
          {companies.length > 0 && (
            <Field label="Company">
              {(p) => (
                <Select {...p} value={f.tenantId} onChange={(e) => setF({ ...f, tenantId: e.target.value })}>
                  <option value="">All companies</option>
                  <option value="none">SampCrew’s own emails</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label="Status">
            {(p) => (
              <Select {...p} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                <option value="">Any</option>
                {['sent', 'failed', 'bounced', 'skipped', 'queued', 'opened', 'clicked'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="From">{(p) => <Input {...p} type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />}</Field>
          <Field label="To">{(p) => <Input {...p} type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />}</Field>
          <Button onClick={apply}>Apply</Button>
          <a className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm hover:bg-bg-subtle" href={`/export/email-studio/logs/export.csv?${query}`}>
            <Download className="size-4" aria-hidden /> CSV
          </a>
          <a className="inline-flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-sm hover:bg-bg-subtle" href={`/export/email-studio/logs/export.xlsx?${query}`}>
            <Download className="size-4" aria-hidden /> Excel
          </a>
        </CardBody>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tile('Total', a.totals.total)}
        {tile('Delivered', a.totals.sent, 'text-success')}
        {tile('Failed', a.totals.failed, a.totals.failed ? 'text-danger' : '')}
        {tile('Bounced', a.totals.bounced, a.totals.bounced ? 'text-danger' : '')}
        {tile('Waiting', a.totals.queued)}
        {tile('Delivery rate', `${a.totals.deliveryRate}%`)}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="By company" />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {a.byWorkspace.map((w) => (
                <li key={w.id} className="flex justify-between">
                  <span>{w.name}</span>
                  <span className="text-fg-muted">
                    {w.sent} · {w.failed} failed
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By email" />
          <CardBody>
            <ul className="space-y-1 text-sm">
              {a.byTemplate.slice(0, 10).map((t) => (
                <li key={t.eventKey} className="flex justify-between">
                  <span className="truncate">{t.name}</span>
                  <span className="text-fg-muted">
                    {t.sent} · {t.failed} failed
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Delivery log" description="Newest first, up to 100 here; export for more." />
        <CardBody className="overflow-x-auto">
          {logs.rows.length === 0 ? (
            <EmptyState icon={<Mail className="size-6" />} title="No emails in this period" />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-fg-muted">
                  <th className="py-2 pr-3">When</th>
                  <th className="pr-3">Company</th>
                  <th className="pr-3">To</th>
                  <th className="pr-3">Email</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 text-xs text-fg-muted">
                      <LocalTime value={r.at} />
                    </td>
                    <td className="pr-3">{r.company ?? 'SampCrew'}</td>
                    <td className="pr-3">{r.to}</td>
                    <td className="pr-3">
                      {r.subject}
                      <span className="block text-xs text-fg-subtle">{r.eventName ?? r.template}</span>
                      {r.error && <span className="block text-xs text-danger">{r.error}</span>}
                    </td>
                    <td>
                      <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
export function AuditView({
  data,
}: {
  data: { total: number; rows: { id: string; at: string; action: string; company: string | null; actor: string | null; resource: string | null; details: Record<string, unknown> | null }[] };
}) {
  if (!data.rows.length) return <Alert tone="info">No Email Studio changes yet.</Alert>;
  return (
    <Card>
      <CardHeader title="Email Studio changes" description={`Every change in every company and here (${data.total}).`} />
      <CardBody>
        <ul className="divide-y divide-border text-sm" data-testid="console-studio-audit">
          {data.rows.map((r) => (
            <li key={r.id} className="py-2">
              <span className="font-medium">{r.action.replace('email_studio.', '').replace(/_/g, ' ')}</span>{' '}
              <span className="text-fg-muted">
                {r.company ?? 'Console'}
                {r.actor ? ` · ${r.actor}` : ''} · <LocalTime value={r.at} />
              </span>
              {r.details && <span className="block truncate text-xs text-fg-subtle">{JSON.stringify(r.details).slice(0, 220)}</span>}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}
