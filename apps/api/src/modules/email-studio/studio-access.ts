import { STUDIO_CAPABILITIES, STUDIO_CATEGORIES, type StudioAccessView, type StudioCapability, type StudioCategory, type StudioLevel } from '@crew/contracts';
import { requestContext } from '../../platform/context/request-context';
import type { MongoService as DatabaseService, TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { isSuperWorkspace } from '../communication/identity';
import { hrGroupsOf } from '../workspace-control/hand-over';
import { companySettings, effectiveRules, type EffectiveRules } from './studio-core';

export interface StudioActor {
  membershipId: string;
  label: string;
  level: StudioLevel;
  /** HR Workspaces the person works for ('central' for the company-wide HR team). */
  hrGroups: string[];
  caps: Set<StudioCapability>;
  categories: Set<StudioCategory>;
  rules: EffectiveRules;
  approvalRequired: boolean;
  tracking: boolean;
  view: StudioAccessView;
}

/**
 * What the person may do in Email Studio, top down (Kunal's permission matrix):
 *  - Console: Email Studio on for the company (Console switch, plan, Feature management), the ceiling of each level, and
 *    whether the Super Workspace may hand anything to the HR and Employee Workspaces at all;
 *  - Super Workspace: everything; it hands capabilities and categories to the HR and Employee Workspaces;
 *  - HR Workspace / Employee Workspace: what was handed to them, never above the Console ceiling.
 * Every service method checks this on the server; the screens only show what it allows.
 */
export async function studioActor(db: DatabaseService, tx: TenantTx): Promise<StudioActor> {
  const a = requestContext.tenantActor();
  const rules = await effectiveRules(db, tx.tenantId);
  const s = await companySettings(tx);
  const superWs = await isSuperWorkspace(tx, a.membershipId);
  const hrGroups = superWs ? [] : await hrGroupsOf(tx, a.membershipId);
  const level: StudioLevel = superWs ? 'super' : hrGroups.length ? 'hr' : 'employee';
  let caps: StudioCapability[];
  let categories: StudioCategory[];
  if (level === 'super') {
    caps = [...STUDIO_CAPABILITIES].filter((c) => c !== 'html' || rules.allowCustomHtml).filter((c) => c !== 'branding' || rules.allowBranding || true);
    categories = [...STUDIO_CATEGORIES];
  } else {
    const given = level === 'hr' ? s.distribution.hr : s.distribution.employee;
    const transfer = level === 'hr' ? rules.allowTransfer.hr : rules.allowTransfer.employee;
    const ceiling = new Set(level === 'hr' ? rules.ceilings.hr : rules.ceilings.employee);
    // Without the Console's leave to hand Email Studio down, a level keeps only its own delivery log.
    caps = (transfer ? given.capabilities : given.capabilities.filter((c) => c === 'logs')).filter((c) => ceiling.has(c) || c === 'logs');
    if (!rules.allowBranding) caps = caps.filter((c) => c !== 'branding');
    if (!rules.allowCustomHtml) caps = caps.filter((c) => c !== 'html');
    categories = given.categories.filter((c) => !rules.disabledCategories.has(c));
  }
  if (caps.some((c) => c !== 'view' && c !== 'logs') && !caps.includes('view')) caps.push('view');
  const view: StudioAccessView = {
    available: rules.on,
    reason: rules.reason,
    level,
    capabilities: caps,
    categories,
    hrWorkspaceIds: hrGroups,
    canDistribute: level === 'super' && (rules.allowTransfer.hr || rules.allowTransfer.employee),
    allowTransfer: rules.allowTransfer,
    allowBranding: rules.allowBranding,
    allowCustomHtml: rules.allowCustomHtml,
    approvalRequired: s.approvalRequired,
    tracking: s.tracking,
  };
  return {
    membershipId: a.membershipId,
    label: a.label,
    level,
    hrGroups,
    caps: new Set(caps),
    categories: new Set(categories),
    rules,
    approvalRequired: s.approvalRequired,
    tracking: s.tracking,
    view,
  };
}

export function requireOn(actor: StudioActor) {
  if (!actor.rules.on) throw Errors.forbiddenCode('email_studio_off', actor.rules.reason ?? 'Email Studio is not available for your company.');
}

export function requireCap(actor: StudioActor, cap: StudioCapability, what?: string) {
  requireOn(actor);
  if (!actor.caps.has(cap)) {
    throw Errors.forbiddenCode(
      'email_studio_not_allowed',
      what ??
        (actor.level === 'super'
          ? 'SAMPLEDGE does not allow this in Email Studio for your company.'
          : `Your Super Workspace has not given the ${actor.level === 'hr' ? 'HR' : 'Employee'} Workspace this part of Email Studio.`),
    );
  }
}

export function requireSuper(actor: StudioActor, what = 'Only the Super Workspace can do this in Email Studio.') {
  requireOn(actor);
  if (actor.level !== 'super') throw Errors.forbiddenCode('super_workspace_only', what);
}

export function requireCategory(actor: StudioActor, category: StudioCategory) {
  if (!actor.categories.has(category)) throw Errors.forbiddenCode('email_studio_category', 'This kind of email is not handed to your workspace.');
}

/** The scope a level's own templates, branding and rules live in. */
export function ownScope(actor: StudioActor): { scope: 'company' | 'hr' | 'personal'; ownerId: string | null } {
  if (actor.level === 'super') return { scope: 'company', ownerId: null };
  if (actor.level === 'hr') return { scope: 'hr', ownerId: actor.hrGroups[0] ?? 'central' };
  return { scope: 'personal', ownerId: actor.membershipId };
}

/** Whether the person may change a template of this scope and owner. */
export function ownsTemplate(actor: StudioActor, scope: string, ownerId: string | null): boolean {
  if (actor.level === 'super') return scope === 'company' || scope === 'hr' || scope === 'personal';
  if (actor.level === 'hr') return scope === 'hr' && actor.hrGroups.includes(ownerId ?? '');
  return scope === 'personal' && ownerId === actor.membershipId;
}
