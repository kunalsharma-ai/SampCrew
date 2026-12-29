import { REQUEST_CENTER_SECTIONS, requestCenterCards, type RequestCenterCard, type RequestCenterIcon, type RequestCategory } from '@crew/contracts';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { alpha } from '../../src/lib/theme';
import { useSession } from '../../src/lib/session';
import { Badge, Card, Empty, Notice, Screen, Text, gradient, glow, useLoad, useReloadOnFocus, useTheme } from '../../src/ui';
import { Icon, ModuleGate, Section } from '../../src/ui/kit';

/** Ionicons for the Request Center's pictures (the Web Portal draws the same cards with its own icon set). */
const ICONS: Record<RequestCenterIcon, string> = {
  home: 'home', early: 'log-out-outline', late: 'alarm', comp_off: 'calendar', regularize: 'clipboard', on_duty: 'briefcase', shift: 'repeat',
  casual: 'umbrella', planned: 'airplane', sick: 'medkit', emergency: 'warning', half_day: 'partly-sunny', unpaid: 'wallet', baby: 'happy',
  leave: 'calendar-clear', other: 'chatbox-ellipses', custom: 'sparkles',
};

export interface RequestOptionsLite {
  categories: RequestCategory[];
  leaveTypes: { id: string; name: string; code: string; color: string; available: string | null; quotaFree?: boolean; allowHalfDay: boolean; kind: string; paid: boolean }[];
  me: { name: string; levelLabel: string };
  suggested: { membershipId: string; name: string; levelLabel: string; roleLabel?: string | null }[];
  defaults: { primaryApproverId: string | null; additionalApproverIds: string[] };
}
interface RequestItem { id: string; ref: string; title: string; kindLabel: string; when: string; status: string; statusMessage: string; createdAt: string; updatedAt: string }

const STATUS_TONE: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { pending: 'warn', approved: 'ok', rejected: 'danger', changes_requested: 'info', cancelled: 'neutral' };
const STATUS_LABEL: Record<string, string> = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', changes_requested: 'Changes requested', cancelled: 'Cancelled' };

/** One card: the category's colour as a top strip and a glossy icon tile, its balance or timing chip, and Apply now. */
function CenterCard({ c, onPress }: { c: RequestCenterCard; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      testID={`center-card-${c.key}`}
      accessibilityRole="button"
      accessibilityLabel={`${c.title}. ${c.description}`}
      style={({ pressed }) => [{
        width: '48.5%', minHeight: 168, borderRadius: 18, borderWidth: 1, borderColor: pressed ? c.color : t.border, backgroundColor: t.card,
        padding: 12, overflow: 'hidden', transform: [{ scale: pressed ? 0.97 : 1 }],
      }, glow(c.color, 0.18, 8, 22)]}
    >
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: c.color }} />
      <View style={{ position: 'absolute', top: -30, right: -30, width: 90, height: 90, borderRadius: 45, backgroundColor: alpha(c.color, 0.12) }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 4 }}>
        <View style={[{ width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, gradient(`linear-gradient(145deg, ${alpha(c.color, 0.7)}, ${c.color})`, c.color), glow(c.color, 0.45, 6, 14)]}>
          <Icon name={ICONS[c.icon]} size={21} color="#ffffff" />
        </View>
      </View>
      <Text weight="700" size={14} style={{ marginTop: 8 }}>{c.title}</Text>
      <Text muted size={11.5} numberOfLines={2} style={{ marginTop: 2 }}>{c.description}</Text>
      <View style={{ flex: 1 }} />
      {c.chip ? (
        <View style={{ alignSelf: 'flex-start', marginTop: 8, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: alpha(c.color, 0.14) }}>
          <Text size={10.5} weight="700" style={{ color: c.color }}>{c.chip}</Text>
        </View>
      ) : null}
      <Text size={12.5} weight="700" style={{ color: c.color, marginTop: 6 }}>{`${c.action} ›`}</Text>
    </Pressable>
  );
}

function RequestCenterBody() {
  const { api } = useSession();
  const router = useRouter();
  const { data: options, error, reload } = useLoad(() => api.get<RequestOptionsLite>('/requests/options'), [api]);
  const { data: list, reload: reloadList } = useLoad(() => api.get<{ items: RequestItem[] }>('/requests?limit=10'), [api]);
  useReloadOnFocus(() => { reload(); reloadList(); });
  const cards = options ? requestCenterCards(options.categories, options.leaveTypes) : null;
  const open = (c: RequestCenterCard) => {
    if (c.target.kind === 'request') router.push({ pathname: '/requests/new', params: { kind: c.target.categoryKey } });
    else router.push({ pathname: '/requests/new', params: { leave: '1', ...(c.target.leaveTypeId ? { type: c.target.leaveTypeId } : {}), ...(c.target.duration ? { duration: c.target.duration } : {}) } });
  };
  return (
    <Screen onRefresh={() => { reload(); reloadList(); }}>
      {error && <Notice tone="danger">{error}</Notice>}
      {options && <Text size={22} weight="800" accessibilityRole="header">{`Hi ${options.me.name.split(' ')[0]}, what do you need?`}</Text>}
      {cards && (['attendance', 'leave', 'general'] as const).map((k) => cards[k].length > 0 && (
        <View key={k} style={{ gap: 8 }} testID={`center-section-${k}`}>
          <Section title={REQUEST_CENTER_SECTIONS[k].title} />
          <Text muted size={12} style={{ marginTop: -6 }}>{REQUEST_CENTER_SECTIONS[k].description}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}>
            {cards[k].map((c) => <CenterCard key={c.key} c={c} onPress={() => open(c)} />)}
          </View>
        </View>
      ))}
      <Section title="My recent requests" />
      <Card testID="recent-requests">
        {list && list.items.length === 0 && <Empty>No requests yet. Pick a card above to raise one.</Empty>}
        {list?.items.map((r) => (
          <View key={r.id} style={{ paddingVertical: 8, gap: 2 }} testID="recent-request">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Text weight="700">{r.title}</Text>
              <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{STATUS_LABEL[r.status] ?? r.status}</Badge>
            </View>
            <Text muted size={12}>{`${r.ref} · ${r.kindLabel} · ${r.when}`}</Text>
            <Text muted size={12}>{r.statusMessage}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

export default function Requests() {
  return (
    <ModuleGate module="requests">
      <RequestCenterBody />
    </ModuleGate>
  );
}
