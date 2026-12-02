import {
  OPEN_ACK_STATUSES, POLICY_ACK_STATUS_INFO, POLICY_CATEGORIES, POLICY_CATEGORY_INFO, POLICY_CONCERN_KINDS, POLICY_CONCERN_KIND_LABEL, versionLabel,
  type MyPolicies, type MyPolicyCard, type MyPolicyDetail, type PolicyAckStatus, type PolicyCategory, type PolicyConcernKind,
} from '@crew/contracts';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSession } from '../src/lib/session';
import type { TileTone } from '../src/lib/theme';
import { Button, Card, Choice, errorText, Field, fmt, Hero, Notice, Screen, Text, Tile, TileGrid, useLoad, useReloadOnFocus, useTheme } from '../src/ui';
import { EmptyState, Icon, Icon3D, SkeletonCard } from '../src/ui/kit';

/** Phone colours and icons for the policy categories (the Web Portal uses the same families). */
const CATEGORY: Record<PolicyCategory, { icon: string; tone: TileTone }> = {
  monetary: { icon: 'cash', tone: 'green' },
  non_monetary: { icon: 'heart', tone: 'violet' },
  statutory: { icon: 'scale', tone: 'orange' },
  department: { icon: 'business', tone: 'blue' },
  operational: { icon: 'settings', tone: 'pink' },
};
const STATUS_COLOR: Record<PolicyAckStatus, string> = {
  accepted: '#047857', pending: '#b45309', reack_required: '#0369a1', disputed: '#be123c', expired: '#b91c1c', not_required: '#475569',
};
const needsMe = (p: MyPolicyCard) => p.ackRequired && OPEN_ACK_STATUSES.includes(p.status);

function StatusPill({ status }: { status: PolicyAckStatus }) {
  const c = STATUS_COLOR[status];
  return (
    <View style={{ alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: `${c}1f`, borderWidth: 1, borderColor: `${c}40` }}>
      <Text size={11} weight="700" style={{ color: c }}>{POLICY_ACK_STATUS_INFO[status].label}</Text>
    </View>
  );
}

function Tick({ on, onPress, label, testID }: { on: boolean; onPress: () => void; label: string; testID?: string }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={label} onPress={onPress} hitSlop={8}
      style={{ width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: on ? '#059669' : t.border, backgroundColor: on ? '#059669' : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Icon name="checkmark" size={18} color="#ffffff" /> : null}
    </Pressable>
  );
}

/** One policy opened on the phone: its clauses, loaded on demand. The server measures the time it stays open. */
function PolicyBody({ id, onConcern }: { id: string; onConcern: (clauses: MyPolicyDetail['clauses']) => void }) {
  const { api } = useSession();
  const t = useTheme();
  const detail = useLoad(() => api.get<MyPolicyDetail>(`/hr-policies/${id}`), [api, id]);
  const viewId = detail.data?.viewId;
  useEffect(() => {
    if (!viewId) return;
    const timer = setInterval(() => { void api.post(`/hr-policies/views/${viewId}/ping`).catch(() => undefined); }, 15_000);
    return () => clearInterval(timer);
  }, [api, viewId]);
  if (detail.error) return <Notice tone="danger">{detail.error}</Notice>;
  if (!detail.data) return <SkeletonCard lines={4} />;
  const p = detail.data;
  return (
    <View style={{ gap: 10, marginTop: 8 }} testID="policy-body">
      {p.version > 1 && p.changeSummary ? <Notice tone="info">{`What changed in v${versionLabel(p.version)}: ${p.changeSummary}`}</Notice> : null}
      {p.description ? <Text size={14}>{p.description}</Text> : null}
      {p.clauses.map((c, i) => (
        <View key={c.id} style={{ borderLeftWidth: 3, borderColor: c.changedSinceMyAck || c.changedInVersion ? '#0284c7' : t.border, paddingLeft: 10, gap: 2 }}>
          <Text size={12} muted>{`${i + 1}. ${c.code}${c.mandatory ? ' · Mandatory' : ' · Optional'}${c.changedSinceMyAck ? ' · Changed since you acknowledged' : c.changedInVersion ? ` · Changed in v${versionLabel(p.version)}` : ''}`}</Text>
          <Text weight="700">{c.title}</Text>
          <Text size={14}>{c.body}</Text>
        </View>
      ))}
      {p.legalReference ? <Text muted size={12}>{`Legal reference: ${p.legalReference}`}</Text> : null}
      {p.fileList.length ? <Text muted size={12}>{`Attachments (${p.fileList.length}) open in the Web Portal.`}</Text> : null}
      {p.history.length ? <Text muted size={12}>{`You acknowledged v${versionLabel(p.history[0]!.version)} on ${fmt.dateTime(p.history[0]!.at)}.`}</Text> : null}
      {p.concerns.map((c) => (
        <Notice key={c.id} tone={c.status === 'open' ? 'warn' : 'ok'}>{`${POLICY_CONCERN_KIND_LABEL[c.kind]}: ${c.message}${c.response ? `\nReply: ${c.response}` : ''}`}</Notice>
      ))}
      <Button title="Raise a concern" kind="secondary" onPress={() => onConcern(p.clauses)} testID="policy-concern" />
    </View>
  );
}

