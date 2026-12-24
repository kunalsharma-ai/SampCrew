import type { StudioAudience, StudioCategory, StudioDesignKey } from './catalog';
import type { StudioBlock, StudioBrand, StudioCapability, StudioLevel, StudioRecipient } from './schemas';

/** What the person looking may do in Email Studio, worked out from Console, plan, Super Workspace and level. */
export interface StudioAccessView {
  available: boolean;
  /** Why not, in plain words, when it is not available. */
  reason: string | null;
  level: StudioLevel;
  capabilities: StudioCapability[];
  categories: StudioCategory[];
  /** HR Workspace the person works for (their templates and logs), when at HR level. */
  hrWorkspaceIds: string[];
  canDistribute: boolean;
  allowTransfer: { hr: boolean; employee: boolean };
  allowBranding: boolean;
  allowCustomHtml: boolean;
  approvalRequired: boolean;
  tracking: boolean;
}

export type StudioTemplateStatus = 'draft' | 'active' | 'inactive' | 'pending_approval' | 'rejected';
export type StudioScope = 'system' | 'console' | 'company' | 'hr' | 'personal';

export interface StudioTemplateSummary {
  id: string;
  eventKey: string | null;
  category: StudioCategory;
  name: string;
  subject: string;
  design: StudioDesignKey;
  scope: StudioScope;
  /** The HR Workspace (hr scope) or person (personal scope) it belongs to. */
  ownerId: string | null;
  ownerName: string | null;
  status: StudioTemplateStatus;
  isSystem: boolean;
  version: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface StudioLibraryEvent {
  key: string;
  category: StudioCategory;
  name: string;
  audience: StudioAudience;
  security: boolean;
  essential: boolean;
  trigger: string;
  hasTrigger: boolean;
  studioSends: boolean;
  /** default: as SampCrew decides (module emails go, Email Studio emails as defaultOn); on / off: set here. */
  toggle: 'default' | 'on' | 'off';
  /** Whether an email goes out for it now, all switches considered. */
  sending: boolean;
  /** Why not, when it does not. */
  blockedBy: string | null;
  /** The template in use for the person looking (their scope first). */
  template: StudioTemplateSummary;
  /** Other templates for the same activity (HR Workspace copies, drafts). */
  copies: StudioTemplateSummary[];
  sent30d: number;
  failed30d: number;
}

export interface StudioLibraryView {
  access: StudioAccessView;
  events: StudioLibraryEvent[];
  custom: StudioTemplateSummary[];
  pendingApprovals: number;
}

export interface StudioTemplateDetail extends StudioTemplateSummary {
  preheader: string;
  useBrandColours: boolean;
  blocks: StudioBlock[];
  html: string | null;
  sourceId: string | null;
  approvalNote: string | null;
  /** The pending change waiting for approval, when there is one. */
  pending: {
    name: string;
    subject: string;
    preheader: string;
    design: StudioDesignKey;
    useBrandColours: boolean;
    blocks: StudioBlock[];
    html: string | null;
    submitted: boolean;
    submittedBy: string | null;
    submittedAt: string;
  } | null;
  /** Whether saving with "activate" goes to the Super Workspace for approval first. */
  needsApproval: boolean;
  canHtml: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canActivate: boolean;
  versions: { version: number; at: string; by: string | null; note: string | null }[];
}

export interface StudioBrandingView {
  brand: StudioBrand;
  /** The saved form values, asset ids included. */
  input: Record<string, unknown>;
  assets: { id: string; kind: string; name: string; url: string; size: number; createdAt: string }[];
  inherited: boolean;
  canEdit: boolean;
  scope: 'company' | 'hr';
}

export interface StudioRuleView {
  id: string;
  name: string;
  eventKey: string;
  eventName: string;
  enabled: boolean;
  sender: 'super' | 'hr';
  recipients: StudioRecipient[];
  emails: string[];
  templateRef: string;
  templateName: string;
  conditions: { field: string; op: string; value: string }[];
  delayMinutes: number;
  repeatEveryHours: number;
  repeatTimes: number;
  scope: 'company' | 'hr';
  ownerId: string | null;
  stats: { fired: number; sent: number; failed: number; lastAt: string | null };
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface StudioLogRow {
  id: string;
  at: string;
  sentAt: string | null;
  to: string;
  subject: string;
  status: string;
  error: string | null;
  eventKey: string | null;
  eventName: string | null;
  category: string | null;
  template: string;
  ruleId: string | null;
  senderLevel: string | null;
  via: string | null;
  from: string | null;
  openedAt: string | null;
  opens: number;
  clickedAt: string | null;
  clicks: number;
  company?: string | null;
}

export interface StudioAnalyticsView {
  totals: { total: number; sent: number; failed: number; bounced: number; skipped: number; queued: number; opened: number; clicked: number; deliveryRate: number; openRate: number | null };
  byDay: { date: string; sent: number; failed: number }[];
  byCategory: { category: string; label: string; sent: number; failed: number }[];
  byTemplate: { eventKey: string; name: string; sent: number; failed: number; opened: number }[];
  byWorkspace: { id: string; name: string; sent: number; failed: number }[];
  rules: { id: string; name: string; fired: number; sent: number; failed: number }[];
  trackingOn: boolean;
}

export interface StudioSenderView {
  level: StudioLevel;
  fromName: string;
  replyTo: string;
  signature: string;
  /** The address emails actually go out from (Mail setup), read-only here. */
  sendingAddress: string | null;
  route: string;
  domain: { name: string; spf: string; dkim: string; dmarc: string; checkedAt: string | null; notes: string[] } | null;
}
