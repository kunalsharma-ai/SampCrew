/**
 * How a punch was made, in words people managing attendance understand at a glance (Kunal, 4 December 2026: "a proper
 * sign ... this person log in through their phone or log in their laptop", everywhere attendance is listed).
 *
 *   - phone_app      the SampCrew phone app (source "mobile");
 *   - phone_browser  the Web Portal opened on a phone's browser (source "web", phone user agent);
 *   - computer       the Web Portal on a laptop or desktop (source "web"; punches from before 4 December 2026 too);
 *   - biometric      a biometric / attendance device (source "device");
 *   - qr             a QR kiosk (source "qr");
 *   - correction     an approved attendance correction, added by HR (source "correction");
 *   - import         loaded from a file (source "import").
 */
export const PUNCH_CHANNELS = ['phone_app', 'phone_browser', 'computer', 'biometric', 'qr', 'correction', 'import'] as const;
export type PunchChannel = (typeof PUNCH_CHANNELS)[number];

/** What kind of device a browser runs on, from its user agent: stored on Web Portal punches. */
export type ClientDevice = 'phone' | 'tablet' | 'computer';

export const PUNCH_CHANNEL_LABEL: Record<PunchChannel, string> = {
  phone_app: 'Phone app',
  phone_browser: 'Phone browser',
  computer: 'Laptop / web',
  biometric: 'Biometric device',
  qr: 'QR kiosk',
  correction: 'HR correction',
  import: 'Imported',
};

/** A short word for tight tables (one-day list, register cell titles). */
export const PUNCH_CHANNEL_SHORT: Record<PunchChannel, string> = {
  phone_app: 'Mobile',
  phone_browser: 'Mobile web',
  computer: 'Laptop',
  biometric: 'Biometric',
  qr: 'QR',
  correction: 'Correction',
  import: 'Import',
};

/** Phone-like channels (the punch was made on a mobile phone, app or browser). */
export const isPhoneChannel = (c: PunchChannel | null | undefined): boolean => c === 'phone_app' || c === 'phone_browser';

/** A browser's device kind from its user agent. Unknown agents count as a computer (the Web Portal's usual place). */
export function deviceKindFromUserAgent(ua: string | null | undefined): ClientDevice {
  const s = (ua ?? '').toLowerCase();
  if (!s) return 'computer';
  if (/ipad|tablet|playbook|silk|kindle/.test(s) || (/android/.test(s) && !/mobile/.test(s))) return 'tablet';
  if (/iphone|ipod|android.*mobile|windows phone|blackberry|opera mini|mobile safari|\bmobile\b/.test(s)) return 'phone';
  return 'computer';
}

/** The channel of a stored punch (its source, and for the Web Portal the device it was made on). */
export function punchChannelOf(source: string | null | undefined, clientDevice?: string | null): PunchChannel | null {
  switch (source) {
    case 'mobile':
      return 'phone_app';
    case 'web':
      return clientDevice === 'phone' || clientDevice === 'tablet' ? 'phone_browser' : 'computer';
    case 'device':
      return 'biometric';
    case 'qr':
      return 'qr';
    case 'correction':
      return 'correction';
    case 'import':
      return 'import';
    default:
      return null;
  }
}

/** Check-in and check-out channels of one day, and every channel used that day (in first-use order). */
export interface DayChannels {
  inChannel: PunchChannel | null;
  outChannel: PunchChannel | null;
  channels: PunchChannel[];
}

export const NO_CHANNELS: DayChannels = { inChannel: null, outChannel: null, channels: [] };

/**
 * The day's channels from its punches (sorted or not) and its first in / last out. The check-in channel is the punch
 * at first in; the check-out channel the punch at last out. Without an exact match (first in moved by a correction),
 * the earliest "in" and latest "out" punch are used.
 */
export function dayChannels(punches: { at: string | Date; source: string; clientDevice?: string | null; direction?: string | null }[], firstIn: string | Date | null | undefined, lastOut: string | Date | null | undefined): DayChannels {
  if (!punches.length) return NO_CHANNELS;
  const ms = (v: string | Date) => new Date(v).getTime();
  const list = [...punches].sort((a, b) => ms(a.at) - ms(b.at));
  const ch = (p: (typeof list)[number] | undefined) => (p ? punchChannelOf(p.source, p.clientDevice) : null);
  const pick = (when: string | Date | null | undefined, dir: 'in' | 'out') => {
    if (!when) return null;
    const exact = list.find((p) => ms(p.at) === ms(when));
    if (exact) return ch(exact);
    const same = list.filter((p) => p.direction === dir);
    return ch(dir === 'in' ? same[0] : same[same.length - 1]);
  };
  const channels: PunchChannel[] = [];
  for (const p of list) {
    const c = ch(p);
    if (c && !channels.includes(c)) channels.push(c);
  }
  return { inChannel: pick(firstIn, 'in'), outChannel: pick(lastOut, 'out'), channels };
}

/** The words for a day's channels, for exports and titles: "In: Phone app · Out: Laptop / web". */
export function dayChannelsText(d: Partial<DayChannels> | null | undefined): string {
  if (!d) return '';
  const parts = [d.inChannel ? `In: ${PUNCH_CHANNEL_LABEL[d.inChannel]}` : null, d.outChannel ? `Out: ${PUNCH_CHANNEL_LABEL[d.outChannel]}` : null].filter(Boolean);
  return parts.join(' · ');
}

/**
 * Push sound per phone (4 December 2026). App builds from 0.8.0 ship SampCrew's own notification sound in two new
 * Android channels (a channel's sound cannot change once created); older builds keep the channels they have, because
 * Android does not show a push sent to a channel the app never created.
 */
export const PUSH_SOUND_FROM_VERSION = '0.8.0';
export const PUSH_SOUND_FILE = 'notify.wav';

function versionAtLeast(v: string | null | undefined, min: string): boolean {
  const a = String(v ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const b = min.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

/** The Android channel and the sound a push to this phone uses. */
export function pushSoundFor(appVersion: string | null | undefined, m: { silent: boolean; important: boolean }): { channelId: string; sound: string | null } {
  if (m.silent) return { channelId: 'silent', sound: null };
  if (versionAtLeast(appVersion, PUSH_SOUND_FROM_VERSION)) return { channelId: m.important ? 'crew_important' : 'crew_alerts', sound: PUSH_SOUND_FILE };
  return { channelId: m.important ? 'important' : 'default', sound: 'default' };
}