/**
 * HR Policies on the phone (1 December 2026): the policies that apply to the person, grouped by category. Open one to
 * read its clauses, tick it (or Select all), tick the declaration and Submit Acknowledgment. Raising a concern is
 * separate and never marks a policy accepted.
 */
export default function PoliciesScreen() {
  const { api } = useSession();
  const t = useTheme();
  const mine = useLoad(() => api.get<MyPolicies>('/hr-policies/mine'), [api]);
  useReloadOnFocus(mine.reload);
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [selectAll, setSelectAll] = useState(false);
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [concern, setConcern] = useState<{ policy: MyPolicyCard; clauses: MyPolicyDetail['clauses'] } | null>(null);
  const [kind, setKind] = useState<PolicyConcernKind>('clarification');
  const [clauseId, setClauseId] = useState<string>('');
  const [text, setText] = useState('');

  const data = mine.data;
  const actionable = useMemo(() => (data?.policies ?? []).filter(needsMe), [data]);
  const allPicked = actionable.length > 0 && actionable.every((p) => picked.has(p.id));
  const toggle = (id: string) => { setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); setSelectAll(false); };

  const submit = async () => {
    if (!data) return;
    setBusy(true);
    setMsg(null);
    try {
      const items = data.policies.filter((p) => picked.has(p.id)).map((p) => ({ policyId: p.id, version: p.version }));
      const r = await api.post<{ receipt: string; acknowledged: number; at: string }>('/hr-policies/acknowledge', { items, declaration: declared, selectAll: selectAll && allPicked });
      setMsg({ tone: 'ok', text: `Acknowledged ${r.acknowledged} ${r.acknowledged === 1 ? 'policy' : 'policies'}. Receipt ${r.receipt}, ${fmt.dateTime(r.at)} (server time).` });
      setPicked(new Set());
      setDeclared(false);
      setSelectAll(false);
      await mine.reload();
    } catch (e) {
      setMsg({ tone: 'danger', text: errorText(e) });
      await mine.reload();
    } finally {
      setBusy(false);
    }
  };

  const sendConcern = async () => {
    if (!concern) return;
    setBusy(true);
    try {
      await api.post('/hr-policies/concerns', { policyId: concern.policy.id, clauseId: clauseId || null, kind, message: text });
      setMsg({ tone: 'ok', text: 'Sent to HR. The policy is not marked acknowledged while your concern is open.' });
      setConcern(null);
      setText('');
      setClauseId('');
      await mine.reload();
    } catch (e) {
      setMsg({ tone: 'danger', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  if (mine.error) return <Screen onRefresh={mine.reload}><Notice tone="danger">{mine.error}</Notice></Screen>;
  if (!data) return <Screen><SkeletonCard lines={3} /><SkeletonCard lines={3} /></Screen>;

  return (
    <Screen onRefresh={mine.reload}>
      <Hero eyebrow="HR Policies" title={data.pending ? `${data.pending} to acknowledge` : data.policies.length ? 'You are up to date' : 'No policies yet'} subtitle="Read the policies that apply to you, tick them and submit. Acknowledging is not agreement." testID="policies-hero" />
      <TileGrid>
        <Tile value={String(data.pending)} label="Need my action" tone="orange" icon="hourglass" testID="policies-pending" />
        <Tile value={String(data.counts.accepted)} label="Acknowledged" tone="green" icon="shield-checkmark" />
      </TileGrid>
      {msg && <Notice tone={msg.tone} testID="policies-message">{msg.text}</Notice>}
      {!data.policies.length && <EmptyState icon="shield-checkmark" tone="green" title="No policies for you yet" body="When your company publishes a policy that applies to you, it appears here." />}

      {concern && (
        <Card testID="concern-form">
          <Text weight="700">{`Raise a concern · ${concern.policy.code}`}</Text>
          <Choice value={kind} onChange={setKind} options={POLICY_CONCERN_KINDS.map((k) => ({ value: k, label: POLICY_CONCERN_KIND_LABEL[k] }))} />
          {concern.clauses.length > 0 && (
            <Choice label="About" value={clauseId} onChange={setClauseId} options={[{ value: '', label: 'Whole policy' }, ...concern.clauses.map((c) => ({ value: c.id, label: c.code.split('-').pop() ?? c.code }))]} />
          )}
          <Field label="Your concern or question" value={text} onChangeText={setText} multiline testID="concern-text" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button title="Cancel" kind="secondary" onPress={() => setConcern(null)} /></View>
            <View style={{ flex: 1 }}><Button title="Send to HR" onPress={sendConcern} busy={busy} disabled={text.trim().length < 5} testID="concern-send" /></View>
          </View>
        </Card>
      )}

      {POLICY_CATEGORIES.map((cat) => {
        const list = data.policies.filter((p) => p.category === cat);
        if (!list.length) return null;
        const k = CATEGORY[cat];
        return (
          <View key={cat} style={{ gap: 10 }} testID={`policy-group-${cat}`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon3D name={k.icon} tone={k.tone} size={38} />
              <View style={{ flex: 1 }}>
                <Text weight="800">{`${POLICY_CATEGORY_INFO[cat].label} (${list.length})`}</Text>
                <Text muted size={12} numberOfLines={2}>{POLICY_CATEGORY_INFO[cat].description}</Text>
              </View>
            </View>
            {list.map((p) => {
              const can = needsMe(p);
              const expanded = open === p.id;
              return (
                <Card key={p.id} testID={`policy-card-${p.code}`} style={picked.has(p.id) ? { borderColor: '#059669', borderWidth: 2 } : undefined}>
                  <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
                    {can ? <Tick on={picked.has(p.id)} onPress={() => toggle(p.id)} label={`I have read ${p.title}`} testID={`policy-tick-${p.code}`} />
                      : <Icon name={p.status === 'accepted' ? 'checkmark-circle' : 'book-outline'} size={24} color={p.status === 'accepted' ? '#059669' : t.muted} />}
                    <Pressable style={{ flex: 1, gap: 4 }} onPress={() => setOpen(expanded ? null : p.id)} accessibilityRole="button" accessibilityLabel={`${expanded ? 'Close' : 'Read'} ${p.title}`} testID={`policy-open-${p.code}`}>
                      <Text muted size={11}>{`${p.code} · v${versionLabel(p.version)} · ${p.priority === 'mandatory' ? 'Mandatory' : 'Optional'}`}</Text>
                      <Text weight="700">{p.title}</Text>
                      <StatusPill status={p.status} />
                      <Text muted size={12}>
                        {[`${p.clauseCount} clauses`, p.changedClauses ? `${p.changedClauses} changed` : null, p.ackDeadline && p.ackRequired ? `by ${fmt.date(p.ackDeadline)}` : null, p.hasSalaryLink ? 'linked to salary' : null].filter(Boolean).join(' · ')}
                      </Text>
                      <Text size={13} weight="600" style={{ color: t.accent }}>{expanded ? 'Close' : 'Read policy'}</Text>
                    </Pressable>
                  </View>
                  {expanded && <PolicyBody id={p.id} onConcern={(clauses) => { setConcern({ policy: p, clauses }); setKind('clarification'); }} />}
                </Card>
              );
            })}
          </View>
        );
      })}

      {actionable.length > 0 && (
        <Card testID="policies-ack">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Tick on={allPicked} onPress={() => { if (allPicked) { setPicked(new Set()); setSelectAll(false); } else { setPicked(new Set(actionable.map((p) => p.id))); setSelectAll(true); } }} label="Select all" testID="policies-select-all" />
            <Text weight="700">{`Select all (${actionable.length})`}</Text>
            <Text muted size={12} style={{ marginLeft: 'auto' }}>{`${picked.size} ticked`}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <Tick on={declared} onPress={() => setDeclared(!declared)} label="Declaration" testID="policies-declaration" />
            <Text size={14} style={{ flex: 1 }}>{data.declaration}</Text>
          </View>
          <Button title="Submit Acknowledgment" onPress={submit} busy={busy} disabled={!picked.size || !declared} testID="policies-submit" />
        </Card>
      )}
    </Screen>
  );
}
