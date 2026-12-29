import { z } from 'zod';

/**
 * SampConnect (SampConnect) inside SampCrew (23 December 2026). SampCrew is the source of truth for who people are
 * (name, email, workspace level, whether they still work there); SampConnect owns every message, call, meeting, file,
 * post and the Network. SampCrew provisions each company's SampConnect organization and each login's account through
 * SampConnect's partner API, and opens SampConnect for the signed-in person with a one-minute, one-use launch code.
 * Nothing here ever carries a message.
 */

/** Where a company stands with SampConnect. */
export const SAM_CONNECT_SYNC_STATUSES = ['pending', 'synced', 'attention', 'failed', 'not_configured', 'disabled'] as const;
export type SamConnectSyncStatus = (typeof SAM_CONNECT_SYNC_STATUSES)[number];
export const SAM_CONNECT_SYNC_LABEL: Record<SamConnectSyncStatus, string> = {
  pending: 'Waiting to sync',
  synced: 'In sync',
  attention: 'Some people failed',
  failed: 'Failed',
  not_configured: 'SampConnect is not set up',
  disabled: 'Switched off for this company',
};

/** Where one login stands. */
export const SAM_CONNECT_PERSON_STATUSES = ['synced', 'failed', 'deactivated', 'pending'] as const;
export type SamConnectPersonStatus = (typeof SAM_CONNECT_PERSON_STATUSES)[number];

export type SamConnectLevel = 'super' | 'hr' | 'employee';

/**
 * The chat state for the signed-in person (master prompt v2, section 6.3):
 * - OFF: SampConnect is not set up, not given to this company, or switched off for this person (no launcher).
 * - PENDING: the company's organization or this person's account is still being made (opening it makes it now).
 * - READY: it opens.
 * - FAILED: it could not be made; `message` says why in plain words.
 */
export const SAM_CONNECT_CHAT_STATES = ['OFF', 'PENDING', 'READY', 'FAILED'] as const;
export type SamConnectChatState = (typeof SAM_CONNECT_CHAT_STATES)[number];

/** GET /sam-connect/status: what the signed-in person's browser needs. */
export interface SamConnectStatusView {
  state: SamConnectChatState;
  /** The account SampConnect has for me (my SampCrew name and email), once made. */
  account: { name: string; email: string } | null;
  /** Why it is not READY, in plain words (null when READY). */
  message: string | null;
  /** SampConnect's web origin (the frame and its messages come only from it). */
  origin: string | null;
  /** "Open full SampConnect" is allowed for this company (Console). */
  fullApp: boolean;
  /** SampConnect is set up on this SampCrew at all (the launcher shows, even while PENDING or FAILED). */
  on: boolean;
  /** Kept for older pages: state === 'READY'. */
  ready: boolean;
}

export const samConnectLaunchInput = z
  .object({
    /** embed: the panel inside SampCrew (communication only); tab: "Open full SampConnect", the whole app in its own tab. */
    view: z.enum(['embed', 'tab']).default('embed'),
    /** Open this SampConnect chat (from the frame's sampconnect:conversation message). */
    conversationId: z.string().trim().min(1).max(200).optional(),
    /** Open my direct chat with this colleague (their SampCrew login id), made if there is none. */
    withUserId: z.uuid().optional(),
    /** The same, by the colleague's workspace login (membership) id, as employee records carry it. */
    withMembershipId: z.uuid().optional(),
  })
  .strict()
  .refine((v) => [v.conversationId, v.withUserId, v.withMembershipId].filter(Boolean).length <= 1, { message: 'Send only one of conversationId, withUserId and withMembershipId' });

