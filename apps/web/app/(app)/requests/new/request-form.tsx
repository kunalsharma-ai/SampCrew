'use client';
import { REQUEST_CORRECTIONS, REQUEST_CORRECTION_LABELS, REQUEST_FORM_OF, REQUEST_FORM_PROFILES, REQUEST_KIND_DEFS, REQUEST_WORKFLOW_LABELS, requestDays, requestFormKey, requestWhen, type RequestCategory, type RequestCorrection } from '@crew/contracts';
import { Alert, Button, DatePicker, Field, FormFieldRules, Input, Select, Textarea, cn } from '@crew/ui';
import { Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { extrasBody, FormExtraInputs } from '@/components/form-extras';
import { useFormRules } from '@/lib/form-rules';
import { createRequestAction } from '../actions';
import { KindTile } from '../kind-visual';
import { Attachments, PeoplePicker, PickedSummary, RequesterCard, Step, pickedBody, type Picked } from '../people-picker';
import type { RequestOptions, UploadedDoc } from '../types';

/** The people the form starts with: the primary approver (reporting manager) and HR as an additional approver. */
export function initialPicked(o: RequestOptions): Picked {
  const all = [...o.suggested, ...(o.reportingManager ? [o.reportingManager] : []), ...(o.hrManager ? [o.hrManager] : [])];
  const find = (id: string | null) => (id ? all.find((p) => p.membershipId === id) ?? null : null);
  return { primary: find(o.defaults.primaryApproverId), additional: o.defaults.additionalApproverIds.map(find).filter((p): p is NonNullable<typeof p> => Boolean(p)), cc: [] };
}

/**
 * The Create Request form: the requester's details (filled in), the request type, dates and times, reason and
 * documents, then the primary approver, additional approvers and CC participants. The card on the side shows the
 * request as approvers will see it.
 */
export function RequestForm({ options, categories, initial, today, fromCard = false }: { options: RequestOptions; categories: RequestCategory[]; initial: string; today: string; fromCard?: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState(initial);
  // Opened from a Request Center card: only that type's form, with a way to change it.
  const [showTypes, setShowTypes] = useState(!fromCard);
  const cat = categories.find((c) => c.key === key) ?? categories[0]!;
  const def = REQUEST_KIND_DEFS[cat.kind];
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [withTimes, setWithTimes] = useState(false);
  const initialKind = categories.find((c) => c.key === initial)?.kind;
  const [startTime, setStartTime] = useState(initialKind === 'late_coming' ? '11:00' : initialKind === 'early_leave' ? '16:00' : '09:30');
  const [endTime, setEndTime] = useState('18:30');
  const [workedOn, setWorkedOn] = useState('');
  const [reason, setReason] = useState('');
  // The type's own fields (30 November 2026): work location, correction, extra hours worked, remarks.
  const [workLocation, setWorkLocation] = useState('');
  const [correction, setCorrection] = useState<RequestCorrection | ''>('');
  const [extraHours, setExtraHours] = useState('');
  const [remarks, setRemarks] = useState('');
  const [docs, setDocs] = useState<UploadedDoc[]>([]);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Picked>(() => initialPicked(options));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const choose = (c: RequestCategory) => {
    setKey(c.key);
    const d = REQUEST_KIND_DEFS[c.kind];
    if (c.kind === 'late_coming') setStartTime('11:00');
    else if (c.kind === 'early_leave') setStartTime('16:00');
    else if (c.kind === 'attendance_regularization') { setStartTime('09:30'); setEndTime('18:30'); }
    if (d.timing !== 'days') setEndDate(startDate);
  };
  const single = def.timing !== 'days';
  const times = single || withTimes;
  const hasEnd = def.timing === 'day_time_range' || (def.timing === 'days' && withTimes);
  const end = single ? startDate : endDate || startDate;
  const when = useMemo(() => (startDate ? requestWhen({ kind: cat.kind, startDate, endDate: end, startTime: times ? startTime : null, endTime: times && hasEnd ? endTime : null }) : ''), [cat.kind, startDate, end, times, startTime, endTime, hasEnd]);
  const needsTitle = cat.kind === 'other' && !cat.custom;
  const profile = REQUEST_FORM_PROFILES[requestFormKey(cat.kind)];
  const wants = (k: string) => profile.fields.find((f) => f.key === k);
  // The form as set up in Form management (1 December 2026): names, required, hidden, deleted, order, "i" text, added fields.
  const form = useFormRules(REQUEST_FORM_OF[requestFormKey(cat.kind)]);
  const need = (k: string, builtIn: boolean) => (form.managed?.[k] ? form.managed[k]!.visible && form.managed[k]!.required : builtIn);
  const detailsOk = (!wants('workLocation') || !need('workLocation', !!wants('workLocation')?.required) || workLocation.trim().length >= 2)
    && (!wants('correction')?.required || correction) && (!wants('extraHours')?.required || Number(extraHours) > 0)
    && (!wants('remarks') || !need('remarks', false) || remarks.trim().length > 0)
    && form.extras.every((x) => !x.required || (extra[x.key] ?? '').trim());
  const reasonOk = reason.trim() ? reason.trim().length >= 5 : !need('reason', true);

  const submit = () => start(async () => {
    setError(null);
    setFieldErrors({});
    const body: Record<string, unknown> = {
      kind: cat.kind, ...(cat.custom ? { categoryKey: cat.key } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}), startDate, endDate: end, ...pickedBody(picked), attachmentIds: docs.map((d) => d.id),
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(times ? { startTime } : {}),
      ...(times && hasEnd ? { endTime } : {}),
      ...(cat.kind === 'comp_off' && workedOn ? { workedOn } : {}),
      details: {
        ...(wants('workLocation') && workLocation.trim() ? { workLocation: workLocation.trim() } : {}),
        ...(wants('correction') && correction ? { correction } : {}),
        ...(wants('extraHours') && extraHours ? { extraHours: Number(extraHours) } : {}),
        ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
      },
      typedForm: true,
      ...(form.extras.length ? { formExtras: extrasBody(extra) } : {}),
    };
    const r = await createRequestAction(body);
    if (!r.ok) { setError(r.message); setFieldErrors(r.fieldErrors ?? {}); return; }
    router.push(`/requests/${r.data!.id}?sent=1`);
  });

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid min-w-0 content-start gap-5">
        <Step n={1} title="Your details" hint="Filled in from your employee record.">
          <RequesterCard me={options.me} manager={options.reportingManager} hr={options.hrManager} />
        </Step>

        <Step n={2} title="Request type" hint="Choose what you are asking for.">
          {!showTypes && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/30 bg-accent-subtle/60 p-3" data-testid="chosen-type">
              <KindTile kind={cat.kind} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.875rem] font-semibold text-fg">{cat.label}</span>
                <span className="block text-xs text-fg-muted">{cat.description}</span>
              </span>
              <button type="button" onClick={() => setShowTypes(true)} className="text-xs font-medium text-accent hover:underline" data-testid="change-type">Change type</button>
            </div>
          )}
          {showTypes && <div role="radiogroup" aria-label="Request type" className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {categories.map((c) => (
              <button key={c.key} type="button" role="radio" aria-checked={key === c.key} onClick={() => choose(c)} data-testid={`pick-${c.key}`}
                className={cn('flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition-colors', key === c.key ? 'border-accent bg-accent-subtle ring-1 ring-accent/30' : 'border-border hover:border-border-strong hover:bg-bg-subtle')}>
                <KindTile kind={c.kind} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-[0.8125rem] font-semibold text-fg">{c.label}</span>
                  <span className="block truncate text-[0.6875rem] text-fg-muted">{c.description}</span>
                </span>
              </button>
            ))}
          </div>}
          {needsTitle && (
            <Field label="Title" required className="mt-4" error={fieldErrors.title} help={false}>
              {(a) => <Input {...a} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="For example: Access to the client's office" />}
            </Field>
          )}
        </Step>

        <Step n={3} title={profile.title} hint={profile.intro}>
          <FormFieldRules rules={form.managed}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={single ? 'Date' : 'Start date'} hint={profile.dateLabels.start} required error={fieldErrors.startDate} help={false}>
              {(a) => <DatePicker {...a} value={startDate} onChange={(v) => { setStartDate(v); if (!endDate || endDate < v) setEndDate(v); }} max={cat.kind === 'attendance_regularization' ? today : undefined} calendarLabel="Choose the start date" />}
            </Field>
            {!single && (
              <Field label="End date" required error={fieldErrors.endDate} hint={startDate && end ? `${profile.dateLabels.end ?? 'Until'}: ${requestDays(startDate, end)} day${requestDays(startDate, end) === 1 ? '' : 's'}` : profile.dateLabels.end} help={false}>
                {(a) => <DatePicker {...a} value={endDate} onChange={setEndDate} min={startDate || undefined} calendarLabel="Choose the end date" />}
              </Field>
            )}
            {times && (
              <Field label={def.timeLabels?.start ?? 'Start time'} required={single} error={fieldErrors.startTime} help={false}>
                {(a) => <Input {...a} type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />}
              </Field>
            )}
            {times && hasEnd && (
              <Field label={def.timeLabels?.end ?? 'End time'} required error={fieldErrors.endTime} help={false}>
                {(a) => <Input {...a} type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />}
              </Field>
            )}
            {cat.kind === 'comp_off' && (
              <Field label="Weekly off or holiday you worked on" hint="The date on which the extra work was performed" required error={fieldErrors.workedOn} help={false}>
                {(a) => <DatePicker {...a} value={workedOn} onChange={setWorkedOn} max={startDate || undefined} calendarLabel="Choose the day you worked" />}
              </Field>
            )}
          </div>
          {def.timing === 'days' && (
            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-[0.8125rem] text-fg">
              <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={withTimes} onChange={(e) => setWithTimes(e.target.checked)} /> Add start and end times
            </label>
          )}
          {(wants('workLocation') || wants('correction') || wants('extraHours')) && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2" data-testid="type-fields">
              {wants('workLocation') && (
                <Field fieldKey="workLocation" label={wants('workLocation')!.label} required={wants('workLocation')!.required} error={fieldErrors['details.workLocation']} help={false} className="sm:col-span-2">
                  {(a) => <Input value={workLocation} onChange={(e) => setWorkLocation(e.target.value)} maxLength={160} placeholder={wants('workLocation')!.placeholder} data-testid="work-location" {...a} />}
                </Field>
              )}
              {wants('correction') && (
                <Field fieldKey="correction" label="Requested correction" required error={fieldErrors['details.correction']} help={false} className="sm:col-span-2">
                  {(a) => (
                    <Select {...a} value={correction} onChange={(e) => setCorrection(e.target.value as RequestCorrection)} data-testid="correction">
                      <option value="">Choose what needs correcting</option>
                      {REQUEST_CORRECTIONS.map((c) => <option key={c} value={c}>{REQUEST_CORRECTION_LABELS[c]}</option>)}
                    </Select>
                  )}
                </Field>
              )}
              {wants('extraHours') && (
                <Field fieldKey="extraHours" label="Extra working hours" required error={fieldErrors['details.extraHours']} hint="Hours worked on the weekly off or holiday" help={false}>
                  {(a) => <Input {...a} type="number" min={0.5} max={24} step={0.5} value={extraHours} onChange={(e) => setExtraHours(e.target.value)} placeholder="8" data-testid="extra-hours" />}
                </Field>
              )}
            </div>
          )}
          <Field fieldKey="reason" label={cat.kind === 'wfh' ? 'Reason for WFH' : 'Reason'} required className="mt-4" error={fieldErrors.reason} help={false}>
            {(a) => <Textarea rows={4} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={def.placeholder} data-testid="reason" {...a} />}
          </Field>
          {wants('remarks') && (
            <Field fieldKey="remarks" label={wants('remarks')!.label} className="mt-4" error={fieldErrors['details.remarks']} help={false}>
              {(a) => <Textarea rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={wants('remarks')!.placeholder} data-testid="remarks" {...a} />}
            </Field>
          )}
          <FormExtraInputs extras={form.extras} level={form.view?.viewerLevel} values={extra} onChange={setExtra} errors={fieldErrors} className="mt-4 grid gap-4 sm:grid-cols-2" />
          </FormFieldRules>
          <div className="mt-4"><Attachments value={docs} onChange={setDocs} mode={cat.attachments} /></div>
        </Step>

        <Step n={4} title="Approvers and CC" hint={`Choose the primary approver, any additional approvers, and people to keep informed (CC). ${REQUEST_WORKFLOW_LABELS[cat.workflow]}.`}>
          <PeoplePicker suggested={options.suggested} value={picked} onChange={setPicked} error={fieldErrors.primaryApproverId ?? fieldErrors.additionalApproverIds ?? fieldErrors.ccIds} />
        </Step>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start" aria-label="Your request">
        <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-pop">
          <div className="relative p-4" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${cat.color} 16%, transparent), transparent 70%)` }}>
            <div className="flex items-center gap-3">
              <KindTile kind={cat.kind} size="lg" />
              <div className="min-w-0">
                <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle" data-testid="form-title">{profile.title}</div>
                <div className="truncate text-base font-semibold text-fg">{needsTitle && title.trim() ? title : cat.label}</div>
              </div>
            </div>
          </div>
          <dl className="grid gap-3 p-4 text-[0.8125rem]">
            <div><dt className="text-xs text-fg-subtle">When</dt><dd className="font-medium text-fg" data-testid="request-when">{when || 'Choose the date'}</dd></div>
            {cat.kind === 'wfh' && workLocation.trim() && <div><dt className="text-xs text-fg-subtle">{form.label('workLocation', 'Work location')}</dt><dd className="break-words font-medium text-fg">{workLocation}</dd></div>}
            {cat.kind === 'comp_off' && extraHours && <div><dt className="text-xs text-fg-subtle">Extra hours worked</dt><dd className="font-medium text-fg">{extraHours} h</dd></div>}
            {correction && <div><dt className="text-xs text-fg-subtle">Correction</dt><dd className="font-medium text-fg">{REQUEST_CORRECTION_LABELS[correction]}</dd></div>}
            {form.show('reason') && <div><dt className="text-xs text-fg-subtle">{form.label('reason', 'Reason')}</dt><dd className="line-clamp-3 break-words text-fg">{reason || <span className="text-fg-subtle">Not written yet</span>}</dd></div>}
            <div><dt className="text-xs text-fg-subtle">How it is approved</dt><dd className="text-fg">{REQUEST_WORKFLOW_LABELS[cat.workflow]}</dd></div>
            <div><dt className="mb-1.5 text-xs text-fg-subtle">Goes to</dt><dd><PickedSummary value={picked} onChange={setPicked} /></dd></div>
          </dl>
          <div className="grid gap-2 border-t border-border p-4">
            {error && <Alert tone="danger">{error}</Alert>}
            <Button size="lg" onClick={submit} loading={pending} disabled={!picked.primary || !reasonOk || !startDate || !detailsOk || (cat.attachments === 'required' && !docs.length)} data-testid="send-request"><Send className="size-4" /> Submit request</Button>
            <p className="text-center text-[0.6875rem] text-fg-subtle">Each request gets its own Request ID. You are told as it is decided.</p>
          </div>
        </div>
      </aside>
    </div>
  );
}
