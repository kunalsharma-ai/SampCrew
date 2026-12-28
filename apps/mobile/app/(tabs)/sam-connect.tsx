import { useState } from 'react';
import { View } from 'react-native';
import { openSamConnect, useSamConnectStatus } from '../../src/lib/sam-connect';
import { useSession } from '../../src/lib/session';
import { Button, Card, errorText, gradient, glow, Notice, Screen, Text } from '../../src/ui';
import { Icon, ModuleGate } from '../../src/ui/kit';

/**
 * SampConnect on the phone (master prompt v2): all chat, calls and meetings are in SampConnect. "Open SampConnect" opens
 * it in the phone's browser, signed in with the person's SampCrew account (no second sign-in). SampConnect sends its own
 * notifications; SampCrew shows no counts or notices of its own.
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
  const failed = status?.state === 'FAILED';
  return (
    <Screen testID="sam-connect-screen">
      <View style={[{ borderRadius: 24, padding: 22, gap: 14, overflow: 'hidden' }, gradient('linear-gradient(135deg, #7c3aed, #ec4899 60%, #f97316)', '#a21caf'), glow('#ec4899', 0.5, 14, 30)]}>
        <View style={{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' }}>
          <Icon name="chatbubbles" size={30} color="#ffffff" />
        </View>
        <Text size={24} weight="800" style={{ color: '#ffffff' }} accessibilityRole="header">SampConnect</Text>
        <Text size={15} style={{ color: 'rgba(255,255,255,0.92)' }}>Chat, calls and meetings with your colleagues, signed in with your SampCrew account.</Text>
      </View>
      {status && !status.on && <Notice tone="info" testID="sam-connect-off">{status.message ?? 'SampConnect is not set up for your company yet.'}</Notice>}
      {status?.on && !status.ready && <Notice tone={failed ? 'danger' : 'info'} testID="sam-connect-preparing">{status.message ?? 'Your SampConnect account is being prepared. Try again in a minute.'}</Notice>}
      {error && <Notice tone="danger" testID="sam-connect-error">{error}</Notice>}
      <Button title="Open SampConnect" onPress={() => void open()} busy={busy} disabled={!status?.on} testID="sam-connect-open" />
      <Card>
        <Text size={13} muted>
          SampConnect opens in your browser. Its messages, calls and meeting reminders come from SampConnect itself.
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
