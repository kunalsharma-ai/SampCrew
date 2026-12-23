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

/** What the signed-in person's browser needs: is SampConnect on for this company, and where it is. */
export interface SamConnectStatusView {
  /** SampConnect is set up in the Console and not switched off for this company. */
  on: boolean;
  /** This company's organization exists and this person's account is made: the icon opens it. */
  ready: boolean;
  /** SampConnect's address (the frame and the unread messages come from it). */
  origin: string | null;
  /** Why it cannot open yet, in plain words. */
  reason: string | null;
  /** SampCrew Chat only shows old conversations: new ones happen in SampConnect. */
  chatReadOnly: boolean;
  /** "Open full SampConnect" is allowed for me (Console, company and level). */
  fullApp: boolean;
}

export const samConnectLaunchInput = z
  .object({
    /**
     * embed: the workplace view inside SampCrew (the organization only: no personal Network, friends, games or social);
     * tab: "Open full SampConnect", the whole app in its own browser tab.
     */
    view: z.enum(['embed', 'tab']).default('embed'),
    /** workplace (the default for embed) or full (the default for tab). The phone app opens the workplace view in a browser tab. */
    mode: z.enum(['workplace', 'full']).optional(),
  })
  .strict();

// ─── Workplace mode (one SampConnect account, two views) ──────────────────────────────────────────────────────────────

/** What a company's people may use in SampConnect. Console allows, Super Workspace chooses within it, per level. */
export const SAM_CONNECT_FEATURES = ['chat', 'voiceCalls', 'videoCalls', 'meetings', 'fullApp'] as const;
export type SamConnectFeature = (typeof SAM_CONNECT_FEATURES)[number];
export type SamConnectFeatures = Record<SamConnectFeature, boolean>;
export const SAM_CONNECT_FEATURE_LABEL: Record<SamConnectFeature, { name: string; hint: string }> = {
  chat: { name: 'Workplace chat', hint: 'Direct messages, groups and channels with colleagues' },
  voiceCalls: { name: 'Voice calls', hint: 'One-to-one and group voice calls' },
  videoCalls: { name: 'Video calls', hint: 'One-to-one and group video calls, screen sharing' },
  meetings: { name: 'Meetings', hint: 'Schedule meetings, invite colleagues, meeting links' },
  fullApp: { name: 'Open full SampConnect', hint: 'The whole SampConnect app with personal contacts, Network and games, in its own tab' },
};
export const allSamConnectFeatures = (on = true): SamConnectFeatures => ({ chat: on, voiceCalls: on, videoCalls: on, meetings: on, fullApp: on });
const featuresSchema = z.object(Object.fromEntries(SAM_CONNECT_FEATURES.map((f) => [f, z.boolean()])) as Record<SamConnectFeature, z.ZodBoolean>).strict();
/** Fills missing switches with on (a switch nobody set is on). */
export const samConnectFeaturesOf = (v: unknown): SamConnectFeatures => {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<SamConnectFeature, unknown>>;
  return Object.fromEntries(SAM_CONNECT_FEATURES.map((f) => [f, o[f] !== false])) as SamConnectFeatures;
};
export const andSamConnectFeatures = (...all: SamConnectFeatures[]): SamConnectFeatures =>
  Object.fromEntries(SAM_CONNECT_FEATURES.map((f) => [f, all.every((x) => x[f])])) as SamConnectFeatures;

/**
 * Which SampConnect notices SampCrew shows (banners, sounds, desktop notices, the button's count). Only workplace
 * activity from verified colleagues ever reaches SampCrew; these narrow it further.
 * - direct / group: a message in a direct chat / a group or channel.
 * - manager / hr / super: a message from your reporting manager, an HR Workspace member or HR manager, a Super Workspace
 *   member. These still notify when direct or group notices are off.
 * - voice_call / video_call / meetings: calls ringing, meeting invitations and changes.
 * - desktop: a browser notice when SampCrew is in the background; sound: a short chime; preview: the message text.
 */
