'use client';
import {
  OFFER_LETTER_DERIVED,
  OFFER_LETTER_FIELDS,
  OFFER_LETTER_STATUS_LABEL,
  renderOfferLetter,
  type OfferLetterView,
  type OfferTemplateView,
} from '@crew/contracts';
import { Alert, Badge, Button, DatePicker, Field, Input, Select, Textarea } from '@crew/ui';
import { Download, FileText, Lock, RefreshCw, RotateCcw, Save, Unlock } from 'lucide-react';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { createOfferLetterAction, updateOfferLetterAction } from './actions';

type Values = Record<string, string>;

interface Props {
  templates: OfferTemplateView[];
  /** The letter to change; null starts a new one from a template. */
  letter: OfferLetterView | null;
  /** Details taken from the Add employee form: they fill a new letter, and "Fill from the form" copies them again. */
  prefill?: Values;
  hireDraftId?: string | null;
  employeeId?: string | null;
  currency: string;
  onSaved?: (letter: OfferLetterView) => void;
}

const nonEmpty = (v: Values) => Object.fromEntries(Object.entries(v).filter(([, x]) => String(x ?? '').trim() !== ''));

/**
 * Makes an offer letter from a template (3 December 2026, Kunal): the details are filled in from the Add employee form
 * and can be changed, the wording of this one letter can be changed too, and the letter is previewed as it prints. It
 * is saved as a draft, made final (locked) or reopened, and downloaded as PDF or Word.
 */
