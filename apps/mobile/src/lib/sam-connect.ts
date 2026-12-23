import type { SamConnectLaunch, SamConnectStatusView } from '@crew/contracts';
import { useEffect, useState } from 'react';
import type { Api } from './api';
import { openUrl } from './open';

/**
 * Opens Sam Connect, signed in as the person (23 December 2026: all communication is in Sam Connect). The server gives
 * a one-minute, one-use address with the code in its fragment; it opens in the phone's in-app browser (a new tab in the
 * browser preview). No password or lasting token ever leaves SampCrew.
 */
export async function openSamConnect(api: Api) {
  const launch = await api.post<SamConnectLaunch>('/sam-connect/launch', { view: 'tab' });
  await openUrl(launch.url);
}

/** Whether Sam Connect is set up for this person's company (asked once a session, again every few minutes). */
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
