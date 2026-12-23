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
}

export const samConnectLaunchInput = z
  .object({
    /** embed: shown inside SampCrew; tab: the full app in its own browser tab. */
    view: z.enum(['embed', 'tab']).default('embed'),
  })
  .strict();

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
    disabled: z.boolean(),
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