/** What Console allows one company's people to use in SampConnect (sent to SampConnect as the company's rules). */
export const SAM_CONNECT_FEATURES = ['chat', 'voiceCalls', 'videoCalls', 'meetings', 'fullApp'] as const;
export type SamConnectFeature = (typeof SAM_CONNECT_FEATURES)[number];
export type SamConnectFeatures = Record<SamConnectFeature, boolean>;
export const SAM_CONNECT_FEATURE_LABEL: Record<SamConnectFeature, { name: string; hint: string }> = {
  chat: { name: 'Chat', hint: 'Direct messages, teams and channels with colleagues' },
  voiceCalls: { name: 'Voice calls', hint: 'One-to-one and group voice calls' },
  videoCalls: { name: 'Video calls', hint: 'One-to-one and group video calls, screen sharing' },
  meetings: { name: 'Meetings', hint: 'Schedule meetings, invite colleagues, meeting links' },
  fullApp: { name: 'Open full SampConnect', hint: 'The whole SampConnect app in its own tab' },
};
export const allSamConnectFeatures = (on = true): SamConnectFeatures => ({ chat: on, voiceCalls: on, videoCalls: on, meetings: on, fullApp: on });
const featuresSchema = z.object(Object.fromEntries(SAM_CONNECT_FEATURES.map((f) => [f, z.boolean()])) as Record<SamConnectFeature, z.ZodBoolean>).strict();
/** Fills missing switches with on (a switch nobody set is on). */
export const samConnectFeaturesOf = (v: unknown): SamConnectFeatures => {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<SamConnectFeature, unknown>>;
  return Object.fromEntries(SAM_CONNECT_FEATURES.map((f) => [f, o[f] !== false])) as SamConnectFeatures;
};

/** Console > SampConnect > a company: what its people may use. */
export const samConnectAllowedInput = z.object({ allowed: featuresSchema }).strict();

// ─── Super Workspace: SampConnect off or on per person or team (v2 rule 9) ─────────────────────────────────────────

export interface SamConnectAccessPerson {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  level: SamConnectLevel;
  departmentId: string | null;
  departmentName: string | null;
  /** SampConnect is switched off for this person by the Super Workspace. */
  off: boolean;
  /** Where their SampConnect account stands (null: not made yet). */
  account: SamConnectPersonStatus | null;
}
/** GET /sam-connect/access. No connection options: those are the Console's only. */
export interface SamConnectAccessView {
  people: SamConnectAccessPerson[];
  teams: { id: string; name: string; people: number; off: number }[];
}
export const samConnectAccessInput = z
  .object({
    /** People to switch (their SampCrew logins). */
    membershipIds: z.array(z.uuid()).max(500).optional(),
    /** Or everyone in these departments. */
    departmentIds: z.array(z.uuid()).max(100).optional(),
    off: z.boolean(),
  })
  .strict()
  .refine((v) => (v.membershipIds?.length ?? 0) + (v.departmentIds?.length ?? 0) > 0, { message: 'Choose at least one person or team' });

/**
 * The address to open (passed on unchanged from SampConnect) and the origin it must come from. The one-use code is in
 * the fragment, so no server or log sees it. Valid for one minute.
 */
export interface SamConnectLaunch {
  url: string;
  origin: string;
}

export interface SamConnectPeopleCounts {
  super: number;
  hr: number;
  employee: number;
  total: number;
  synced: number;
  failed: number;
  deactivated: number;
  pending: number;
}

export interface SamConnectCompanyRow {
  tenantId: string;
  name: string;
  slug: string;
  tenantStatus: string;
  syncStatus: SamConnectSyncStatus;
  /** The organization's address name in SampConnect, once made. */
  connectSlug: string | null;
  people: SamConnectPeopleCounts;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  nextAttemptAt: string | null;
  attempts: number;
  /** What Console allows this company's people to use. */
  allowed: SamConnectFeatures;
  /** Console admins in this company's SampConnect as guests (not counted in people). */
  guests: number;
}

export interface SamConnectEventView {
  id: string;
  tenantId: string | null;
  companyName: string | null;
  kind: string;
  ok: boolean;
  detail: string;
  counts: Record<string, number> | null;
  durationMs: number | null;
  at: string;
}

/** Console > SampConnect. Counts and errors only: no conversation, message or file is ever read. */
export interface SamConnectOverview {
  configured: boolean;
  enabled: boolean;
  url: string | null;
  health: { ok: boolean; detail: string; checkedAt: string } | null;
  totals: SamConnectPeopleCounts & {
    companies: number;
    connected: number;
    companiesFailing: number;
  };
  lastSuccessAt: string | null;
  companies: SamConnectCompanyRow[];
  events: SamConnectEventView[];
}

