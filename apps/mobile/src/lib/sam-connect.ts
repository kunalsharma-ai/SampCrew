import type { SamConnectActivityView, SamConnectLaunch, SamConnectStatusView } from '@crew/contracts';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { Api } from './api';
import { openUrl } from './open';

/**
 * Opens SampConnect, signed in as the person (23 December 2026: all communication is in SampConnect). The server gives
 * a one-minute, one-use address with the code in its fragment; it opens in the phone's in-app browser (a new tab in the
 * browser preview). No password or lasting token ever leaves SampCrew.
 *
 * workplace (the default): only the company, colleagues' chats, calls and meetings; SampConnect's server refuses the
 * personal Network, friends, games and social there. full: the whole app, when the company allows it.
 */
export async function openSamConnect(api: Api, mode: 'workplace' | 'full' = 'workplace') {
  const launch = await api.post<SamConnectLaunch>('/sam-connect/launch', { view: 'tab', mode });
  await openUrl(launch.url);
}

/**
 * SampConnect workplace notices for the tab's count and the "waiting for you" list: colleagues only, checked by
 * SampCrew's API against its own records, after the company's rules and the person's choices. Asked again every half
 * minute while the app is in front and as soon as it comes back.
 */
export function useSamConnectActivity(api: Api, enabled: boolean): SamConnectActivityView | null {
  const [a, setA] = useState<SamConnectActivityView | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const ask = () => void api.get<SamConnectActivityView>('/sam-connect/activity').then((v) => live && setA(v)).catch(() => undefined);
    ask();
    const timer = setInterval(() => AppState.currentState === 'active' && ask(), 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && ask());
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [api, enabled]);
  return enabled ? a : null;
}

/** Whether SampConnect is set up for this person's company (asked once a session, again every few minutes). */
export function useSamConnectStatus(api: Api, enabled: boolean): SamConnectStatusView | null {
  const [status, setStatus] = useState<SamConnectStatusView | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const ask = () => void api.get<SamConnectStatusView>('/sam-connect/status').then((s) => live && setStatus(s)).catch(() => undefined);
    ask();
    const timer = setInterval(ask, 5 * 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [api, enabled]);
  return enabled ? status : null;
}
