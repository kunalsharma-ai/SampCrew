import {
  EMPTY_BRAND,
  STUDIO_CAPABILITIES,
  STUDIO_COLOUR_FIELD,
  STUDIO_COLOUR_PARTS,
  STUDIO_CATEGORIES,
  studioBrandingInput,
  studioEvent,
  type StudioBlock,
  type StudioBrand,
  type StudioCapability,
  type StudioCategory,
  type StudioDesignKey,
  type StudioEventDef,
  type StudioLevel,
  type StudioPlatformInput,
  type StudioScope,
  type StudioTemplateStatus,
} from '@crew/contracts';
import type { AppConfig } from '../../platform/config/config';
import type { MongoService as DatabaseService, PlatformTx, TenantTx } from '../../platform/database/mongo.service';
import { loadEntitlements } from '../../platform/entitlements/entitlements.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Doc = Record<string, any>;
export type AnyStudioTx = TenantTx | PlatformTx;

/** Console defaults (Console > Email Studio): what a company and its levels may do before anyone changes it. */
export const DEFAULT_PLATFORM: StudioPlatformInput = {
  enabled: true,
  allowTransfer: { hr: true, employee: true },
  ceilings: {
    hr: [...STUDIO_CAPABILITIES],
    // Kunal's matrix: automation is restricted for the Employee Workspace and nobody below the Super Workspace edits HTML by default.
    employee: STUDIO_CAPABILITIES.filter((c) => c !== 'automation' && c !== 'html'),
  },
  allowBranding: true,
  allowCustomHtml: true,
  disabledCategories: [],
  disabledEvents: [],
  dailyLimit: 0,
};

/** What the Super Workspace hands to the levels below, before it chooses (Kunal: "No by default"). */
export const DEFAULT_DISTRIBUTION = {
  hr: { capabilities: ['view', 'logs'] as StudioCapability[], categories: [...STUDIO_CATEGORIES] as StudioCategory[] },
  employee: { capabilities: ['logs'] as StudioCapability[], categories: [...STUDIO_CATEGORIES] as StudioCategory[] },
};

export interface PlatformStudio extends StudioPlatformInput {
  brand: Partial<StudioBrand>;
}

export interface CompanyOverride {
  access: 'inherit' | 'on' | 'off';
  dailyLimit: number | null;
  allowTransfer: { hr: boolean; employee: boolean } | null;
  allowBranding: boolean | null;
  allowCustomHtml: boolean | null;
  disabledCategories: StudioCategory[] | null;
  note?: string | null;
}

export async function platformStudio(tx: PlatformTx): Promise<PlatformStudio> {
  const row = await tx.collection('platform_email_studio').findOne({ key: 'global' });
  const d = (row?.data ?? {}) as Partial<PlatformStudio>;
  return {
    ...DEFAULT_PLATFORM,
    ...d,
    allowTransfer: { ...DEFAULT_PLATFORM.allowTransfer, ...(d.allowTransfer ?? {}) },
    ceilings: { ...DEFAULT_PLATFORM.ceilings, ...(d.ceilings ?? {}) },
    brand: d.brand ?? {},
  };
}

export async function companyOverride(tx: PlatformTx, tenantId: string): Promise<CompanyOverride> {
  const row = await tx.collection('platform_email_studio').findOne({ key: `company:${tenantId}` });
  return { access: 'inherit', dailyLimit: null, allowTransfer: null, allowBranding: null, allowCustomHtml: null, disabledCategories: null, ...((row?.data ?? {}) as Partial<CompanyOverride>) };
}

/** The Console rules as they apply to one company. */
export interface EffectiveRules {
  on: boolean;
  reason: string | null;
  allowTransfer: { hr: boolean; employee: boolean };
  allowBranding: boolean;
  allowCustomHtml: boolean;
  disabledCategories: Set<StudioCategory>;
  disabledEvents: Set<string>;
  dailyLimit: number;
  ceilings: { hr: StudioCapability[]; employee: StudioCapability[] };
}

/**
 * Whether Email Studio is on for a company, all Console and plan switches considered: Console > Email Studio (whole
 * application, then this company), and the module in the company's plan and Console > Feature management.
 */
