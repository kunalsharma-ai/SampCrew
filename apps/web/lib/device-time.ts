import { useSyncExternalStore } from 'react';

/**
 * Times people see are shown in their own device's time zone (Kunal, 31 December 2026: "it should present local time
 * as device"), not the workspace's zone, which is UTC until someone sets it and so read as GMT.
 *
 * Which day a punch belongs to, late marks and the like are still worked out on the server in the workspace's zone;
 * only the clock text follows the device.
 *
 * The server cannot know the device's zone, so a page renders with the workspace's zone first (the same text on the
 * server and in the browser's first render, so React sees no hydration mismatch) and switches to the device's zone
 * straight after hydration.
 */

/**
 * Old names some browsers still report for a zone (Chrome on an Indian device says "Asia/Calcutta"), mapped to the
 * current IANA name people expect to read.
 */
const ZONE_ALIASES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
};

/** The current IANA name for a zone (see ZONE_ALIASES). */
export function canonicalZone(tz: string): string {
  return ZONE_ALIASES[tz] ?? tz;
}

/** The device's IANA time zone, such as "Asia/Kolkata", or null when the browser does not say. */
export function deviceTimeZone(): string | null {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? canonicalZone(tz) : null;
  } catch {
    return null;
  }
}

const subscribe = () => () => undefined;

/** The zone to show times in: `fallback` (the workspace's) while server rendering and hydrating, then the device's. */
export function useDeviceTimeZone(fallback: string | null | undefined): string {
  const safe = fallback || 'UTC';
  return useSyncExternalStore(subscribe, () => deviceTimeZone() ?? safe, () => safe);
}

/** Ready-made formats, so server pages can pass one to the client <LocalTime> by name. */
export type TimePreset = 'clock' | 'clock12' | 'dayTime' | 'dateTime' | 'date' | 'dateTimeMedium';

export function formatInZone(value: string | number | Date, timeZone: string, preset: TimePreset = 'dateTime'): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const tz = safeZone(timeZone);
  switch (preset) {
    case 'clock':
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    case 'clock12':
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(d).toUpperCase();
    case 'dayTime':
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).format(d);
    case 'date':
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
    case 'dateTimeMedium':
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(d);
    default:
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(d);
  }
}

function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}
