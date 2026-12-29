import { leaveFormKey, REQUEST_CORRECTION_LABELS, REQUEST_CORRECTIONS, REQUEST_FORM_OF, REQUEST_FORM_PROFILES, REQUEST_KIND_DEFS, requestFormKey, type RequestCorrection } from '@crew/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ApiError } from '../../src/lib/api';
import { randomId } from '../../src/lib/clock';
import { useFormRules } from '../../src/lib/company-settings';
import { useSession } from '../../src/lib/session';
import { Button, Card, Choice, Field, Loading, Notice, Screen, Text, useLoad } from '../../src/ui';
import { extrasBody, extrasComplete, FormExtraInputs, type ExtraValues } from '../../src/ui/form-extras';
import { DateField } from '../../src/ui/calendar';
import { ModuleGate } from '../../src/ui/kit';
import type { RequestOptionsLite } from './index';

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/**
 * The form a Request Center card opens on the phone: only the fields of that request type (or leave type), the
 * person's approvers filled in (the primary approver can be changed), then sent through the same Requests API as the
 * Web Portal, so it reaches My Approvals, notifications and the history the same way.
 */
function NewRequestBody() {
  const { api } = useSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; leave?: string; type?: string; duration?: string }>();
  const isLeave = params.leave === '1';
  const { data: options, error: loadError } = useLoad(() => api.get<RequestOptionsLite>('/requests/options'), [api], undefined, { live: false });
  const cat = options?.categories.find((c) => c.key === params.kind);
  const def = cat ? REQUEST_KIND_DEFS[cat.kind] : null;
  const today = localToday();
  const [typeId, setTypeId] = useState(typeof params.type === 'string' ? params.type : '');
  const [half, setHalf] = useState<'full' | 'first_half' | 'second_half'>(params.duration === 'half' ? 'first_half' : 'full');
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [time1, setTime1] = useState(cat?.kind === 'late_coming' ? '11:00' : cat?.kind === 'early_leave' ? '16:00' : '09:30');
  const [time2, setTime2] = useState('18:30');
  // Comp off: the day worked, a day before the day off (yesterday to start with).
  const [workedOn, setWorkedOn] = useState(() => { const d = new Date(Date.now() - 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [primary, setPrimary] = useState<string>('');
  // The type's own fields (as on the Web Portal): work location, correction, extra hours, handover, contact, remarks.
  const [workLocation, setWorkLocation] = useState('');
  const [correction, setCorrection] = useState<RequestCorrection | ''>('');
  const [extraHours, setExtraHours] = useState('');
  const [handover, setHandover] = useState('');
  const [contact, setContact] = useState('');
  const [remarks, setRemarks] = useState('');
  const [extra, setExtra] = useState<ExtraValues>({});
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ id: string; ref: string } | null>(null);

  const leaveTypes = (options?.leaveTypes ?? []).filter((t) => t.kind !== 'wfh' && t.kind !== 'comp_off' && (params.duration !== 'half' || t.allowHalfDay));
  const chosenType = typeId || leaveTypes.find((t) => !t.quotaFree)?.id || leaveTypes[0]?.id || '';
  const type = leaveTypes.find((t) => t.id === chosenType);
  const primaryId = primary || options?.defaults.primaryApproverId || '';
  const single = !isLeave && def ? def.timing !== 'days' : false;
  const twoTimes = def?.timing === 'day_time_range';
  const needsTitle = cat?.kind === 'other' && !cat.custom;
  // The form of this request type (or leave type), as the Super Workspace set it up in Form management.
  const formKey = isLeave ? leaveFormKey(type ?? null, half !== 'full' ? 'half' : null) : requestFormKey(cat?.kind ?? 'other');
  const profile = REQUEST_FORM_PROFILES[formKey];
  const form = useFormRules(REQUEST_FORM_OF[formKey]);
  const wants = (k: string) => (profile.fields.some((f) => f.key === k) && form.show(k));
  const builtInRequired = (k: string) => profile.fields.find((f) => f.key === k)?.required ?? false;
  const need = (k: string) => form.required(k, k === 'reason' ? true : builtInRequired(k));
  const lbl = (k: string, b: string) => form.label(k, profile.fields.find((f) => f.key === k)?.label ?? b);
  const ph = (k: string, b?: string) => form.placeholder(k, profile.fields.find((f) => f.key === k)?.placeholder ?? b);
  const key = useMemo(() => randomId(), [chosenType, start, end, half, time1, time2, reason, title, workedOn, primaryId, workLocation, correction, extraHours, handover, contact, remarks, extra]);

  const submit = async () => {
    if (!options) return;
    setBusy(true);
    setError(null);
    setErrors({});
    const people = { primaryApproverId: primaryId, additionalApproverIds: options.defaults.additionalApproverIds.filter((id) => id !== primaryId), ccIds: [] };
    try {
      const typed = { typedForm: true, ...(form.extras.length ? { formExtras: extrasBody(extra) } : {}) };
      const body = isLeave
        ? {
            leaveTypeId: chosenType, startDate: start, endDate: half !== 'full' ? start : end, ...(reason.trim() ? { reason: reason.trim() } : {}), ...people,
            ...(half !== 'full' ? { duration: 'half', startHalf: half } : {}),
            ...(handover.trim() ? { handoverTo: handover.trim() } : {}),
            ...(contact.trim() ? { contactDuringLeave: contact.trim() } : {}),
            ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
            ...typed,
          }
        : {
            kind: cat!.kind, ...(cat!.custom ? { categoryKey: cat!.key } : {}), startDate: start, endDate: single ? start : end, ...(reason.trim() ? { reason: reason.trim() } : {}), ...people,
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(single || twoTimes ? { startTime: time1 } : {}),
            ...(twoTimes ? { endTime: time2 } : {}),
            ...(cat!.kind === 'comp_off' && workedOn ? { workedOn } : {}),
            details: {
              ...(wants('workLocation') && workLocation.trim() ? { workLocation: workLocation.trim() } : {}),
              ...(wants('correction') && correction ? { correction } : {}),
              ...(wants('extraHours') && extraHours ? { extraHours: Number(extraHours) } : {}),
              ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
            },
            ...typed,
          };
      const r = await api.post<{ id: string; ref: string }>(isLeave ? '/requests/leave' : '/requests', body, key);
      setSent(r);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send the request.');
      if (e instanceof ApiError) setErrors(e.fieldErrors);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen>
        <Card>
          <Notice tone="ok" testID="request-sent">{`Sent with Request ID ${sent.ref}. Your approvers are notified, and you will be told about every decision.`}</Notice>
          <Button title="Back to Requests" onPress={() => router.back()} testID="request-sent-done" />
        </Card>
      </Screen>
    );
  }
  if (!options) return loadError ? <Screen><Notice tone="danger">{loadError}</Notice></Screen> : <Loading label="Opening the form" />;
  if (!isLeave && !cat) return <Screen><Notice tone="warn">This request type is not switched on for you.</Notice></Screen>;

  const reasonOk = reason.trim() ? reason.trim().length >= 5 : !need('reason');
  const fieldsOk = (!wants('workLocation') || !need('workLocation') || workLocation.trim().length >= 2)
    && (!wants('correction') || !!correction) && (!wants('extraHours') || Number(extraHours) > 0)
    && (!wants('handover') || !need('handover') || handover.trim().length > 0) && (!wants('contact') || !need('contact') || contact.trim().length > 0)
    && (!wants('remarks') || !need('remarks') || remarks.trim().length > 0) && extrasComplete(form.extras, extra);
  const valid = reasonOk && fieldsOk && !!primaryId && (isLeave ? !!chosenType : !needsTitle || title.trim().length > 0) && (!(single || twoTimes) || isTime(time1)) && (!twoTimes || isTime(time2)) && (cat?.kind !== 'comp_off' || !!workedOn);
  const approvers = options.suggested.slice(0, 6);
  return (
    <Screen>
      <Text muted size={12} weight="700" style={{ textTransform: 'uppercase', letterSpacing: 0.8 }} testID="form-title">{profile.title}</Text>
      <Text size={20} weight="800" accessibilityRole="header">{isLeave ? (params.duration === 'half' ? 'Half-Day Leave' : type ? `Apply for ${type.name}` : 'Apply for leave') : cat!.label}</Text>
      <Text muted size={13}>{isLeave ? 'Choose the days and why. Nothing is booked until your approvers agree.' : cat!.description}</Text>
      <Card>
        {isLeave && leaveTypes.length > 1 && (
          <Choice label="Leave type" value={chosenType} options={leaveTypes.map((t) => ({ value: t.id, label: t.quotaFree ? `${t.name} (no quota, unpaid)` : t.available === null ? t.name : `${t.name} (${Number(t.available)})` }))} onChange={setTypeId} />
        )}
        {isLeave && type && <Text muted size={12} testID="leave-balance">{type.quotaFree ? `${type.name}: no quota needed. Every day is unpaid and is deducted from salary as loss of pay.` : type.available === null ? `${type.name}: no quantity is tracked.` : `${type.name}: ${Number(type.available)} days available.`}</Text>}
        {needsTitle && <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} error={errors.title} placeholder="For example: new safety shoes" />}
        <DateField label={single || half !== 'full' ? 'Date' : 'From'} value={start} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} error={errors.startDate} min={cat?.kind === 'attendance_regularization' ? undefined : today} testID="request-start" />
        {!single && half === 'full' && <DateField label="To" value={end} min={start} onChange={setEnd} error={errors.endDate} testID="request-end" />}
        {isLeave && params.duration === 'half' && (
          <Choice label="Which half" value={half} options={[{ value: 'first_half', label: 'First half (morning)' }, { value: 'second_half', label: 'Second half (afternoon)' }]} onChange={setHalf} />
        )}
        {(single || twoTimes) && <Field label={def?.timeLabels?.start ?? 'Time'} value={time1} onChangeText={setTime1} placeholder="HH:MM" error={errors.startTime} />}
        {twoTimes && <Field label={def?.timeLabels?.end ?? 'End time'} value={time2} onChangeText={setTime2} placeholder="HH:MM" error={errors.endTime} />}
        {cat?.kind === 'comp_off' && <DateField label="Weekly off or holiday you worked on" value={workedOn} onChange={setWorkedOn} error={errors.workedOn} />}
        {wants('workLocation') && (
          <Field label={lbl('workLocation', 'Work location')} required={need('workLocation')} info={form.info('workLocation')} hint={form.hint('workLocation')} value={workLocation} onChangeText={setWorkLocation} maxLength={160} placeholder={ph('workLocation')} error={errors['details.workLocation']} testID="work-location" />
        )}
        {wants('correction') && (
          <Choice label={`${lbl('correction', 'Requested correction')} *`} value={correction} options={REQUEST_CORRECTIONS.map((c) => ({ value: c, label: REQUEST_CORRECTION_LABELS[c] }))} onChange={setCorrection} />
        )}
        {wants('extraHours') && (
          <Field label={lbl('extraHours', 'Extra working hours')} required info={form.info('extraHours')} hint={form.hint('extraHours', 'Hours worked on the weekly off or holiday')} value={extraHours} onChangeText={(v) => setExtraHours(v.replace(/[^\d.]/g, '').slice(0, 4))} keyboardType="decimal-pad" placeholder={ph('extraHours', '8')} error={errors['details.extraHours']} testID="extra-hours" />
        )}
        {form.show('reason') && (
          <Field label={form.label('reason', cat?.kind === 'wfh' ? 'Reason for WFH' : 'Reason')} required={need('reason')} info={form.info('reason')} hint={form.hint('reason')} value={reason} onChangeText={setReason} multiline maxLength={1000} error={errors.reason} placeholder={form.placeholder('reason', def?.placeholder ?? 'For example: family function out of town.')} testID="request-reason" />
        )}
        {wants('handover') && (
          <Field label={lbl('handover', 'Handover details')} required={need('handover')} info={form.info('handover')} value={handover} onChangeText={setHandover} multiline maxLength={500} placeholder={ph('handover')} error={errors.handoverTo} testID="handover" />
        )}
        {wants('contact') && (
          <Field label={lbl('contact', 'Contact while on leave')} required={need('contact')} info={form.info('contact')} value={contact} onChangeText={setContact} maxLength={120} keyboardType="phone-pad" placeholder={ph('contact')} error={errors.contactDuringLeave} testID="contact" />
        )}
        {wants('remarks') && (
          <Field label={lbl('remarks', 'Additional remarks')} required={need('remarks')} info={form.info('remarks')} value={remarks} onChangeText={setRemarks} multiline maxLength={500} placeholder={ph('remarks')} error={errors['details.remarks']} testID="remarks" />
        )}
        <FormExtraInputs extras={form.extras} values={extra} onChange={setExtra} errors={errors} />
        {approvers.length > 0 && (
          <Choice label="Primary approver" value={primaryId} options={approvers.map((p) => ({ value: p.membershipId, label: `${p.name}${p.roleLabel ? ` (${p.roleLabel})` : ''}` }))} onChange={setPrimary} />
        )}
        <Text muted size={12}>Your HR is added as an additional approver when your company asks for it. Add more approvers or CC people on the Web Portal.</Text>
        {error && <Notice tone="danger" testID="request-error">{error}</Notice>}
        <Button title={isLeave ? 'Submit leave request' : 'Submit request'} onPress={submit} busy={busy} disabled={!valid} testID="send-request" />
      </Card>
    </Screen>
  );
}

export default function NewRequest() {
  return (
    <ModuleGate module="requests">
      <NewRequestBody />
    </ModuleGate>
  );
}