export async function effectiveRules(db: DatabaseService, tenantId: string): Promise<EffectiveRules> {
  const { p, o } = await db.platform(async (tx) => ({ p: await platformStudio(tx), o: await companyOverride(tx, tenantId) }));
  const ent = await db.tenant((tx) => loadEntitlements(tx), { tenantId });
  const inPlan = ent.features.has('email_studio');
  const on = o.access === 'off' ? false : o.access === 'on' ? inPlan || ent.blocked.email_studio !== 'platform_off' : p.enabled && inPlan;
  const reason = on
    ? null
    : o.access === 'off'
      ? 'SAMPLEDGE switched Email Studio off for this company.'
      : !p.enabled
        ? 'Email Studio is switched off for every company by SAMPLEDGE.'
        : ent.blocked.email_studio === 'platform_off'
          ? 'Email Studio is not released yet (Console > Feature management).'
          : 'Your plan does not include Email Studio.';
  return {
    on,
    reason,
    allowTransfer: o.allowTransfer ?? p.allowTransfer,
    allowBranding: o.allowBranding ?? p.allowBranding,
    allowCustomHtml: o.allowCustomHtml ?? p.allowCustomHtml,
    disabledCategories: new Set(o.disabledCategories ?? p.disabledCategories),
    disabledEvents: new Set(p.disabledEvents),
    dailyLimit: o.dailyLimit ?? p.dailyLimit,
    ceilings: p.ceilings,
  };
}

/** A short cache of the Console rules per company for the mailer (it sends many emails a minute). */
const RULE_CACHE = new Map<string, { at: number; rules: EffectiveRules }>();
export async function cachedRules(db: DatabaseService, tenantId: string): Promise<EffectiveRules> {
  const hit = RULE_CACHE.get(tenantId);
  if (hit && Date.now() - hit.at < 15_000) return hit.rules;
  const rules = await effectiveRules(db, tenantId);
  RULE_CACHE.set(tenantId, { at: Date.now(), rules });
  return rules;
}
export const forgetRules = (tenantId?: string) => (tenantId ? RULE_CACHE.delete(tenantId) : RULE_CACHE.clear());

export interface CompanySettings {
  distribution: typeof DEFAULT_DISTRIBUTION;
  approvalRequired: boolean;
  tracking: boolean;
  toggles: Record<string, 'on' | 'off'>;
  hrToggles: Record<string, Record<string, 'on' | 'off'>>;
  senders: Partial<Record<StudioLevel, { fromName: string; replyTo: string; signature: string }>>;
  row: Doc | undefined;
}

export async function companySettings(tx: AnyStudioTx, tenantId?: string): Promise<CompanySettings> {
  const row = await tx.collection('email_studio_settings').findOne(tenantId ? { tenant_id: tenantId } : {});
  const dist = (row?.distribution ?? {}) as Partial<typeof DEFAULT_DISTRIBUTION>;
  return {
    distribution: { hr: dist.hr ?? DEFAULT_DISTRIBUTION.hr, employee: dist.employee ?? DEFAULT_DISTRIBUTION.employee },
    approvalRequired: Boolean(row?.approval_required),
    tracking: Boolean(row?.tracking),
    toggles: (row?.toggles ?? {}) as Record<string, 'on' | 'off'>,
    hrToggles: (row?.hr_toggles ?? {}) as Record<string, Record<string, 'on' | 'off'>>,
    senders: (row?.senders ?? {}) as CompanySettings['senders'],
    row,
  };
}

/**
 * Whether an activity's email goes out (security emails always do). `asked`: true when something already decided to
 * send it (the module that raised it, an automation rule, Email Studio's own trigger): then only an explicit "off"
 * stops it. 'forced': a notice the module does not email, sent only because someone switched it on. Left out: the
 * library's own answer, from the defaults.
 */
export function eventSending(
  e: StudioEventDef,
  rules: Pick<EffectiveRules, 'disabledCategories' | 'disabledEvents'>,
  s: Pick<CompanySettings, 'toggles' | 'hrToggles'>,
  hrGroup: string | null,
  asked?: boolean | 'forced',
): { on: boolean; blockedBy: string | null } {
  if (e.security) return { on: true, blockedBy: null };
  if (rules.disabledEvents.has(e.key) || rules.disabledCategories.has(e.category)) return { on: false, blockedBy: 'Switched off by SAMPLEDGE (Console)' };
  const company = s.toggles[e.key];
  if (company === 'off') return { on: false, blockedBy: 'Switched off by the Super Workspace' };
  const hr = hrGroup ? s.hrToggles[hrGroup]?.[e.key] : undefined;
  if (hr === 'off') return { on: false, blockedBy: 'Switched off by the HR Workspace' };
  if (company === 'on' || hr === 'on') return { on: true, blockedBy: null };
  if (asked === true) return { on: true, blockedBy: null };
  if (asked === 'forced') return { on: false, blockedBy: 'Not switched on for this person’s HR Workspace' };
  const sendsItself = Boolean(e.source.audit?.length || e.source.punch || e.source.daily);
  const fromModule = Boolean(e.source.mail?.length || e.source.notice?.length);
  if (fromModule) return { on: true, blockedBy: null };
  if (sendsItself) return e.defaultOn ? { on: true, blockedBy: null } : { on: false, blockedBy: 'Off until you switch it on' };
  return { on: false, blockedBy: 'No automatic trigger: use it in an automation rule' };
}