export interface SamConnectPersonRow {
  membershipId: string;
  name: string;
  email: string;
  level: SamConnectLevel;
  status: SamConnectPersonStatus;
  outcome: string | null;
  error: string | null;
  syncedAt: string | null;
}

export const samConnectCompanyInput = z
  .object({
    /** Switch SampConnect off for one company (accounts are deactivated, never deleted) or on again. */
    disabled: z.boolean().optional(),
    /** What the company's people may use (Super Workspace chooses within it). */
    allowed: featuresSchema.optional(),
  })
  .strict();

/** Console > SampConnect: the one Connection code box. */
export const samConnectConnectionInput = z.object({ connectionCode: z.string().trim().min(1).max(4000) }).strict();
/** Console > SampConnect: the global switch. */
export const samConnectSwitchInput = z.object({ enabled: z.boolean() }).strict();
/** The result of saving or testing the connection, in plain words. */
export interface SamConnectConnectionResult {
  ok: boolean;
  detail: string;
  /** SampCrew's web address(es) sent to SampConnect. */
  origins: string[];
  originsSent: boolean;
}

export const samConnectEventsQuery = z.object({
  tenantId: z.uuid().optional(),
  failedOnly: z.enum(['true', 'false']).optional(),
});

// ─── Messages between the SampCrew page and the SampConnect frame (v2 section 5.4) ─────────────────────────────────
// Accepted only when event.origin is SampConnect's origin AND event.source is the frame's own window. Always posted
// to that exact origin, never '*'.

export type SamConnectFrameMessage =
  | { type: 'sampconnect:ready' }
  | { type: 'sampconnect:unread'; count: number }
  | { type: 'sampconnect:notify'; id: string; title: string; body: string; kind: string }
  | { type: 'sampconnect:call'; ringing: true; callId: string; caller: string; media: 'audio' | 'video' }
  | { type: 'sampconnect:call'; ringing: false }
  | { type: 'sampconnect:conversation'; id: string | null };

const shortId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');

/** Checks and cleans one message from the frame (counts capped at 100,000, titles at 120, bodies at 300). Null: ignore it. */
export function readSamConnectFrameMessage(data: unknown): SamConnectFrameMessage | null {
  if (!data || typeof data !== 'object') return null;
  const m = data as Record<string, unknown>;
  switch (m.type) {
    case 'sampconnect:ready':
      return { type: 'sampconnect:ready' };
    case 'sampconnect:unread':
      return Number.isInteger(m.count) && (m.count as number) >= 0 ? { type: 'sampconnect:unread', count: Math.min(m.count as number, 100_000) } : null;
    case 'sampconnect:notify':
      return shortId(m.id) ? { type: 'sampconnect:notify', id: m.id, title: clip(m.title, 120) || 'SampConnect', body: clip(m.body, 300), kind: clip(m.kind, 40) || 'message' } : null;
    case 'sampconnect:call':
      if (m.ringing === false) return { type: 'sampconnect:call', ringing: false };
      return m.ringing === true && shortId(m.callId) ? { type: 'sampconnect:call', ringing: true, callId: m.callId, caller: clip(m.caller, 120), media: m.media === 'video' ? 'video' : 'audio' } : null;
    case 'sampconnect:conversation':
      return m.id === null || shortId(m.id) ? { type: 'sampconnect:conversation', id: (m.id as string | null) ?? null } : null;
    default:
      return null;
  }
}

/** The Web Portal event that opens the SampConnect panel; detail { withUserId?, wide? } opens a colleague's chat. */
export const SAM_CONNECT_OPEN_EVENT = 'sampcrew:open-sam-connect';
export interface SamConnectOpenDetail {
  withUserId?: string;
  /** Or the colleague's workspace login id (employee records carry this one). */
  withMembershipId?: string;
  wide?: boolean;
}
