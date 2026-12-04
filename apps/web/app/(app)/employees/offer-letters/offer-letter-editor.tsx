'use client';
import {
  COMPENSATION_KIND_LABEL,
  COMPENSATION_KINDS,
  OFFER_LETTER_FIELDS,
  OFFER_LETTER_STATUS_LABEL,
  OFFER_PLACEHOLDER_LABEL,
  OFFER_LETTER_PLACEHOLDERS,
  offerSalaryTable,
  renderOfferBlocks,
  type CompensationKind,
  type OfferClause,
  type OfferLetterView,
  type OfferSalaryLine,
  type OfferTemplateView,
} from '@crew/contracts';
import { Alert, Badge, Button, DatePicker, Dialog, Field, Input, Select, Textarea } from '@crew/ui';
import { Download, Eye, FileText, Lock, Plus, RefreshCw, RotateCcw, Save, Send, Trash2, Unlock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { createOfferLetterAction, updateOfferLetterAction } from './actions';
import { OfferPaper, PdfFrame } from './offer-preview';
import { SendOfferDialog } from './send-offer-dialog';

type Values = Record<string, string>;

interface Props {
  templates: OfferTemplateView[];
  /** The letter to change; null starts a new one from a template. */
  letter: OfferLetterView | null;
  /** Details taken from the Add employee form: they fill a new letter, and "Fill from the form" copies them again. */
  prefill?: Values;
  /** The salary breakdown typed on Add employee's Compensation step. */
  prefillSalary?: OfferSalaryLine[];
  hireDraftId?: string | null;
  employeeId?: string | null;
  currency: string;
  onSaved?: (letter: OfferLetterView) => void;
  /** Inside Add employee the letter goes with the welcome email of the hire, so the editor has no Send button. */
  hideSend?: boolean;
}

const nonEmpty = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => String(x ?? '').trim() !== ''));
type Section = 'details' | 'salary' | 'clauses' | 'wording';

/**
 * Makes an offer letter from a template (3 December 2026, Kunal; 4 December: salary breakdown, clauses, the PDF on the
 * company letterhead and sending it). The details are filled in from the Add employee form and can be changed, the
 * salary breakdown comes from the Compensation step, clauses are ticked or added for this letter, the wording of this
 * one letter can be changed too, and the letter is previewed as it prints, then as the real PDF.
 */