// ---------------------------------------------------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------------------------------------------------

export interface ResolvedTemplate {
  id: string;
  scope: StudioScope;
  ownerId: string | null;
  eventKey: string | null;
  category: StudioCategory;
  name: string;
  subject: string;
  preheader: string;
  design: StudioDesignKey;
  useBrandColours: boolean;
  blocks: StudioBlock[];
  html: string | null;
  status: StudioTemplateStatus;
  version: number;
  row: Doc | null;
}

export const systemId = (eventKey: string) => `system:${eventKey}`;
export const consoleId = (id: string) => `console:${id}`;

export function builtIn(e: StudioEventDef): ResolvedTemplate {
  return {
    id: systemId(e.key),
    scope: 'system',
    ownerId: null,
    eventKey: e.key,
    category: e.category,
    name: e.name,
    subject: e.subject,
    preheader: e.preheader,
    design: e.design,
    useBrandColours: false,
    blocks: e.blocks as StudioBlock[],
    html: null,
    status: 'active',
    version: 0,
    row: null,
  };
}

export function fromRow(r: Doc, scope: StudioScope): ResolvedTemplate {
  return {
    id: scope === 'console' ? consoleId(r.id as string) : (r.id as string),
    scope,
    ownerId: (r.owner_id as string | null) ?? null,
    eventKey: (r.event_key as string | null) ?? null,
    category: r.category as StudioCategory,
    name: r.name as string,
    subject: r.subject as string,
    preheader: (r.preheader as string) ?? '',
    design: r.design as StudioDesignKey,
    useBrandColours: Boolean(r.use_brand_colours),
    blocks: (r.blocks ?? []) as StudioBlock[],
    html: (r.html as string | null) ?? null,
    status: r.status as StudioTemplateStatus,
    version: (r.version as number) ?? 1,
    row: r,
  };
}

/** The Console default for a library email, else the built-in one. */
export async function baseTemplate(tx: AnyStudioTx, e: StudioEventDef): Promise<ResolvedTemplate> {
  const c = await tx.collection('platform_email_templates').findOne({ event_key: e.key, status: 'active' });
  return c ? fromRow(c, 'console') : builtIn(e);
}

/**
 * The template an email uses for its recipient: their own (personal), their HR Workspace's, the company's, the
 * Console default, the built-in one. A template that is only a draft is skipped. A company template switched off
 * means "SampCrew's plain design" (null).
 */
export async function templateForSend(tx: PlatformTx, tenantId: string, e: StudioEventDef, who: { recipientMembershipId: string | null; hrGroup: string | null }): Promise<ResolvedTemplate | null> {
  const rows = await tx.collection('email_studio_templates').find({ tenant_id: tenantId, event_key: e.key });
  const personal = who.recipientMembershipId ? rows.find((r) => r.scope === 'personal' && r.owner_id === who.recipientMembershipId && r.status === 'active') : undefined;
  if (personal) return fromRow(personal, 'personal');
  const hr = who.hrGroup ? rows.find((r) => r.scope === 'hr' && r.owner_id === who.hrGroup && r.status === 'active') : undefined;
  if (hr) return fromRow(hr, 'hr');
  const company = rows.find((r) => r.scope === 'company');
  if (company?.status === 'active') return fromRow(company, 'company');
  if (company?.status === 'inactive') return null;
  return baseTemplate(tx, e);
}

