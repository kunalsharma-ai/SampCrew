'use client';
import { OFFER_LETTER_DERIVED, OFFER_LETTER_FIELDS, OFFER_LETTER_STATUS_LABEL, offerDate, type OfferLetterView, type OfferTemplateView } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, Select, Table, TBody, TD, TH, THead, TR, Textarea } from '@crew/ui';
import { FileText, Plus, Search } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { createOfferTemplateAction, updateOfferTemplateAction } from './actions';
import { OfferLetterEditor } from './offer-letter-editor';

type Tab = 'letters' | 'templates';

export function OfferLettersView({ letters, templates, currency, tab, filters, openId }: {
  letters: OfferLetterView[]; templates: OfferTemplateView[]; currency: string; tab: Tab; filters: { q: string; status: string }; openId: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  const [open, setOpen] = useState<OfferLetterView | 'new' | null>(() => letters.find((l) => l.id === openId) ?? null);
  const [editing, setEditing] = useState<OfferTemplateView | 'new' | null>(null);
  const go = (next: Partial<{ tab: Tab; q: string; status: string }>) => {
    const p = new URLSearchParams({ tab, ...filters, ...next });
    for (const [k, v] of [...p.entries()]) if (!v || (k === 'tab' && v === 'letters')) p.delete(k);
    router.push(`/employees/offer-letters${p.size ? `?${p}` : ''}`);
  };
  const close = () => { setOpen(null); router.refresh(); };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Offer letters">
        {(['letters', 'templates'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go({ tab: t })}
            className={tab === t ? 'rounded-full border border-accent bg-accent px-3 py-1 text-xs text-accent-fg' : 'rounded-full border border-border px-3 py-1 text-xs text-fg hover:bg-bg-subtle'}>
            {t === 'letters' ? `Letters (${letters.length})` : `Templates (${templates.filter((x) => !x.archived).length})`}
          </button>
        ))}
        <span className="flex-1" />
        {tab === 'letters'
          ? <Button type="button" size="sm" onClick={() => setOpen('new')} data-testid="offer-new"><Plus className="size-4" aria-hidden /> New offer letter</Button>
          : <Button type="button" size="sm" onClick={() => setEditing('new')} data-testid="offer-template-new"><Plus className="size-4" aria-hidden /> New template</Button>}
      </div>

      {tab === 'letters' ? (
        <Card>
          <CardHeader title="Letters" description="Most recently changed first. Letters started on Add employee are linked to the employee once they are added." />
          <CardBody className="grid gap-3">
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() }); }}>
              <Input aria-label="Search by name or letter number" placeholder="Search by name or OL number" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-48 flex-1" />
              <Select aria-label="Status" value={filters.status} onChange={(e) => go({ status: e.target.value })} className="w-auto">
                <option value="">All statuses</option>
                <option value="draft">Drafts</option>
                <option value="final">Final</option>
              </Select>
              <Button type="submit" variant="secondary"><Search className="size-4" aria-hidden /> Search</Button>
            </form>
            {letters.length ? (
              <Table aria-label="Offer letters">
                <THead><TR><TH>Letter</TH><TH>Employee</TH><TH>Designation</TH><TH>Joining</TH><TH>Status</TH><TH>Changed</TH></TR></THead>
                <TBody>
                  {letters.map((l) => (
                    <TR key={l.id}>
                      <TD><button type="button" className="font-medium text-accent hover:underline" onClick={() => setOpen(l)}>{l.code}</button><div className="text-xs text-fg-subtle">{l.templateName}</div></TD>
                      <TD>{l.employee ? <Link href={`/employees/${l.employee.id}`} className="hover:underline">{l.employee.name}</Link> : (l.values.employee_name || '—')}{!l.employee && <div className="text-xs text-fg-subtle">Not added yet</div>}</TD>
                      <TD>{l.values.designation || '—'}</TD>
                      <TD>{l.values.date_of_joining ? offerDate(l.values.date_of_joining) : '—'}</TD>
                      <TD><Badge tone={l.status === 'final' ? 'success' : 'neutral'}>{OFFER_LETTER_STATUS_LABEL[l.status]}</Badge></TD>
                      <TD className="text-xs text-fg-muted">{new Date(l.updatedAt).toLocaleDateString()}{l.updatedBy ? ` · ${l.updatedBy}` : ''}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : <EmptyState icon={<FileText className="size-5" />} title="No offer letters" description="Make one on Add employee (Review step), or start one here." />}
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Templates" description="The wording each new letter starts from. Changing a template never changes letters already made." />
          <CardBody>
            <Table aria-label="Offer letter templates">
              <THead><TR><TH>Template</TH><TH>Title</TH><TH>Signed by</TH><TH>Letters</TH><TH /></TR></THead>
              <TBody>
                {templates.map((t) => (
                  <TR key={t.id}>
                    <TD><span className="font-medium">{t.name}</span> {t.isDefault && <Badge tone="info">Default</Badge>} {t.archived && <Badge>Archived</Badge>}</TD>
                    <TD>{t.title}</TD>
                    <TD>{[t.signatoryName, t.signatoryTitle].filter(Boolean).join(', ') || '—'}</TD>
                    <TD>{t.letters}</TD>
                    <TD className="text-right"><Button type="button" size="sm" variant="secondary" onClick={() => setEditing(t)}>Edit</Button></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardBody>
        </Card>
      )}

      <Dialog open={open !== null} onClose={close} size="xl" title={open === 'new' ? 'New offer letter' : open ? `Offer letter ${open.code}` : ''}
        description="Change the details, save a draft, make it final and download it as PDF or Word.">
        {open !== null && <OfferLetterEditor key={open === 'new' ? 'new' : open.id} templates={templates} letter={open === 'new' ? null : open} currency={currency} />}
      </Dialog>
      {editing !== null && <TemplateDialog template={editing === 'new' ? null : editing} onClose={() => { setEditing(null); router.refresh(); }} />}
    </div>
  );
}

function TemplateDialog({ template, onClose }: { template: OfferTemplateView | null; onClose: () => void }) {
  const standard = template ?? null;
  const [v, setV] = useState({
    name: standard?.name ?? '', title: standard?.title ?? 'Offer of Employment', body: standard?.body ?? '', signatoryName: standard?.signatoryName ?? '', signatoryTitle: standard?.signatoryTitle ?? '',
    isDefault: standard?.isDefault ?? false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const set = (k: keyof typeof v, x: string | boolean) => { setV((c) => ({ ...c, [k]: x })); setErrors((e) => ({ ...e, [k]: '' })); };
  const submit = (extra: Record<string, unknown> = {}) => run(async () => {
    const body = { ...v, signatoryName: v.signatoryName.trim() || null, signatoryTitle: v.signatoryTitle.trim() || null, ...extra };
    if (template && template.isDefault) delete (body as Record<string, unknown>).isDefault;
    const r = template ? await updateOfferTemplateAction(template.id, body) : await createOfferTemplateAction(body);
    if (!r.ok) { setError(r.message); setErrors(r.fieldErrors ?? {}); return; }
    onClose();
  });
  const placeholders = [...OFFER_LETTER_FIELDS.map((f) => f.key), ...OFFER_LETTER_DERIVED.map((f) => f.key)];
  return (
    <Dialog open onClose={onClose} size="lg" title={template ? `Edit template: ${template.name}` : 'New offer letter template'}
      description="Plain text. Put a placeholder such as {{date_of_joining}} where a detail goes; each letter fills it in."
      footer={<>
        {template && !template.isDefault && <Button type="button" variant="ghost" onClick={() => submit({ archived: !template.archived })} disabled={pending}>{template.archived ? 'Bring back' : 'Archive'}</Button>}
        <span className="flex-1" />
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" onClick={() => submit()} loading={pending} data-testid="offer-template-save">{template ? 'Save' : 'Add template'}</Button>
      </>}>
      <div className="grid gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Template name" required error={errors.name}>{(f) => <Input {...f} name="templateName" value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}</Field>
          <Field label="Letter title" error={errors.title}>{(f) => <Input {...f} name="templateTitle" value={v.title} onChange={(e) => set('title', e.target.value)} maxLength={120} />}</Field>
          <Field label="Signed by" hint="Filled into new letters; each letter can change it." error={errors.signatoryName}>{(f) => <Input {...f} name="signatoryName" value={v.signatoryName} onChange={(e) => set('signatoryName', e.target.value)} />}</Field>
          <Field label="Signatory designation" error={errors.signatoryTitle}>{(f) => <Input {...f} name="signatoryTitle" value={v.signatoryTitle} onChange={(e) => set('signatoryTitle', e.target.value)} />}</Field>
        </div>
        <Field label="Wording" required error={errors.body} hint={`Placeholders: ${placeholders.map((k) => `{{${k}}}`).join(' ')}`}>
          {(f) => <Textarea {...f} name="templateBody" rows={16} className="font-mono text-xs" value={v.body} onChange={(e) => set('body', e.target.value)} />}
        </Field>
        {!template?.isDefault && <Checkbox label="Use this template for new letters (default)" checked={v.isDefault} onChange={(e) => set('isDefault', e.target.checked)} />}
      </div>
    </Dialog>
  );
}