export function OfferLetterEditor(p: Props) {
  const live = p.templates.filter((t) => !t.archived);
  const [letter, setLetter] = useState<OfferLetterView | null>(p.letter);
  const [templateId, setTemplateId] = useState(p.letter?.templateId ?? live.find((t) => t.isDefault)?.id ?? live[0]?.id ?? '');
  const template = p.templates.find((t) => t.id === templateId);
  const start = (): Values => (p.letter ? { ...p.letter.values } : { signatory_name: template?.signatoryName ?? '', signatory_title: template?.signatoryTitle ?? '', ...nonEmpty(p.prefill ?? {}) });
  const [values, setValues] = useState<Values>(start);
  const [salary, setSalary] = useState<OfferSalaryLine[]>(p.letter?.salary ?? p.prefillSalary ?? []);
  const [clauses, setClauses] = useState<OfferClause[]>(p.letter?.clauses ?? (template?.clauses ?? []).map((c) => ({ ...c })));
  const [body, setBody] = useState<string>(p.letter?.body ?? template?.body ?? '');
  const [section, setSection] = useState<Section>('details');
  const [ownWording, setOwnWording] = useState(false);
  const [dirty, setDirty] = useState(!p.letter);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pending, run] = useTransition();
  const wordingRef = useRef<HTMLTextAreaElement | null>(null);
  const final = letter?.status === 'final';
  const currency = letter?.currency ?? p.currency;

  // A new letter follows the template chosen until someone changes the wording.
  useEffect(() => {
    if (letter || ownWording) return;
    setBody(template?.body ?? '');
    setClauses((template?.clauses ?? []).map((c) => ({ ...c })));
    setValues((v) => ({ ...v, signatory_name: v.signatory_name || template?.signatoryName || '', signatory_title: v.signatory_title || template?.signatoryTitle || '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  const title = letter?.title ?? template?.title ?? 'Offer of Employment';
  const blocks = useMemo(() => renderOfferBlocks(body, values, { salary, clauses, currency }), [body, values, salary, clauses, currency]);
  const table = useMemo(() => offerSalaryTable(salary, currency), [salary, currency]);
  const changed = () => { setDirty(true); setNotice(null); };
  const set = (k: string, v: string) => { setValues((cur) => ({ ...cur, [k]: v })); setErrors((e) => ({ ...e, [`values.${k}`]: '' })); changed(); };
  const missing = OFFER_LETTER_FIELDS.filter((f) => f.required && !String(values[f.key] ?? '').trim() && !(f.key === 'annual_ctc' && table));

  const fail = (r: { message: string; fieldErrors?: Record<string, string> }) => { setError(r.message); setErrors(r.fieldErrors ?? {}); };
  const cleanSalary = () => salary.filter((l) => l.label.trim() && l.monthly.trim());

  /** Saves what is on screen and returns the saved letter (null when the save was refused). */
  async function save(extra: Record<string, unknown> = {}, message?: string): Promise<OfferLetterView | null> {
    setError(null);
    setErrors({});
    let current = letter;
    if (!current) {
      const r = await createOfferLetterAction({ templateId, values: nonEmpty(values), salary: cleanSalary(), clauses, hireDraftId: p.hireDraftId ?? null, employeeId: p.employeeId ?? null });
      if (!r.ok || !r.data) { if (!r.ok) fail(r); return null; }
      current = r.data;
      if (body === current.body && !Object.keys(extra).length) { setLetter(current); setDirty(false); p.onSaved?.(current); return current; }
    }
    const patch: Record<string, unknown> = { ...extra };
    const reopening = extra.status === 'draft' && current.status === 'final';
    if (current.status !== 'final' || extra.status === 'draft') {
      if (!reopening) { patch.values = nonEmpty(values); patch.salary = cleanSalary(); patch.clauses = clauses; }
      if (body !== current.body && !reopening) patch.body = body;
    }
    const r = await updateOfferLetterAction(current.id, patch, message);
    if (!r.ok || !r.data) { if (!r.ok) fail(r); setLetter(current); return null; }
    setLetter(r.data);
    setBody(r.data.body);
    setDirty(false);
    p.onSaved?.(r.data);
    return r.data;
  }

  const saveDraft = () => run(async () => { if (await save()) setNotice('Saved as a draft. You can come back to it from Offer letters.'); });
  const makeFinal = () => run(async () => { if (await save({ status: 'final' }, 'Offer letter is final.')) setNotice('The letter is final and locked. Reopen it to change anything.'); });
  const reopen = () => run(async () => { if (await save({ status: 'draft' }, 'Reopened as a draft.')) setNotice('Reopened as a draft.'); });
  const resetWording = () => run(async () => {
    if (!letter) { setBody(template?.body ?? ''); setOwnWording(false); return; }
    const r = await updateOfferLetterAction(letter.id, { resetBody: true }, 'Wording is back to the template.');
    if (!r.ok || !r.data) { if (!r.ok) fail(r); return; }
    setLetter(r.data); setBody(r.data.body); setOwnWording(false);
  });
  const saved = async () => (letter && !dirty ? letter : await save());
  const download = (format: 'pdf' | 'docx') => run(async () => { const l = await saved(); if (l) window.location.assign(`/offer-letter-files/${l.id}/${format}`); });
  const previewPdf = () => run(async () => { const l = await saved(); if (l) setPdf(`/offer-letter-files/${l.id}/pdf?inline=1&t=${Date.now()}`); });
  const openSend = () => run(async () => { const l = await saved(); if (l) setSending(true); });

  const insert = (key: string) => {
    const el = wordingRef.current;
    const token = `{{${key}}}`;
    if (!el) { setBody((b) => `${b}${token}`); changed(); return; }
    const a = el.selectionStart ?? body.length;
    const b = el.selectionEnd ?? body.length;
    setBody(body.slice(0, a) + token + body.slice(b));
    setOwnWording(true);
    changed();
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + token.length, a + token.length); });
  };

  const fieldError = (k: string) => errors[`values.${k}`] || errors[k] || undefined;
  const tab = (k: Section, label: string, count?: number) => (
    <button key={k} type="button" role="tab" aria-selected={section === k} onClick={() => setSection(k)} data-testid={`offer-tab-${k}`}
      className={section === k ? 'rounded-full border border-accent bg-accent px-3 py-1 text-xs text-accent-fg' : 'rounded-full border border-border px-3 py-1 text-xs text-fg hover:bg-bg-subtle'}>
      {label}{count ? ` (${count})` : ''}
    </button>
  );

  return (
    // The editor also sits inside the Add employee form: Enter in one of its fields must not move the hire on or add them.
    <div className="grid gap-4" data-testid="offer-letter-editor" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}>
      <div className="flex flex-wrap items-center gap-2">
        <FileText className="size-4 text-fg-muted" aria-hidden />
        <span className="text-sm font-medium">{letter ? `${letter.code} · ${title}` : 'New offer letter'}</span>
        {letter && <Badge tone={final ? 'success' : 'neutral'}>{OFFER_LETTER_STATUS_LABEL[letter.status]}</Badge>}
        {letter?.customised && <Badge tone="info">Own wording</Badge>}
        {letter?.sends[0] && <Badge tone={letter.sends[0].status === 'failed' ? 'danger' : 'success'}>Sent {new Date(letter.sends[0].at).toLocaleDateString()}</Badge>}
        {dirty && letter && <span className="text-xs text-fg-subtle">Unsaved changes</span>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" data-testid="offer-letter-notice">{notice}</Alert>}
      {final && <Alert tone="info">This letter is final, so its details are locked. Reopen it as a draft to change anything.</Alert>}

      {!letter && (
        <Field label="Template" hint="Templates, with your letterhead, are kept under Offer letters, Templates." error={errors.templateId}>
          {(f) => (
            <Select {...f} name="offerTemplate" value={templateId} onChange={(e) => { setTemplateId(e.target.value); changed(); }}>
              {live.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (default)' : ''}</option>)}
            </Select>
          )}
        </Field>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid content-start gap-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Offer letter">
            {tab('details', 'Details')}
            {tab('salary', 'Salary breakdown', cleanSalary().length)}
            {tab('clauses', 'Clauses', clauses.filter((c) => c.on).length)}
            {tab('wording', 'Wording')}
          </div>

          {section === 'details' && (
            <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2" disabled={final || pending}>
              <legend className="mb-1 flex w-full items-center gap-2 text-[0.8125rem] font-medium">
                Details in the letter
                {p.prefill && !final && (
                  <button type="button" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline" onClick={() => { setValues((v) => ({ ...v, ...nonEmpty(p.prefill ?? {}) })); if (p.prefillSalary?.length) setSalary(p.prefillSalary); changed(); }}>
                    <RefreshCw className="size-3" aria-hidden /> Fill from the form again
                  </button>
                )}
              </legend>
              {OFFER_LETTER_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} required={f.required && !(f.key === 'annual_ctc' && table)} hint={f.key === 'annual_ctc' && table ? `Left empty: ${table.ctc.annual} from the salary breakdown` : f.hint} error={fieldError(f.key)} className={f.kind === 'multiline' ? 'sm:col-span-2' : undefined}>
                  {(fp) => f.kind === 'date' ? (
                    <DatePicker {...fp} name={`offer_${f.key}`} value={values[f.key] ?? ''} onChange={(x) => set(f.key, x)} calendarLabel={`Choose ${f.label.toLowerCase()}`} disabled={final} />
                  ) : f.kind === 'multiline' ? (
                    <Textarea {...fp} name={`offer_${f.key}`} rows={2} value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                  ) : (
                    <Input {...fp} name={`offer_${f.key}`} inputMode={f.kind === 'money' || f.kind === 'number' ? 'decimal' : undefined} value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                  )}
                </Field>
              ))}
            </fieldset>
          )}

          {section === 'salary' && (
            <fieldset className="grid gap-2" disabled={final || pending} data-testid="offer-salary">
              <legend className="mb-1 text-[0.8125rem] font-medium">Salary breakdown (a month)</legend>
              <p className="text-xs text-fg-muted">Printed as a table where the wording has {'{{salary_table}}'} (the standard letter: Annexure A), with yearly amounts, gross, CTC and take-home worked out. {p.prefillSalary?.length ? 'Filled from the Compensation step.' : ''}</p>
              {salary.map((l, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] items-center gap-2">
                  <Input aria-label="Component" placeholder="Basic" value={l.label} onChange={(e) => { setSalary(salary.map((x, j) => (j === i ? { ...x, label: e.target.value } : x))); changed(); }} />
                  <Select aria-label="Counts as" value={l.kind} onChange={(e) => { setSalary(salary.map((x, j) => (j === i ? { ...x, kind: e.target.value as CompensationKind } : x))); changed(); }}>
                    {COMPENSATION_KINDS.map((k) => <option key={k} value={k}>{COMPENSATION_KIND_LABEL[k]}</option>)}
                  </Select>
                  <Input aria-label="Monthly amount" inputMode="decimal" placeholder="25000" value={l.monthly} onChange={(e) => { setSalary(salary.map((x, j) => (j === i ? { ...x, monthly: e.target.value } : x))); changed(); }} />
                  <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${l.label || 'line'}`} onClick={() => { setSalary(salary.filter((_, j) => j !== i)); changed(); }}><Trash2 className="size-3.5" /></Button>
                </div>
              ))}
              {errors.salary && <p className="text-xs text-danger">{errors.salary}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => { setSalary([...salary, { label: '', kind: 'earning', monthly: '' }]); changed(); }} data-testid="offer-salary-add"><Plus className="size-3.5" /> Add a line</Button>
                {table && <span className="text-xs text-fg-muted">CTC {table.ctc.annual} a year · gross {table.sections.find((s) => s.kind === 'earning')?.total?.monthly ?? '—'} a month</span>}
              </div>
            </fieldset>
          )}

          {section === 'clauses' && (
            <fieldset className="grid gap-2" disabled={final || pending} data-testid="offer-clauses">
              <legend className="mb-1 text-[0.8125rem] font-medium">Clauses in this letter</legend>
              <p className="text-xs text-fg-muted">Ticked clauses print where the wording has {'{{clauses}}'}, otherwise just before the sign-off. Changing them here changes this letter only.</p>
              {clauses.map((c, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-border p-3">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" aria-label={`Include ${c.title || 'clause'}`} checked={c.on} onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x))); changed(); }} className="size-4 accent-[var(--accent)]" />
                    <Input aria-label="Clause title" value={c.title} placeholder="Notice period" onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, title: e.target.value } : x))); changed(); }} />
                    <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${c.title || 'clause'}`} onClick={() => { setClauses(clauses.filter((_, j) => j !== i)); changed(); }}><Trash2 className="size-3.5" /></Button>
                  </div>
                  <Textarea aria-label="Clause text" rows={2} value={c.body} onChange={(e) => { setClauses(clauses.map((x, j) => (j === i ? { ...x, body: e.target.value } : x))); changed(); }} />
                </div>
              ))}
              <Button type="button" size="sm" variant="secondary" className="justify-self-start" onClick={() => { setClauses([...clauses, { title: '', body: '', on: true }]); changed(); }} data-testid="offer-clause-add"><Plus className="size-3.5" /> Add a clause</Button>
            </fieldset>
          )}

          {section === 'wording' && (
            <div className="grid gap-2">
              {final ? <p className="text-xs text-fg-muted">Reopen the letter as a draft to change its wording.</p> : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-fg-muted">Insert a detail:</span>
                    {OFFER_LETTER_PLACEHOLDERS.map((k) => <button key={k} type="button" onClick={() => insert(k)} className="rounded-full border border-border px-2 py-0.5 text-[0.6875rem] hover:border-accent hover:text-accent" title={`{{${k}}}`}>{OFFER_PLACEHOLDER_LABEL[k]}</button>)}
                  </div>
                  <Field label="Wording of this letter" hint="**bold**, # heading, [page break] on its own line. Changing it here changes this letter only; the template stays as it is." error={errors.body}>
                    {(f) => <Textarea {...f} ref={wordingRef} name="offerBody" rows={18} className="font-mono text-xs" value={body} onChange={(e) => { setBody(e.target.value); setOwnWording(true); changed(); }} />}
                  </Field>
                  {(letter?.customised || ownWording) && <Button type="button" size="sm" variant="ghost" className="justify-self-start" onClick={resetWording} disabled={pending}><RotateCcw className="size-3.5" aria-hidden /> Back to the template wording</Button>}
                </>
              )}
            </div>
          )}
        </div>

        <div className="grid content-start gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[0.8125rem] font-medium">Preview</span>
            <span className="text-xs text-fg-subtle">Updates as you type; blanks (__________) are details still empty.</span>
            <Button type="button" size="sm" variant="secondary" className="ml-auto" onClick={previewPdf} disabled={pending || !templateId} data-testid="offer-preview-pdf"><Eye className="size-3.5" aria-hidden /> Preview PDF</Button>
          </div>
          <div className="max-h-[36rem] overflow-auto rounded-lg bg-bg-subtle p-3">
            <OfferPaper title={title} blocks={blocks} design={template?.design} company={values.company_name} />
          </div>
        </div>
      </div>

      {missing.length > 0 && !final && <p className="text-xs text-fg-subtle">Still needed before it can be final or sent: {missing.map((f) => f.label).join(', ')}.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!final && <Button type="button" variant="secondary" onClick={saveDraft} loading={pending} data-testid="offer-save-draft"><Save className="size-4" aria-hidden /> Save draft</Button>}
        {!final && <Button type="button" variant="secondary" onClick={makeFinal} disabled={pending || missing.length > 0} data-testid="offer-make-final"><Lock className="size-4" aria-hidden /> Make final</Button>}
        {final && <Button type="button" variant="secondary" onClick={reopen} loading={pending} data-testid="offer-reopen"><Unlock className="size-4" aria-hidden /> Reopen as draft</Button>}
        <span className="flex-1" />
        <Button type="button" variant="secondary" onClick={() => download('pdf')} disabled={pending || !templateId} data-testid="offer-download-pdf"><Download className="size-4" aria-hidden /> PDF</Button>
        <Button type="button" variant="secondary" onClick={() => download('docx')} disabled={pending || !templateId} data-testid="offer-download-docx"><Download className="size-4" aria-hidden /> Word</Button>
        {!p.hideSend && (letter?.employee || p.employeeId) && (
          <Button type="button" onClick={openSend} disabled={pending || missing.length > 0} data-testid="offer-send"><Send className="size-4" aria-hidden /> Send to employee</Button>
        )}
      </div>
      {!p.hideSend && letter && !letter.employee && !p.employeeId && <p className="text-xs text-fg-subtle">To email this letter, finish adding the employee: it is linked to them when the hire completes.</p>}

      <Dialog open={pdf !== null} onClose={() => setPdf(null)} size="xl" title={`${letter?.code ?? ''} as it prints`} description={final ? 'The letter exactly as the employee receives it.' : 'A draft is marked DRAFT; the letter sent to the employee is not.'}>
        {pdf && <PdfFrame src={pdf} title="Offer letter PDF" />}
      </Dialog>
      {sending && letter && <SendOfferDialog letter={letter} onClose={() => setSending(false)} onSent={(l) => { setLetter(l); setSending(false); setNotice(`Sent to ${l.sends[0]?.to.join(' and ') ?? 'the employee'} with the offer letter attached.`); p.onSaved?.(l); }} />}
    </div>
  );
}
