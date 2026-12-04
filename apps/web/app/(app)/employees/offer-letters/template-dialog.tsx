'use client';
import {
  detectOfferPlaceholders,
  OFFER_IMAGE_ALIGN,
  OFFER_IMAGE_ALIGN_LABEL,
  OFFER_LETTER_PLACEHOLDERS,
  OFFER_PLACEHOLDER_LABEL,
  renderOfferBlocks,
  type OfferClause,
  type OfferDetection,
  type OfferImageAlign,
  type OfferTemplateImportResult,
  type OfferTemplateView,
} from '@crew/contracts';
import { Alert, Badge, Button, Checkbox, Dialog, Field, Input, Select, Textarea } from '@crew/ui';
import { Eye, FileUp, ImageUp, Plus, Trash2, Wand2 } from 'lucide-react';
import { useMemo, useRef, useState, useTransition } from 'react';
import {
  createOfferTemplateAction,
  importOfferTemplateAction,
  removeOfferDesignAction,
  updateOfferDesignAction,
  updateOfferTemplateAction,
  uploadOfferDesignAction,
} from './actions';
import { OfferPaper, PdfFrame } from './offer-preview';

type Tab = 'wording' | 'letterhead' | 'clauses';
type Part = 'letterhead' | 'header' | 'footer';

/** Sample details for the live preview of a template. */
const SAMPLE: Record<string, string> = {
  letter_date: '2026-12-04', employee_name: 'Asha Verma', first_name: 'Asha', address: '12 MG Road, Bengaluru', designation: 'Senior Software Engineer', department: 'Engineering',
  location: 'Bengaluru office', employment_type: 'Full time', date_of_joining: '2027-01-04', probation_months: '6', reporting_manager: 'Rahul Mehta', acceptance_by: '2026-12-11',
  company_name: 'Your company', annual_ctc: '981600',
};

function DetectionReport({ linked, unlinked }: { linked: OfferDetection[]; unlinked: string[] }) {
  if (!linked.length && !unlinked.length) return <Alert tone="info">No blank spaces found. Put a detail where it goes with the buttons above, such as {'{{employee_name}}'}.</Alert>;
  return (
    <div className="grid gap-2 rounded-lg border border-border p-3 text-xs" data-testid="offer-detect-report">
      {linked.length > 0 && (
        <div>
          <p className="mb-1 font-medium text-success">{linked.length} space{linked.length === 1 ? '' : 's'} linked to the employee&apos;s details</p>
          <ul className="grid gap-0.5 sm:grid-cols-2">
            {linked.map((d, i) => <li key={i} className="truncate"><span className="text-fg-muted">{d.found}</span> → <b>{d.label}</b></li>)}
          </ul>
        </div>
      )}
      {unlinked.length > 0 && (
        <div>
          <p className="mb-1 font-medium text-warning">{unlinked.length} left as they are</p>
          <p className="text-fg-muted">No detail fits these, or the employee fills them by hand: {unlinked.slice(0, 8).join(' · ')}. To link one, put the cursor there and choose a detail above.</p>
        </div>
      )}
    </div>
  );
}

/**
 * A template, made to look exactly like the company's own letter (4 December 2026, Kunal): its wording with the
 * employee's details as placeholders (found automatically in the company's text), its letterhead (a PDF page, or header
 * and footer pictures, and a footer line), and the clauses HR can tick for each letter. "Preview PDF" shows it on the
 * letterhead, filled with sample details.
 */
