/**
 * Mobile app users in the Super Workspace (Kunal, 4 December 2026: "proper visibility in super workspace about our
 * mobile user like how many are currently using when they last login and all ... and other required details too").
 *
 * One row per phone or tablet that signed in to the app. "Using now" means the app is open on the phone: an open app
 * keeps a live connection to the server and stamps the device every 25 seconds, so a device seen in the last two
 * minutes is in use. The other states count back from the last time the app was seen.
 */

export const MOBILE_USER_STATES = ['now', 'today', 'week', 'inactive', 'signed_out'] as const;
export type MobileUserState = (typeof MOBILE_USER_STATES)[number];

export const MOBILE_USER_STATE_LABEL: Record<MobileUserState, string> = {
  now: 'Using now',
  today: 'Active today',
  week: 'Active this week',
  inactive: 'Inactive (over 7 days)',
  signed_out: 'Signed out',
};

/** A device seen within this long is "Using now" (the open app stamps it every 25 seconds). */
export const USING_NOW_MS = 2 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The state of one device, from when it was last seen and whether it is still signed in. */
export function mobileUserState(d: { lastSeenAt: string | Date | null; revokedAt: string | Date | null }, now = Date.now()): MobileUserState {
  if (d.revokedAt) return 'signed_out';
  const seen = d.lastSeenAt ? new Date(d.lastSeenAt).getTime() : 0;
  const ago = now - seen;
  if (ago <= USING_NOW_MS) return 'now';
  if (ago <= DAY_MS) return 'today';
  if (ago <= 7 * DAY_MS) return 'week';
  return 'inactive';
}

/** Compares app versions like 0.10.2 and 0.8.0 part by part (missing parts count as 0). */
export function compareAppVersions(a: string | null | undefined, b: string | null | undefined): number {
  const pa = String(a ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = String(b ?? '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

export interface MobileUserRow {
  deviceId: string;
  membershipId: string;
  name: string | null;
  email: string | null;
  employeeCode: string | null;
  department: string | null;
  platform: 'ios' | 'android' | 'web';
  model: string | null;
  osVersion: string | null;
  appVersion: string;
  /** Older than the newest app version seen in the company. */
  outdated: boolean;
  pushEnabled: boolean;
  state: MobileUserState;
  /** When the app was last open on this device. */
  lastSeenAt: string | null;
  /** When the person signed in on this device (the start of its sign-in). */
  signedInAt: string | null;
  /** When the app last sent check-ins or other offline work. */
  lastSyncAt: string | null;
  /** When this device first registered. */
  registeredAt: string;
  revokedAt: string | null;
  /** The person's last check-in or check-out made from a phone. */
  lastPhonePunchAt: string | null;
}

export interface MobileUsersSummary {
  usingNow: number;
  activeToday: number;
  activeWeek: number;
  inactive: number;
  /** Devices still signed in. */
  signedInDevices: number;
  /** People with the app signed in on at least one device. */
  people: number;
  /** Active people in the company (memberships). */
  employees: number;
  /** Active people who have never signed in to the app, or have no device signed in now. */
  notOnApp: number;
  android: number;
  ios: number;
  pushOn: number;
  pushOff: number;
  latestVersion: string | null;
  outdated: number;
}

export interface MobileUsersView {
  asOf: string;
  summary: MobileUsersSummary;
  versions: { version: string; devices: number }[];
  rows: MobileUserRow[];
  /** Active people without the app (name and email), so HR can remind them. */
  notOnApp: { membershipId: string; name: string | null; email: string | null }[];
}