export function OfferLetterEditor(p: Props) {
  const live = p.templates.filter((t) => !t.archived);
  const [letter, setLetter] = useState<OfferLetterView | null>(p.letter);
  const [templateId, setTemplateId] = useState(p.letter?.templateId ?? live.find((t) => t.isDefault)?.id ?? live[0]?.id ?? '');
  const template = p.templates.find((t) => t.id === templateId);
  const start = (): Values => (p.letter ? { ...p.letter.values } : { signatory_name: template?.signatoryName ?? '', signatory_title: template?.signatoryTitle ?? '', ...nonEmpty(p.prefill ?? {}) });
  const [values, setValues] = useState<Values>(start);
  const [body, setBody] = useState<string>(p.letter?.body ?? template?.body ?? '');
  const [wording, setWording] = useState(false);
  const [dirty, setDirty] = useState(!p.letter);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const final = letter?.status === 'final';

  // A new letter follows the template chosen until someone changes the wording.
  useEffect(() => {
    if (letter || wording) return;
    setBody(template?.body ?? '');
    setValues((v) => ({ ...v, signatory_name: v.signatory_name || template?.signatoryName || '', signatory_title: v.signatory_title || template?.signatoryTitle || '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  const title = letter?.title ?? template?.title ?? 'Offer of Employment';
  const text = useMemo(() => renderOfferLetter(body, values, letter?.currency ?? p.currency), [body, values, letter?.currency, p.currency]);
  const set = (k: string, v: string) => { setValues((cur) => ({ ...cur, [k]: v })); setErrors((e) => ({ ...e, [`values.${k}`]: '' })); setDirty(true); setNotice(null); };
  const missing = OFFER_LETTER_FIELDS.filter((f) => f.required && !String(values[f.key] ?? '').trim());

  const fail = (r: { message: string; fieldErrors?: Record<string, string> }) => { setError(r.message); setErrors(r.fieldErrors ?? {}); };

  /** Saves what is on screen and returns the saved letter (null when the save was refused). */
  async function save(extra: Record<string, unknown> = {}, message?: string): Promise<OfferLetterView | null> {
    setError(null);
    setErrors({});
    let current = letter;
    if (!current) {
      const r = await createOfferLetterAction({ templateId, values: nonEmpty(values), hireDraftId: p.hireDraftId ?? null, employeeId: p.employeeId ?? null });
      if (!r.ok || !r.data) { if (!r.ok) fail(r); return null; }
      current = r.data;
      if (body === current.body && !Object.keys(extra).length) { setLetter(current); setDirty(false); p.onSaved?.(current); return current; }
    }
    const patch: Record<string, unknown> = { ...extra };
    if (!final || extra.status === 'draft') {
      if (!(extra.status === 'draft' && final)) patch.values = nonEmpty(values);
      if (body !== current.body) patch.body = body;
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
    if (!letter) { setBody(template?.body ?? ''); setWording(false); return; }
    const r = await updateOfferLetterAction(letter.id, { resetBody: true }, 'Wording is back to the template.');
    if (!r.ok || !r.data) { if (!r.ok) fail(r); return; }
    setLetter(r.data); setBody(r.data.body); setWording(false);
  });
  const download = (format: 'pdf' | 'docx') => run(async () => {
    const saved = letter && !dirty ? letter : await save();
    if (saved) window.location.assign(`/offer-letter-files/${saved.id}/${format}`);
  });

  const fieldError = (k: string) => errors[`values.${k}`] || errors[k] || undefined;

  return (
    // The editor also sits inside the Add employee form: Enter in one of its fields must not move the hire on or add them.
    <div className="grid gap-4" data-testid="offer-letter-editor" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}>
      <div className="flex flex-wrap items-center gap-2">
        <FileText className="size-4 text-fg-muted" aria-hidden />
        <span className="text-sm font-medium">{letter ? `${letter.code} · ${title}` : 'New offer letter'}</span>
        {letter && <Badge tone={final ? 'success' : 'neutral'}>{OFFER_LETTER_STATUS_LABEL[letter.status]}</Badge>}
        {letter?.customised && <Badge tone="info">Own wording</Badge>}
        {dirty && letter && <span className="text-xs text-fg-subtle">Unsaved changes</span>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success" data-testid="offer-letter-notice">{notice}</Alert>}
      {final && <Alert tone="info">This letter is final, so its details are locked. Reopen it as a draft to change anything.</Alert>}

      {!letter && (
        <Field label="Template" hint="Templates are kept under Offer letters, Templates." error={errors.templateId}>
          {(f) => (
            <Select {...f} name="offerTemplate" value={templateId} onChange={(e) => { setTemplateId(e.target.value); setDirty(true); }}>
              {live.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (default)' : ''}</option>)}
            </Select>
          )}
        </Field>
      )}

      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2" disabled={final || pending}>
        <legend className="mb-1 flex w-full items-center gap-2 text-[0.8125rem] font-medium">
          Details in the letter
          {p.prefill && !final && (
            <button type="button" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline" onClick={() => { setValues((v) => ({ ...v, ...nonEmpty(p.prefill ?? {}) })); setDirty(true); }}>
              <RefreshCw className="size-3" aria-hidden /> Fill from the form again
            </button>
          )}
        </legend>
        {OFFER_LETTER_FIELDS.map((f) => (
          <Field key={f.key} label={f.label} required={f.required} hint={f.hint} error={fieldError(f.key)} className={f.kind === 'multiline' ? 'sm:col-span-2' : undefined}>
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

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.8125rem] font-medium">Letter preview</span>
          <span className="text-xs text-fg-subtle">Exactly what prints; blanks (__________) are details still empty.</span>
          {!final && (
            <span className="ml-auto flex gap-2">
              {(letter?.customised || wording) && <Button type="button" size="sm" variant="ghost" onClick={resetWording} disabled={pending}><RotateCcw className="size-3.5" aria-hidden /> Template wording</Button>}
              <Button type="button" size="sm" variant="secondary" onClick={() => setWording((w) => !w)} data-testid="offer-edit-wording">{wording ? 'Show preview' : 'Edit wording'}</Button>
            </span>
          )}
        </div>
        {wording && !final ? (
          <Field label="Wording of this letter" hint={`Placeholders in {{ }} are filled in from the details: ${[...OFFER_LETTER_FIELDS.map((f) => f.key), ...OFFER_LETTER_DERIVED.map((f) => f.key)].map((k) => `{{${k}}}`).join(' ')}. The template stays as it is.`} error={errors.body}>
            {(f) => <Textarea {...f} name="offerBody" rows={16} className="font-mono text-xs" value={body} onChange={(e) => { setBody(e.target.value); setDirty(true); setNotice(null); }} />}
          </Field>
        ) : (
          <article className="max-h-[28rem] overflow-auto rounded-lg border border-border bg-surface p-5 text-sm leading-relaxed text-fg" data-testid="offer-letter-preview">
            <h4 className="mb-4 text-center font-semibold">{title}</h4>
            <div className="whitespace-pre-wrap">{text}</div>
          </article>
        )}
      </div>

      {missing.length > 0 && !final && <p className="text-xs text-fg-subtle">Still needed before it can be final: {missing.map((f) => f.label).join(', ')}.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!final && <Button type="button" variant="secondary" onClick={saveDraft} loading={pending} data-testid="offer-save-draft"><Save className="size-4" aria-hidden /> Save draft</Button>}
        {!final && <Button type="button" variant="secondary" onClick={makeFinal} disabled={pending || missing.length > 0} data-testid="offer-make-final"><Lock className="size-4" aria-hidden /> Make final</Button>}
        {final && <Button type="button" variant="secondary" onClick={reopen} loading={pending} data-testid="offer-reopen"><Unlock className="size-4" aria-hidden /> Reopen as draft</Button>}
        <span className="flex-1" />
        <Button type="button" variant="secondary" onClick={() => download('pdf')} disabled={pending || !templateId} data-testid="offer-download-pdf"><Download className="size-4" aria-hidden /> PDF</Button>
        <Button type="button" variant="secondary" onClick={() => download('docx')} disabled={pending || !templateId} data-testid="offer-download-docx"><Download className="size-4" aria-hidden /> Word</Button>
      </div>
    </div>
  );
}