export function TemplateDialog({ template, onClose, report }: { template: OfferTemplateView | null; onClose: () => void; report?: { linked: OfferDetection[]; unlinked: string[] } }) {
  const [current, setCurrent] = useState<OfferTemplateView | null>(template);
  const [tab, setTab] = useState<Tab>('wording');
  const [v, setV] = useState({
    name: template?.name ?? '', title: template?.title ?? 'Offer of Employment', body: template?.body ?? '', signatoryName: template?.signatoryName ?? '', signatoryTitle: template?.signatoryTitle ?? '',
    isDefault: template?.isDefault ?? false,
  });
  const [clauses, setClauses] = useState<OfferClause[]>(template?.clauses ?? []);
  const d0 = template?.design;
  const [design, setDesign] = useState({
    footerText: d0?.footerText ?? '', marginTopMm: d0?.marginTopMm ?? 20, marginBottomMm: d0?.marginBottomMm ?? 20, showCompanyName: d0?.showCompanyName ?? true,
    headerHeightMm: d0?.header?.heightMm ?? 20, headerAlign: (d0?.header?.align ?? 'left') as OfferImageAlign, footerHeightMm: d0?.footer?.heightMm ?? 14, footerAlign: (d0?.footer?.align ?? 'center') as OfferImageAlign,
  });
  const [detected, setDetected] = useState(report ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(report ? 'Your Word letter is now a template. Check the linked details below, then add your letterhead if it is not there yet.' : null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, run] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const set = (k: keyof typeof v, x: string | boolean) => { setV((c) => ({ ...c, [k]: x })); setErrors((e) => ({ ...e, [k]: '' })); setDirty(true); };
  const blocks = useMemo(() => renderOfferBlocks(v.body, { ...SAMPLE, signatory_name: v.signatoryName, signatory_title: v.signatoryTitle }, { clauses }), [v.body, v.signatoryName, v.signatoryTitle, clauses]);

  const save = async (extra: Record<string, unknown> = {}): Promise<OfferTemplateView | null> => {
    setError(null);
    const body: Record<string, unknown> = { ...v, signatoryName: v.signatoryName.trim() || null, signatoryTitle: v.signatoryTitle.trim() || null, clauses: clauses.filter((c) => c.title.trim() && c.body.trim()), ...extra };
    if (current?.isDefault) delete body.isDefault;
    const r = current ? await updateOfferTemplateAction(current.id, body) : await createOfferTemplateAction(body);
    if (!r.ok || !r.data) { if (!r.ok) { setError(r.message); setErrors(r.fieldErrors ?? {}); } return null; }
    setCurrent(r.data);
    setDirty(false);
    return r.data;
  };
  const submit = () => run(async () => {
    const wasNew = !current;
    const t = await save();
    if (!t) return;
    if (wasNew) { setTab('letterhead'); setNotice('Template added. Now add your letterhead, so letters look exactly like your own.'); return; }
    onClose();
  });
  const archive = () => run(async () => { if (current && (await save({ archived: !current.archived }))) onClose(); });

  const insert = (key: string) => {
    const el = bodyRef.current;
    const token = `{{${key}}}`;
    const a = el?.selectionStart ?? v.body.length;
    const b = el?.selectionEnd ?? v.body.length;
    set('body', v.body.slice(0, a) + token + v.body.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + token.length, a + token.length); });
  };
  const detect = () => {
    const r = detectOfferPlaceholders(v.body);
    setDetected({ linked: r.linked, unlinked: r.unlinked });
    if (r.body !== v.body) set('body', r.body);
  };

  const upload = (part: Part, file: File | undefined) => run(async () => {
    if (!current || !file) return;
    const form = new FormData();
    form.set('file', file);
    const r = await uploadOfferDesignAction(current.id, part, form);
    if (!r.ok || !r.data) { if (!r.ok) setError(r.message); return; }
    setCurrent(r.data);
    const d = r.data.design;
    setDesign((x) => ({ ...x, showCompanyName: d.showCompanyName, headerHeightMm: d.header?.heightMm ?? x.headerHeightMm, headerAlign: d.header?.align ?? x.headerAlign, footerHeightMm: d.footer?.heightMm ?? x.footerHeightMm, footerAlign: d.footer?.align ?? x.footerAlign }));
    setNotice(part === 'letterhead' ? 'Letterhead added: its first page prints under every page of the letter.' : `${part === 'header' ? 'Header' : 'Footer'} picture added. Check its size and place with Preview PDF.`);
  });
  const remove = (part: Part) => run(async () => {
    if (!current) return;
    const r = await removeOfferDesignAction(current.id, part);
    if (r.ok && r.data) { setCurrent(r.data); setDesign((x) => ({ ...x, showCompanyName: r.data!.design.showCompanyName })); }
  });
  const saveDesign = async () => {
    if (!current) return null;
    const body: Record<string, unknown> = { footerText: design.footerText.trim() || null, marginTopMm: design.marginTopMm, marginBottomMm: design.marginBottomMm, showCompanyName: design.showCompanyName };
    if (current.design.header) Object.assign(body, { headerHeightMm: design.headerHeightMm, headerAlign: design.headerAlign });
    if (current.design.footer) Object.assign(body, { footerHeightMm: design.footerHeightMm, footerAlign: design.footerAlign });
    const r = await updateOfferDesignAction(current.id, body);
    if (!r.ok || !r.data) { if (!r.ok) { setError(r.message); setErrors(r.fieldErrors ?? {}); } return null; }
    setCurrent(r.data);
    return r.data;
  };
  const preview = () => run(async () => {
    const t = dirty || !current ? await save() : current;
    if (!t) return;
    if (tab === 'letterhead' && !(await saveDesign())) return;
    setPdf(`/offer-letter-files/${t.id}/template?t=${Date.now()}`);
  });

  const design0 = current?.design;
  const fileRow = (part: Part, label: string, accept: string, hint: string) => {
    const has = part === 'letterhead' ? design0?.letterhead : design0?.[part];
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3" data-testid={`offer-design-${part}`}>
        <div className="min-w-0 flex-1">
          <p className="text-[0.8125rem] font-medium">{label} {has && <Badge tone="success">{has.fileName}</Badge>}</p>
          <p className="text-xs text-fg-muted">{hint}</p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-bg-subtle">
          <ImageUp className="size-3.5" aria-hidden /> {has ? 'Replace' : 'Upload'}
          <input type="file" accept={accept} className="sr-only" disabled={pending} onChange={(e) => { upload(part, e.target.files?.[0]); e.target.value = ''; }} aria-label={`Upload ${label.toLowerCase()}`} />
        </label>
        {has && <Button type="button" size="sm" variant="ghost" onClick={() => remove(part)} disabled={pending} aria-label={`Remove ${label.toLowerCase()}`}><Trash2 className="size-3.5" /></Button>}
      </div>
    );
  };
  const tabButton = (k: Tab, label: string) => (
    <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`offer-template-tab-${k}`}
      className={tab === k ? 'rounded-full border border-accent bg-accent px-3 py-1 text-xs text-accent-fg' : 'rounded-full border border-border px-3 py-1 text-xs text-fg hover:bg-bg-subtle'}>{label}</button>
  );

  return (
    <Dialog open onClose={onClose} size="xl" title={current ? `Template: ${current.name}` : 'New offer letter template'}
      description="Make it look exactly like your own letter: your wording with the employee's details in it, your letterhead, and the clauses you use."
      footer={<>
        {current && !current.isDefault && <Button type="button" variant="ghost" onClick={archive} disabled={pending}>{current.archived ? 'Bring back' : 'Archive'}</Button>}
        <Button type="button" variant="secondary" onClick={preview} disabled={pending || v.body.trim().length < 20} data-testid="offer-template-preview"><Eye className="size-4" aria-hidden /> Preview PDF</Button>
        <span className="flex-1" />
        <Button type="button" variant="secondary" onClick={onClose}>Close</Button>
        {tab === 'letterhead' && current
          ? <Button type="button" onClick={() => run(async () => { if (await saveDesign()) setNotice('Letterhead saved.'); })} loading={pending} data-testid="offer-design-save">Save letterhead</Button>
          : <Button type="button" onClick={submit} loading={pending} data-testid="offer-template-save">{current ? 'Save' : 'Add template'}</Button>}
      </>}>
      <div className="grid gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Template name" required error={errors.name}>{(f) => <Input {...f} name="templateName" value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={120} />}</Field>
          <Field label="Letter title" hint="Printed at the top, centred." error={errors.title}>{(f) => <Input {...f} name="templateTitle" value={v.title} onChange={(e) => set('title', e.target.value)} maxLength={120} />}</Field>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Template">
          {tabButton('wording', 'Wording')}
          {tabButton('letterhead', 'Letterhead')}
          {tabButton('clauses', `Clauses (${clauses.length})`)}
        </div>

        {tab === 'wording' && (
          <div className="grid gap-3 xl:grid-cols-2">
            <div className="grid content-start gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-fg-muted">Insert a detail:</span>
                {OFFER_LETTER_PLACEHOLDERS.map((k) => <button key={k} type="button" onClick={() => insert(k)} className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] hover:border-accent hover:text-accent" title={`{{${k}}}`}>{OFFER_PLACEHOLDER_LABEL[k]}</button>)}
              </div>
              <Field label="Wording" required error={errors.body} hint="Paste your letter as it is, then Find blank spaces. **bold**, # heading, [page break] on its own line.">
                {(f) => <Textarea {...f} ref={bodyRef} name="templateBody" rows={18} className="font-mono text-xs" value={v.body} onChange={(e) => set('body', e.target.value)} />}
              </Field>
              <Button type="button" size="sm" variant="secondary" className="justify-self-start" onClick={detect} data-testid="offer-detect"><Wand2 className="size-3.5" aria-hidden /> Find blank spaces and link details</Button>
              {detected && <DetectionReport linked={detected.linked} unlinked={detected.unlinked} />}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Signed by" hint="Filled into new letters; each letter can change it." error={errors.signatoryName}>{(f) => <Input {...f} name="signatoryName" value={v.signatoryName} onChange={(e) => set('signatoryName', e.target.value)} />}</Field>
                <Field label="Signatory designation" error={errors.signatoryTitle}>{(f) => <Input {...f} name="signatoryTitle" value={v.signatoryTitle} onChange={(e) => set('signatoryTitle', e.target.value)} />}</Field>
              </div>
              {!current?.isDefault && <Checkbox label="Use this template for new letters (default)" checked={v.isDefault} onChange={(e) => set('isDefault', e.target.checked)} />}
            </div>
            <div className="max-h-[40rem] overflow-auto rounded-lg bg-bg-subtle p-3">
              <p className="mb-2 text-xs text-fg-muted">Preview with sample details</p>
              <OfferPaper title={v.title} blocks={blocks} design={current?.design} company="Your company" testId="offer-template-paper" />
            </div>
          </div>
        )}

        {tab === 'letterhead' && (!current ? (
          <Alert tone="info">Add the template first (its name and wording), then upload your letterhead here.</Alert>
        ) : (
          <div className="grid gap-3">
            {fileRow('letterhead', 'Letterhead PDF', 'application/pdf,.pdf', 'Your blank letterhead as a one-page PDF (logo, address, footer, the middle empty). It prints under every page, exactly as it is.')}
            {fileRow('header', 'Header picture', 'image/png,image/jpeg', 'Or a picture for the top of every page: a logo, or a full-width banner (PNG or JPEG).')}
            {design0?.header && (
              <div className="grid grid-cols-2 gap-3 pl-3">
                <Field label="Header height (mm)">{(f) => <Input {...f} type="number" min={5} max={80} value={design.headerHeightMm} onChange={(e) => setDesign({ ...design, headerHeightMm: Number(e.target.value) })} />}</Field>
                <Field label="Header position">{(f) => <Select {...f} value={design.headerAlign} onChange={(e) => setDesign({ ...design, headerAlign: e.target.value as OfferImageAlign })}>{OFFER_IMAGE_ALIGN.map((a) => <option key={a} value={a}>{OFFER_IMAGE_ALIGN_LABEL[a]}</option>)}</Select>}</Field>
              </div>
            )}
            {fileRow('footer', 'Footer picture', 'image/png,image/jpeg', 'A picture for the foot of every page (PNG or JPEG).')}
            {design0?.footer && (
              <div className="grid grid-cols-2 gap-3 pl-3">
                <Field label="Footer height (mm)">{(f) => <Input {...f} type="number" min={4} max={60} value={design.footerHeightMm} onChange={(e) => setDesign({ ...design, footerHeightMm: Number(e.target.value) })} />}</Field>
                <Field label="Footer position">{(f) => <Select {...f} value={design.footerAlign} onChange={(e) => setDesign({ ...design, footerAlign: e.target.value as OfferImageAlign })}>{OFFER_IMAGE_ALIGN.map((a) => <option key={a} value={a}>{OFFER_IMAGE_ALIGN_LABEL[a]}</option>)}</Select>}</Field>
              </div>
            )}
            <Field label="Footer line" hint="Printed at the foot of every page: registered address, CIN, website. Leave empty when your letterhead has it." error={errors.footerText}>
              {(f) => <Textarea {...f} rows={2} maxLength={400} value={design.footerText} onChange={(e) => setDesign({ ...design, footerText: e.target.value })} data-testid="offer-footer-text" />}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Space at the top (mm)" hint="Room for your letterhead's header." error={errors.marginTopMm}>{(f) => <Input {...f} type="number" min={10} max={100} value={design.marginTopMm} onChange={(e) => setDesign({ ...design, marginTopMm: Number(e.target.value) })} />}</Field>
              <Field label="Space at the bottom (mm)" error={errors.marginBottomMm}>{(f) => <Input {...f} type="number" min={10} max={90} value={design.marginBottomMm} onChange={(e) => setDesign({ ...design, marginBottomMm: Number(e.target.value) })} />}</Field>
            </div>
            <Checkbox label="Print the company name at the top" description="Turn off when your letterhead already shows it." checked={design.showCompanyName} onChange={(e) => setDesign({ ...design, showCompanyName: e.target.checked })} />
          </div>
        ))}

        {tab === 'clauses' && (
          <div className="grid gap-2" data-testid="offer-template-clauses">
            <p className="text-xs text-fg-muted">Clauses HR can add to a letter. Ticked ones are included in new letters; each letter can tick, change or add its own. They print where the wording has {'{{clauses}}'}, otherwise before the sign-off, numbered after your last numbered heading.</p>
            {clauses.map((c, i) => (
              <div key={i} className="grid gap-2 rounded-lg border border-border p-3">
                <div className="flex items-center gap-2">
                  <input type="checkbox" aria-label={`Ticked for new letters: ${c.title || 'clause'}`} checked={c.on} onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x))); setDirty(true); }} className="size-4 accent-[var(--accent)]" />
                  <Input aria-label="Clause title" value={c.title} placeholder="Notice period" onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, title: e.target.value } : x))); setDirty(true); }} />
                  <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${c.title || 'clause'}`} onClick={() => { setClauses(clauses.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 className="size-3.5" /></Button>
                </div>
                <Textarea aria-label="Clause text" rows={2} value={c.body} onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, body: e.target.value } : x))); setDirty(true); }} />
              </div>
            ))}
            <Button type="button" size="sm" variant="secondary" className="justify-self-start" onClick={() => { setClauses([...clauses, { title: '', body: '', on: false }]); setDirty(true); }}><Plus className="size-3.5" /> Add a clause</Button>
          </div>
        )}
      </div>
      <Dialog open={pdf !== null} onClose={() => setPdf(null)} size="xl" title="Template on your letterhead" description="Filled with sample details and marked SAMPLE. Letters print the same way with the employee's details.">
        {pdf && <PdfFrame src={pdf} title="Template preview" />}
      </Dialog>
    </Dialog>
  );
}

/** Upload the company's Word letter: it becomes a template with its header, footer and blank spaces linked. */
export function ImportWordDialog({ onClose, onOpen }: { onClose: () => void; onOpen: (t: OfferTemplateView, r: OfferTemplateImportResult) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const submit = () => run(async () => {
    if (!file) { setError('Choose your offer letter (.docx)'); return; }
    const form = new FormData();
    form.set('file', file);
    if (name.trim()) form.set('name', name.trim());
    const r = await importOfferTemplateAction(form);
    if (!r.ok || !r.data) { if (!r.ok) setError(r.message); return; }
    onOpen(r.data.template, r.data);
  });
  return (
    <Dialog open onClose={onClose} size="md" title="Use my Word offer letter" description="Upload the offer letter you use today. SampCrew keeps its wording, header and footer, and finds the blank spaces for the employee's details."
      footer={<><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="button" onClick={submit} loading={pending} data-testid="offer-import-submit"><FileUp className="size-4" aria-hidden /> Make it a template</Button></>}>
      <div className="grid gap-3">
        {error && <Alert tone="danger">{error}</Alert>}
        <label className="grid cursor-pointer place-items-center gap-1 rounded-xl border-2 border-dashed border-border p-6 text-center hover:border-accent">
          <FileUp className="size-6 text-accent" aria-hidden />
          <span className="text-sm font-medium">{file ? file.name : 'Choose your offer letter (.docx)'}</span>
          <span className="text-xs text-fg-muted">Blank spaces such as Name: ______, [Designation], &lt;&lt;Joining Date&gt;&gt; or Word mail-merge fields are linked automatically.</span>
          <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} data-testid="offer-import-file" />
        </label>
        <Field label="Template name" hint="Left empty: the file name.">{(f) => <Input {...f} value={name} onChange={(e) => setName(e.target.value)} maxLength={110} />}</Field>
      </div>
    </Dialog>
  );
}
