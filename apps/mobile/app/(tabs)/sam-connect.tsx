import { SAM_CONNECT_RELATION_LABEL } from '@crew/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { openSamConnect, useSamConnectActivity, useSamConnectStatus } from '../../src/lib/sam-connect';
import { useSession } from '../../src/lib/session';
import { Button, Card, errorText, gradient, glow, Notice, Screen, Text } from '../../src/ui';
import { Icon, ModuleGate } from '../../src/ui/kit';

/**
 * SampConnect on the phone (23 December 2026): SampCrew's own Chat and Email were removed; all chat, calls and meetings
 * are in SampConnect. One SampConnect account, two views: "Open SampConnect" opens the workplace view (colleagues only;
 * SampConnect's server refuses the personal Network, friends, games and social there), "Open full SampConnect" the
 * whole app when the company allows it. Both sign in with the person's SampCrew account (no second sign-in).
 *
 * "Waiting for you" lists colleagues' unread messages, calls and meetings (checked by SampCrew against its own records,
 * after the company's rules and the person's choices). Personal SampConnect activity never shows in SampCrew.
 */
function SamConnectScreen() {
  const { api } = useSession();
  const status = useSamConnectStatus(api, true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activity = useSamConnectActivity(api, Boolean(status?.on && status.ready));
  const open = async (mode: 'workplace' | 'full' = 'workplace') => {
    setBusy(true);
    setError(null);
    try {
      await openSamConnect(api, mode);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const ready = Boolean(status?.on && status.ready);
  return (
    <Screen testID="sam-connect-screen">
      <View style={[{ borderRadius: 24, padding: 22, gap: 14, overflow: 'hidden' }, gradient('linear-gradient(135deg, #7c3aed, #ec4899 60%, #f97316)', '#a21caf'), glow('#ec4899', 0.5, 14, 30)]}>
        <View style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' }}>
          <Icon name="chatbubbles" size={30} color="#ffffff" />
        </View>
        <Text size={24} weight="800" style={{ color: '#ffffff' }} accessibilityRole="header">SampConnect</Text>
        <Text size={15} style={{ color: 'rgba(255,255,255,0.92)' }}>Workplace chat, calls and meetings with your colleagues, signed in with your SampCrew account.</Text>
      </View>
      {status && !status.on && <Notice tone="info" testID="sam-connect-off">SampConnect is not set up for your company yet. Your Super Workspace or SampCrew support can switch it on.</Notice>}
      {status?.on && !status.ready && <Notice tone="info" testID="sam-connect-preparing">{status.reason ?? 'Your SampConnect account is being prepared. Try again in a minute.'}</Notice>}
      {error && <Notice tone="danger" testID="sam-connect-error">{error}</Notice>}
      <Button title="Open SampConnect" onPress={() => void open()} busy={busy} disabled={!status?.on} testID="sam-connect-open" />
      {ready && status?.fullApp && <Button title="Open full SampConnect" kind="secondary" onPress={() => void open('full')} disabled={busy} testID="sam-connect-open-full" />}
      {ready && activity && (activity.calls.length > 0 || activity.chats.length > 0 || activity.meetings.length > 0) && (
        <Card testID="sam-connect-waiting">
          <Text size={15} weight="700">Waiting for you</Text>
          {activity.calls.map((c) => (
            <Text key={c.callId} size={14} style={{ marginTop: 8, color: '#16a34a' }} testID="sam-connect-call">
              {c.caller.name} is calling you ({c.media === 'video' ? 'video' : 'voice'})
            </Text>
          ))}
          {activity.chats.slice(0, 8).map((c) => (
            <View key={c.conversationId} style={{ marginTop: 10 }} testID="sam-connect-chat">
              <Text size={14} weight="600" numberOfLines={1}>
                {c.sender.name}
                {c.kind === 'direct' ? '' : ` in ${c.name ?? 'a group'}`} · {c.unread > 99 ? '99+' : c.unread}
              </Text>
              <Text size={13} muted numberOfLines={2}>
                {c.preview ?? SAM_CONNECT_RELATION_LABEL[c.sender.relation]}
              </Text>
            </View>
          ))}
          {activity.meetings.slice(0, 4).map((m) => (
            <Text key={m.meetingId} size={13} muted style={{ marginTop: 8 }} numberOfLines={2}>
              {m.status === 'cancelled' ? 'Cancelled: ' : m.response === 'pending' ? 'Invitation: ' : 'Meeting: '}
              {m.title} · {new Date(m.startsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
            </Text>
          ))}
        </Card>
      )}
      <Card>
        <Text size={13} muted>
          Only workplace messages, calls and meetings from colleagues in your company show in SampCrew. Personal SampConnect contacts, friends, games and the Network stay in SampConnect. Choose what shows in Settings, Notification settings on the web.
        </Text>
      </Card>
    </Screen>
  );
}

export default function SamConnectTab() {
  return (
    <ModuleGate module="sam_connect">
      <SamConnectScreen />
    </ModuleGate>
  );
}