/** A template by id: a company row, a Console row (console:<id>) or a built-in one (system:<event>). */
export async function templateById(tx: AnyStudioTx, tenantId: string | null, id: string): Promise<ResolvedTemplate | null> {
  if (id.startsWith('system:')) {
    const e = studioEvent(id.slice(7));
    return e ? builtIn(e) : null;
  }
  if (id.startsWith('console:')) {
    const r = await tx.collection('platform_email_templates').findOne({ id: id.slice(8) });
    return r ? fromRow(r, 'console') : null;
  }
  if (id.startsWith('event:')) {
    const e = studioEvent(id.slice(6));
    if (!e) return null;
    const company = tenantId ? await tx.collection('email_studio_templates').findOne({ tenant_id: tenantId, event_key: e.key, scope: 'company' }) : undefined;
    return company && company.status === 'active' ? fromRow(company, 'company') : baseTemplate(tx, e);
  }
  const r = await tx.collection('email_studio_templates').findOne(tenantId ? { tenant_id: tenantId, id } : { id });
  return r ? fromRow(r, r.scope as StudioScope) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Branding
// ---------------------------------------------------------------------------------------------------------------------

export function assetUrl(config: Pick<AppConfig, 'API_PUBLIC_URL'>, token: string | null | undefined): string | null {
  return token ? `${config.API_PUBLIC_URL.replace(/\/+$/, '')}/api/v1/email-links/asset/${token}` : null;
}
export const artBaseUrl = (config: Pick<AppConfig, 'API_PUBLIC_URL'>) => `${config.API_PUBLIC_URL.replace(/\/+$/, '')}/api/v1/email-links/art`;

/** The saved branding form of a scope, with every field present. */
export function brandingForm(data: unknown) {
  const parsed = studioBrandingInput.safeParse(data ?? {});
  return parsed.success ? parsed.data : studioBrandingInput.parse({});
}

/**
 * The branding an email uses: the HR Workspace's own when it may have one and saved it, else the company's. Picture
 * ids become public links. Company name falls back to the company's name in SampCrew.
 */
export async function brandFor(tx: AnyStudioTx, config: Pick<AppConfig, 'API_PUBLIC_URL'>, tenantId: string, hrGroup: string | null, allowHr: boolean): Promise<StudioBrand> {
  const rows = await tx.collection('email_studio_branding').find({ tenant_id: tenantId });
  const company = rows.find((r) => r.scope === 'company');
  const own = allowHr && hrGroup ? rows.find((r) => r.scope === 'hr' && r.owner_id === hrGroup) : undefined;
  const form = brandingForm({ ...((company?.data ?? {}) as object), ...Object.fromEntries(Object.entries((own?.data ?? {}) as Record<string, unknown>).filter(([, v]) => v !== '' && v != null)) });
  const ids = [form.logoAssetId, form.headerAssetId, form.bannerAssetId, form.footerAssetId, form.letterheadAssetId, form.signatureAssetId].filter(Boolean) as string[];
  const assets = ids.length ? await tx.collection('email_studio_assets').find({ tenant_id: tenantId, id: { $in: ids } }, { projection: { id: 1, public_token: 1 } }) : [];
  const url = (id: string | null) => (id ? assetUrl(config, assets.find((a) => a.id === id)?.public_token as string | undefined) : null);
  const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1 } });
  return {
    ...EMPTY_BRAND,
    companyName: form.companyName || ((tenant?.name as string | undefined) ?? ''),
    tagline: form.tagline,
    website: form.website,
    email: form.email,
    phone: form.phone,
    address: form.address,
    registration: form.registration,
    primary: form.primary,
    secondary: form.secondary,
    font: form.font,
    logoUrl: url(form.logoAssetId),
    logoWidth: form.logoWidth,
    logoAlign: form.logoAlign,
    headerMode: form.headerMode,
    headerUrl: url(form.headerAssetId),
    letterheadUrl: url(form.letterheadAssetId),
    bannerUrl: url(form.bannerAssetId),
    footerUrl: url(form.footerAssetId),
    signatureUrl: url(form.signatureAssetId),
    signatureText: form.signatureText,
    footerText: form.footerText,
    disclaimer: form.disclaimer,
    colours: Object.fromEntries(STUDIO_COLOUR_PARTS.map((k) => [k, form[STUDIO_COLOUR_FIELD[k]]])),
    socials: form.socials,
  };
}

/** SAMPLEDGE's branding for emails sent outside any company (password resets, new company owners). */
export function consoleBrand(p: PlatformStudio): StudioBrand {
  return { ...EMPTY_BRAND, companyName: 'SampCrew', tagline: 'by SAMPLEDGE', ...p.brand };
}