export const SAM_CONNECT_NOTIFY_KEYS = ['direct', 'group', 'manager', 'hr', 'super', 'voice_call', 'video_call', 'meetings', 'desktop', 'sound', 'preview'] as const;
export type SamConnectNotifyKey = (typeof SAM_CONNECT_NOTIFY_KEYS)[number];
export const SAM_CONNECT_NOTIFY_LABEL: Record<SamConnectNotifyKey, { name: string; hint: string; group: 'what' | 'how' }> = {
  direct: { name: 'Direct messages', hint: 'A colleague writes to you one to one', group: 'what' },
  group: { name: 'Group and channel messages', hint: 'A message in a workplace group or channel you are in', group: 'what' },
  manager: { name: 'My reporting manager', hint: 'Always tell me when my manager writes, even with the two above off', group: 'what' },
  hr: { name: 'HR', hint: 'Messages from HR Workspace and your HR manager', group: 'what' },
  super: { name: 'Super Workspace', hint: 'Messages from the people who run the company in SampCrew', group: 'what' },
  voice_call: { name: 'Voice calls', hint: 'A colleague is calling you', group: 'what' },
  video_call: { name: 'Video calls', hint: 'A colleague is video calling you', group: 'what' },
  meetings: { name: 'Meetings', hint: 'Invitations, changes and meetings starting soon', group: 'what' },
  desktop: { name: 'Desktop notices', hint: 'A notice from your browser when SampCrew is in the background', group: 'how' },
  sound: { name: 'Sound', hint: 'A short chime for a new message or call', group: 'how' },
  preview: { name: 'Message preview', hint: 'Show the start of the message, not only who sent it', group: 'how' },
};
/** choice: each person decides (on until they turn it off); always: on for everyone; off: never shown in SampCrew. */
export const SAM_CONNECT_NOTIFY_RULES = ['choice', 'always', 'off'] as const;
export type SamConnectNotifyRule = (typeof SAM_CONNECT_NOTIFY_RULES)[number];
export type SamConnectNotifyRules = Record<SamConnectNotifyKey, SamConnectNotifyRule>;
export const samConnectNotifyRulesOf = (v: unknown): SamConnectNotifyRules => {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<SamConnectNotifyKey, unknown>>;
  return Object.fromEntries(
    SAM_CONNECT_NOTIFY_KEYS.map((k) => [k, (SAM_CONNECT_NOTIFY_RULES as readonly unknown[]).includes(o[k]) ? o[k] : 'choice']),
  ) as SamConnectNotifyRules;
};
/** What one person gets: the rule, or their own choice where the rule leaves it to them (on by default). */
export const samConnectNotifyEffective = (rules: SamConnectNotifyRules, prefs: unknown): Record<SamConnectNotifyKey, boolean> => {
  const p = (prefs && typeof prefs === 'object' ? prefs : {}) as Partial<Record<SamConnectNotifyKey, unknown>>;
  return Object.fromEntries(SAM_CONNECT_NOTIFY_KEYS.map((k) => [k, rules[k] === 'always' ? true : rules[k] === 'off' ? false : p[k] !== false])) as Record<SamConnectNotifyKey, boolean>;
};

/** Super Workspace > Settings > Integrations > SampConnect: what the company uses and which notices SampCrew shows. */
export interface SamConnectSettingsView {
  /** What Console allows this company (Super Workspace cannot go beyond it). */
  allowed: SamConnectFeatures;
  /** The company's own choice (within allowed). */
  company: SamConnectFeatures;
  /** HR and Employee Workspace (within the company's choice); Super Workspace gets the company's choice. */
  levels: { hr: SamConnectFeatures; employee: SamConnectFeatures };
  notify: SamConnectNotifyRules;
}
export const samConnectSettingsInput = z
  .object({
    company: featuresSchema,
    levels: z.object({ hr: featuresSchema, employee: featuresSchema }).strict(),
    notify: z.object(Object.fromEntries(SAM_CONNECT_NOTIFY_KEYS.map((k) => [k, z.enum(SAM_CONNECT_NOTIFY_RULES)])) as Record<SamConnectNotifyKey, z.ZodEnum<{ choice: 'choice'; always: 'always'; off: 'off' }>>).strict(),
  })
  .strict();

