import { useState } from 'react';
import { View } from 'react-native';
import { openSamConnect, useSamConnectStatus } from '../../src/lib/sam-connect';
import { useSession } from '../../src/lib/session';
import { Button, Card, errorText, gradient, glow, Notice, Screen, Text } from '../../src/ui';
import { Icon, ModuleGate } from '../../src/ui/kit';

/**
 * Sam Connect on the phone (23 December 2026): SampCrew's own Chat and Email were removed; all chat, calls and meetings
 * are in Sam Connect. This screen opens it signed in with the person's SampCrew account (no second sign-in).
 */
function SamConnectScreen() {
  const { api } = useSession();
  const status = useSamConnectStatus(api, true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      await openSamConnect(api);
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
        <Text size={24} weight="800" style={{ color: '#ffffff' }} accessibilityRole="header">Sam Connect</Text>
        <Text size={15} style={{ color: 'rgba(255,255,255,0.92)' }}>Chat, calls and meetings with your colleagues, signed in with your SampCrew account.</Text>
      </View>
      {status && !status.on && <Notice tone="info" testID="sam-connect-off">Sam Connect is not set up for your company yet. Your Super Workspace or SampCrew support can switch it on.</Notice>}
      {status?.on && !status.ready && <Notice tone="info" testID="sam-connect-preparing">{status.reason ?? 'Your Sam Connect account is being prepared. Try again in a minute.'}</Notice>}
      {error && <Notice tone="danger" testID="sam-connect-error">{error}</Notice>}
      <Button title="Open Sam Connect" onPress={() => void open()} busy={busy} disabled={!status?.on} testID="sam-connect-open" />
      <Card>
        <Text size={13} muted>
          {ready ? 'Sam Connect opens in the app’s browser. Its messages, calls and alerts show in Sam Connect itself, not in SampCrew.' : 'Sam Connect’s messages, calls and alerts show in Sam Connect itself, not in SampCrew.'}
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
