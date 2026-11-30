import { REQUEST_KIND_DEFS } from '@crew/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ApiError } from '../../src/lib/api';
import { randomId } from '../../src/lib/clock';
import { useSession } from '../../src/lib/session';
import { Button, Card, Choice, Field, Notice, Screen, Text, useLoad } from '../../src/ui';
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
  const { data: options, error: loadError } = useLoad(() => api.get<RequestOptionsLite>('/requests/options'), [api]);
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
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ id: string; ref: string } | null>(null);

  const leaveTypes = (options?.leaveTypes ?? []).filter((t) => t.kind !== 'wfh' && t.kind !== 'comp_off' && (params.duration !== 'half' || t.allowHalfDay));
  const chosenType = typeId || leaveTypes[0]?.id || '';
  const type = leaveTypes.find((t) => t.id === chosenType);
  const primaryId = primary || options?.defaults.primaryApproverId || '';
  const single = !isLeave && def ? def.timing !== 'days' : false;
  const twoTimes = def?.timing === 'day_time_range';
  const needsTitle = cat?.kind === 'other' && !cat.custom;
  const key = useMemo(() => randomId(), [chosenType, start, end, half, time1, time2, reason, title, workedOn, primaryId]);

  const submit = async () => {
    if (!options) return;
    setBusy(true);
    setError(null);
    setErrors({});
    const people = { primaryApproverId: primaryId, additionalApproverIds: options.defaults.additionalApproverIds.filter((id) => id !== primaryId), ccIds: [] };
    try {
      const body = isLeave
        ? {
            leaveTypeId: chosenType, startDate: start, endDate: half !== 'full' ? start : end, reason: reason.trim(), ...people,
            ...(half !== 'full' ? { duration: 'half', startHalf: half } : {}),
          }
        : {
            kind: cat!.kind, ...(cat!.custom ? { categoryKey: cat!.key } : {}), startDate: start, endDate: single ? start : end, reason: reason.trim(), ...people,
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(single || twoTimes ? { startTime: time1 } : {}),
            ...(twoTimes ? { endTime: time2 } : {}),
            ...(cat!.kind === 'comp_off' && workedOn ? { workedOn } : {}),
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
  if (!options) return <Screen>{loadError ? <Notice tone="danger">{loadError}</Notice> : null}</Screen>;
  if (!isLeave && !cat) return <Screen><Notice tone="warn">This request type is not switched on for you.</Notice></Screen>;

  const valid = reason.trim().length >= 5 && !!primaryId && (isLeave ? !!chosenType : !needsTitle || title.trim().length > 0) && (!(single || twoTimes) || isTime(time1)) && (!twoTimes || isTime(time2)) && (cat?.kind !== 'comp_off' || !!workedOn);
  const approvers = options.suggested.slice(0, 6);
  return (
    <Screen>
      <Text size={20} weight="800" accessibilityRole="header">{isLeave ? (params.duration === 'half' ? 'Half-Day Leave' : type ? `Apply for ${type.name}` : 'Apply for leave') : cat!.label}</Text>
      <Text muted size={13}>{isLeave ? 'Choose the days and why. Nothing is booked until your approvers agree.' : cat!.description}</Text>
      <Card>
        {isLeave && leaveTypes.length > 1 && (
          <Choice label="Leave type" value={chosenType} options={leaveTypes.map((t) => ({ value: t.id, label: t.available === null ? t.name : `${t.name} (${Number(t.available)})` }))} onChange={setTypeId} />
        )}
        {isLeave && type && <Text muted size={12} testID="leave-balance">{type.available === null ? `${type.name}: no quantity is tracked.` : `${type.name}: ${Number(type.available)} days available.`}</Text>}
        {needsTitle && <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} error={errors.title} placeholder="For example: new safety shoes" />}
        <DateField label={single || half !== 'full' ? 'Date' : 'From'} value={start} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} error={errors.startDate} min={cat?.kind === 'attendance_regularization' ? undefined : today} testID="request-start" />
        {!single && half === 'full' && <DateField label="To" value={end} min={start} onChange={setEnd} error={errors.endDate} testID="request-end" />}
        {isLeave && params.duration === 'half' && (
          <Choice label="Which half" value={half} options={[{ value: 'first_half', label: 'First half (morning)' }, { value: 'second_half', label: 'Second half (afternoon)' }]} onChange={setHalf} />
        )}
        {(single || twoTimes) && <Field label={def?.timeLabels?.start ?? 'Time'} value={time1} onChangeText={setTime1} placeholder="HH:MM" error={errors.startTime} />}
        {twoTimes && <Field label={def?.timeLabels?.end ?? 'End time'} value={time2} onChangeText={setTime2} placeholder="HH:MM" error={errors.endTime} />}
        {cat?.kind === 'comp_off' && <DateField label="Weekly off or holiday you worked on" value={workedOn} onChange={setWorkedOn} error={errors.workedOn} />}
        <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={1000} error={errors.reason} placeholder={def?.placeholder ?? 'For example: family function out of town.'} />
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