/** My settings > SampConnect notices. */
export interface SamConnectMyNoticesView {
  rules: SamConnectNotifyRules;
  /** What I get now (rule or my choice). */
  effective: Record<SamConnectNotifyKey, boolean>;
  /** What I may use (company, level and Console together). */
  features: SamConnectFeatures;
}
export const samConnectMyNoticesInput = z
  .object({ prefs: z.object(Object.fromEntries(SAM_CONNECT_NOTIFY_KEYS.map((k) => [k, z.boolean()])) as Record<SamConnectNotifyKey, z.ZodBoolean>).partial().strict() })
  .strict();

/** Console > SampConnect > a company: what its people may use (Super Workspace chooses within it). */
export const samConnectAllowedInput = z.object({ allowed: featuresSchema }).strict();

/** Who a SampConnect sender is to me, checked against SampCrew's live records (never by name or email). */
export type SamConnectRelation = 'manager' | 'hr' | 'super' | 'colleague';
export const SAM_CONNECT_RELATION_LABEL: Record<SamConnectRelation, string> = {
  manager: 'Your manager',
  hr: 'HR',
  super: 'Super Workspace',
  colleague: 'Colleague',
};

export interface SamConnectActivityChat {
  conversationId: string;
  kind: 'direct' | 'group' | 'channel';
  name: string | null;
  unread: number;
  mentioned: boolean;
  sender: { name: string; relation: SamConnectRelation };
  messageId: string;
  at: string;
  /** Only when previews are on. */
  preview: string | null;
}
export interface SamConnectActivityCall {
  callId: string;
  media: 'audio' | 'video';
  caller: { name: string; relation: SamConnectRelation };
  startedAt: string;
}
export interface SamConnectActivityMeeting {
  meetingId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  organizer: { name: string; relation: SamConnectRelation };
  response: 'pending' | 'accepted' | 'tentative' | 'declined';
  status: 'scheduled' | 'cancelled';
  changedAt: string;
}
/**
 * GET /sam-connect/activity: SampConnect workplace notices for the signed-in person. SampConnect sends only activity from
 * people SampCrew linked; SampCrew checks each sender again against its own live records (still employed and active in
 * this company) and applies the company's rules and the person's choices. Nothing of it is stored in SampCrew.
 */
export interface SamConnectActivityView {
  on: boolean;
  /** Unread messages that pass the rules (the button's count). */
  unread: number;
  chats: SamConnectActivityChat[];
  calls: SamConnectActivityCall[];
  meetings: SamConnectActivityMeeting[];
  deliver: { desktop: boolean; sound: boolean; preview: boolean };
  features: SamConnectFeatures;
  at: string;
}

/** The address to open. The one-use code is in the fragment, so no server or log sees it. Valid for one minute. */
export interface SamConnectLaunch {
  url: string;
  expiresAt: string;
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

export const samConnectEventsQuery = z.object({
  tenantId: z.uuid().optional(),
  failedOnly: z.enum(['true', 'false']).optional(),
});

/** The message SampConnect posts to the page that shows it (only to SampCrew's own address). */
export interface SamConnectUnreadMessage {
  type: 'sampconnect:unread';
  count: number;
}
export const isSamConnectUnread = (m: unknown): m is SamConnectUnreadMessage =>
  !!m && typeof m === 'object' && (m as { type?: unknown }).type === 'sampconnect:unread' && Number.isInteger((m as { count?: unknown }).count);

/** SampConnect says a call is ringing (or stopped ringing): SampCrew brings its SampConnect panel into view. */
export type SamConnectCallMessage = { type: 'sampconnect:call'; ringing: true; callId: string; caller: string; media: 'audio' | 'video' } | { type: 'sampconnect:call'; ringing: false };
export const isSamConnectCall = (m: unknown): m is SamConnectCallMessage =>
  !!m && typeof m === 'object' && (m as { type?: unknown }).type === 'sampconnect:call' && typeof (m as { ringing?: unknown }).ringing === 'boolean';

/** The Web Portal event that opens the SampConnect panel (from the old chat pages' "Open SampConnect" buttons). */
export const SAM_CONNECT_OPEN_EVENT = 'sampcrew:open-sam-connect';
