import { resolveTxt } from 'node:dns/promises';
import { Inject, Injectable } from '@nestjs/common';
import {
  STUDIO_CATEGORIES,
  STUDIO_EVENTS,
  STUDIO_SAMPLE_VARS,
  renderStudioEmail,
  studioBrandingInput,
  studioEvent,
  studioHasTrigger,
  studioSends,
  studioTriggerLabel,
  unknownVariables,
  type StudioAssetKind,
  type StudioBrandingInput,
  type StudioBrandingView,
  type StudioCategory,
  type StudioDistributionInput,
  type StudioLevel,
  type StudioLibraryEvent,
  type StudioLibraryView,
  type StudioLogQuery,
  type StudioRuleInput,
  type StudioRuleView,
  type StudioSenderView,
  type StudioTemplateBody,
  type StudioTemplateCreate,
  type StudioTemplateDetail,
  type StudioTemplateSave,
  type StudioTemplateSummary,
  type StudioVars,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { randomToken } from '../../platform/auth/crypto';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, membershipUserNames, type PlatformTx, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { sniffMatches, StorageService } from '../../platform/storage/storage.service';
import { imageSize } from '../signatures/signatures.service';
import {
  artBaseUrl,
  assetUrl,
  baseTemplate,
  brandFor,
  brandingForm,
  builtIn,
  companySettings,
  DEFAULT_DISTRIBUTION,
  eventSending,
  forgetRules,
  fromRow,
  templateById,
  type Doc,
  type ResolvedTemplate,
} from './studio-core';
import { ownScope, ownsTemplate, requireCap, requireCategory, requireOn, requireSuper, studioActor, type StudioActor } from './studio-access';
import { StudioEngineService } from './studio-engine.service';
import { analytics, exportLogs, logs } from './studio-reports';
import { asEmployee, asRecipient, companyVars, personVars } from './studio-vars';

export const ASSET_TYPES = ['image/png', 'image/jpeg', 'image/gif'] as const;
export const ASSET_MAX_BYTES = 2 * 1024 * 1024;
const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 'k2', 's1', 's2', 'zoho', 'zmail', 'dkim', 'mail', 'smtp', 'mx', 'hostinger', 'titan1'];

type Row = Doc;
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

function summary(t: ResolvedTemplate, names: Map<string, string | null>, ownerNames: Map<string, string>): StudioTemplateSummary {
  return {
    id: t.id,
    eventKey: t.eventKey,
    category: t.category,
    name: t.name,
    subject: t.subject,
    design: t.design,
    scope: t.scope,
    ownerId: t.ownerId,
    ownerName: t.ownerId ? (ownerNames.get(t.ownerId) ?? (t.ownerId === 'central' ? 'Company-wide HR team' : null)) : null,
    status: t.status,
    isSystem: t.scope === 'system' || t.scope === 'console',
    version: t.version,
    updatedAt: iso(t.row?.updated_at),
    updatedBy: (t.row?.updated_by_name as string | undefined) ?? null,
  };
  void names;
}

/** The working copy of a template: its unpublished changes when there are some, else what is live. */
function working(t: ResolvedTemplate): StudioTemplateBody {
  const p = t.row?.pending as Doc | undefined;
  if (p)
    return { name: p.name ?? t.name, subject: p.subject, preheader: p.preheader ?? '', design: p.design, useBrandColours: Boolean(p.useBrandColours), blocks: p.blocks ?? [], html: p.html ?? null };
  return { name: t.name, subject: t.subject, preheader: t.preheader, design: t.design, useBrandColours: t.useBrandColours, blocks: t.blocks, html: t.html };
}

async function updateTemplate(tx: TenantTx, filter: Doc, update: Doc): Promise<Row> {
  const row = await tx.collection('email_studio_templates').updateAndGet(filter, update);
  if (!row) throw Errors.notFound('Template');
  return row;
}

const bodyFields = (b: StudioTemplateBody) => ({ name: b.name, subject: b.subject, preheader: b.preheader, design: b.design, use_brand_colours: b.useBrandColours, blocks: b.blocks, html: b.html });

/**
 * Email Studio for the Super, HR and Employee Workspaces: the library of every SampCrew email, the template editor
 * with versions and approvals, branding and pictures, which emails go out, who sends them, automation rules and the
 * delivery log. Every call checks the person's level and what was handed to it (studio-access.ts) on the server.
 */
@Injectable()
export class EmailStudioService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly engine: StudioEngineService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private actor(tx: TenantTx) {
    return studioActor(this.db, tx);
  }

  access() {
    return this.db.tenant(async (tx) => (await this.actor(tx)).view);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Library
  // -------------------------------------------------------------------------------------------------------------------

  library(): Promise<StudioLibraryView> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (!actor.rules.on) return { access: actor.view, events: [], custom: [], pendingApprovals: 0 };
      requireCap(actor, 'view', 'Your Super Workspace has not given your workspace the email library.');
      const settings = await companySettings(tx);
      const rows = await tx.collection('email_studio_templates').find({});
      const consoleRows = await tx.collection('platform_email_templates').find({ status: 'active' });
      const names = await membershipUserNames(
        tx,
        rows.filter((r) => r.scope === 'personal').map((r) => r.owner_id),
      );
      const ownerNames = new Map<string, string>([...names].map(([k, v]) => [k, v ?? 'Employee']));
      for (const w of await tx.collection('hr_workspaces').find({}, { projection: { id: 1, name: 1 } })) ownerNames.set(w.id as string, w.name as string);
      const visible = (r: Row) => actor.level === 'super' || ownsTemplate(actor, r.scope as string, (r.owner_id as string | null) ?? null) || (r.scope === 'company' && r.status === 'active');
      const counts = await this.db.platform((p) =>
        p
          .collection('email_messages')
          .aggregate([
            { $match: { tenant_id: tx.tenantId, created_at: { $gte: new Date(Date.now() - 30 * 86_400_000) }, studio_event: { $ne: null }, ...this.logScopeMatch(actor) } },
            { $group: { _id: '$studio_event', sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $in: ['$status', ['failed', 'bounced']] }, 1, 0] } } } },
          ]),
      );
      const hrGroup = actor.level === 'hr' ? (actor.hrGroups[0] ?? null) : null;
      const mine = ownScope(actor);
      const events: StudioLibraryEvent[] = [];
      for (const e of STUDIO_EVENTS) {
        if (!actor.categories.has(e.category)) continue;
        const own = rows.filter((r) => r.event_key === e.key);
        const pick = own.find((r) => r.scope === mine.scope && r.owner_id === mine.ownerId) ?? own.find((r) => r.scope === 'company');
        const c = consoleRows.find((r) => r.event_key === e.key);
        const t = pick ? fromRow(pick, pick.scope as 'company') : c ? fromRow(c, 'console') : builtIn(e);
        const toggle = (hrGroup ? settings.hrToggles[hrGroup]?.[e.key] : settings.toggles[e.key]) ?? 'default';
        const state = eventSending(e, actor.rules, settings, hrGroup);
        const n = counts.find((x) => (x.id ?? x._id) === e.key);
        events.push({
          key: e.key,
          category: e.category,
          name: e.name,
          audience: e.audience,
          security: e.security,
          essential: e.essential,
          trigger: studioTriggerLabel(e),
          hasTrigger: studioHasTrigger(e),
          studioSends: studioSends(e),
          toggle,
          sending: state.on,
          blockedBy: state.blockedBy,
          template: summary(t, names, ownerNames),
          copies: own.filter((r) => r !== pick && visible(r)).map((r) => summary(fromRow(r, r.scope as 'company'), names, ownerNames)),
          sent30d: (n?.sent as number) ?? 0,
          failed30d: (n?.failed as number) ?? 0,
        });
      }
      const custom = rows.filter((r) => !r.event_key && visible(r) && actor.categories.has(r.category as StudioCategory)).map((r) => summary(fromRow(r, r.scope as 'company'), names, ownerNames));
      const pendingApprovals = actor.level === 'super' ? rows.filter((r) => r.status === 'pending_approval' || (r.pending as Doc | undefined)?.submitted).length : 0;
      return { access: actor.view, events, custom, pendingApprovals };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Templates
  // -------------------------------------------------------------------------------------------------------------------

  private async load(tx: TenantTx, actor: StudioActor, id: string): Promise<ResolvedTemplate> {
    const t = await templateById(tx, tx.tenantId, id);
    if (!t) throw Errors.notFound('Template');
    requireCategory(actor, t.category);
    if (t.row && (t.scope === 'hr' || t.scope === 'personal') && !ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.notFound('Template');
    return t;
  }

  private needsApproval(actor: StudioActor) {
    return actor.level !== 'super' && actor.approvalRequired;
  }

  template(id: string): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'view');
      const t = await this.load(tx, actor, id);
      return this.detail(tx, actor, t);
    });
  }

  private async detail(tx: TenantTx, actor: StudioActor, t: ResolvedTemplate): Promise<StudioTemplateDetail> {
    const ownerNames = new Map<string, string>();
    if (t.ownerId && t.scope === 'hr')
      ownerNames.set(t.ownerId, ((await tx.collection('hr_workspaces').findOne({ id: t.ownerId }, { projection: { name: 1 } }))?.name as string | undefined) ?? 'Company-wide HR team');
    if (t.ownerId && t.scope === 'personal') ownerNames.set(t.ownerId, (await membershipUserNames(tx, [t.ownerId])).get(t.ownerId) ?? 'Employee');
    const versions = t.row ? await tx.collection('email_studio_template_versions').find({ template_id: t.row.id }, { sort: { version: -1 }, limit: 30 }) : [];
    const own = Boolean(t.row) && ownsTemplate(actor, t.scope, t.ownerId);
    const p = t.row?.pending as Doc | undefined;
    return {
      ...summary(t, new Map(), ownerNames),
      preheader: t.preheader,
      useBrandColours: t.useBrandColours,
      blocks: t.blocks,
      html: t.html,
      sourceId: (t.row?.source_id as string | undefined) ?? null,
      approvalNote: (t.row?.approval_note as string | undefined) ?? null,
      pending: p
        ? ({
            ...working(t),
            submitted: Boolean(p.submitted),
            submittedBy: (p.submittedBy as string | undefined) ?? null,
            submittedAt: iso(p.submittedAt) ?? iso(t.row?.updated_at) ?? new Date().toISOString(),
          } as StudioTemplateDetail['pending'])
        : null,
      canEdit: own && actor.caps.has('edit'),
      canDelete: own && actor.caps.has('delete'),
      canActivate: own && actor.caps.has('activate'),
      versions: versions.map((v) => ({ version: v.version as number, at: iso(v.created_at)!, by: (v.by_name as string | undefined) ?? null, note: (v.note as string | undefined) ?? null })),
      needsApproval: this.needsApproval(actor),
      canHtml: actor.caps.has('html'),
    };
  }

  private checkBody(actor: StudioActor, body: StudioTemplateBody) {
    if (body.html && !actor.caps.has('html')) throw Errors.forbiddenCode('email_studio_html', 'Your workspace may not use its own HTML in emails. Build the email with blocks instead.');
    const unknown = unknownVariables([body.subject, body.preheader, body.html ?? '', JSON.stringify(body.blocks)].join(' '));
    if (unknown.length) throw Errors.badRequest('unknown_variable', `These variables do not exist: ${unknown.map((u) => `{{${u}}}`).join(', ')}. Pick variables from the list.`);
  }

  /** A new template in the person's own scope: blank, a copy of another (duplicate), or their own version of a library email. */
  create(body: StudioTemplateCreate): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, body.sourceId && !body.eventKey ? 'duplicate' : 'create');
      requireCategory(actor, body.category);
      // "Customise": a copy of the library email's template in use, unless the editor sent its own content.
      const source = body.sourceId ? await this.load(tx, actor, body.sourceId) : null;
      if (source && !body.blocks.length && !body.html) {
        const w = working(source);
        Object.assign(body, { subject: w.subject, preheader: w.preheader, design: w.design, useBrandColours: w.useBrandColours, blocks: w.blocks, html: actor.caps.has('html') ? w.html : null });
      }
      this.checkBody(actor, body);
      const e = body.eventKey ? studioEvent(body.eventKey) : undefined;
      if (body.eventKey && !e) throw Errors.badRequest('unknown_event', 'This email is not in the library.');
      if (e && e.category !== body.category) throw Errors.badRequest('wrong_category', 'The category does not match the email.');
      const { scope, ownerId } = ownScope(actor);
      if (e && (await tx.collection('email_studio_templates').exists({ event_key: e.key, scope, owner_id: ownerId }))) {
        throw Errors.conflict('template_exists', `Your workspace already has its own "${e.name}" template. Open it to change it.`);
      }
      const a = requestContext.tenantActor();
      const row = await tx.collection('email_studio_templates').insert({
        ...bodyFields(body),
        event_key: e?.key ?? null,
        category: body.category,
        scope,
        owner_id: ownerId,
        status: 'draft',
        version: 1,
        source_id: body.sourceId,
        created_by: a.membershipId,
        updated_by: a.membershipId,
        updated_by_name: a.label,
      });
      await this.snapshot(tx, row, 'Created');
      await this.audit.record(tx, {
        action: 'email_studio.template_created',
        resourceType: 'email_studio_template',
        resourceId: row.id as string,
        metadata: { name: body.name, event: e?.key ?? null, scope, copyOf: body.sourceId },
      });
      return this.detail(tx, actor, fromRow(row, scope));
    });
  }

  duplicate(id: string): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'duplicate');
      const t = await this.load(tx, actor, id);
      const w = working(t);
      const { scope, ownerId } = ownScope(actor);
      const a = requestContext.tenantActor();
      const row = await tx.collection('email_studio_templates').insert({
        ...bodyFields({ ...w, name: `Copy of ${w.name}`.slice(0, 160), html: actor.caps.has('html') ? w.html : null }),
        event_key: null,
        category: t.category,
        scope,
        owner_id: ownerId,
        status: 'draft',
        version: 1,
        source_id: t.id,
        created_by: a.membershipId,
        updated_by: a.membershipId,
        updated_by_name: a.label,
      });
      await this.snapshot(tx, row, `Copied from "${t.name}"`);
      await this.audit.record(tx, { action: 'email_studio.template_duplicated', resourceType: 'email_studio_template', resourceId: row.id as string, metadata: { from: t.id, name: row.name } });
      return this.detail(tx, actor, fromRow(row, scope));
    });
  }

  private async snapshot(tx: TenantTx, row: Row, note: string) {
    await tx
      .collection('email_studio_template_versions')
      .insert({
        template_id: row.id,
        version: row.version,
        note,
        by: requestContext.tenantActor().membershipId,
        by_name: requestContext.tenantActor().label,
        snapshot: { name: row.name, subject: row.subject, preheader: row.preheader, design: row.design, use_brand_colours: row.use_brand_colours, blocks: row.blocks, html: row.html },
      })
      .catch(() => undefined);
  }

  /**
   * Saves the editor. Draft: the working copy changes, what is live does not. Activate: live now, or for the HR and
   * Employee Workspaces sent to the Super Workspace first when it asks for approval. Each activation is a version.
   */
  save(id: string, body: StudioTemplateSave): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'edit');
      if (body.mode === 'activate') requireCap(actor, 'activate', 'Your workspace may save drafts but not make templates live.');
      const t = await this.load(tx, actor, id);
      if (!t.row) throw Errors.badRequest('system_template', 'Make your own copy of this email first (Customise), then change it.');
      if (!ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.forbiddenCode('email_studio_not_yours', 'This template belongs to another workspace.');
      if (body.version !== undefined && body.version !== t.version) throw Errors.conflict('template_changed', 'Someone saved this template meanwhile. Reload it to see their changes.');
      this.checkBody(actor, body);
      const a = requestContext.tenantActor();
      const who = { updated_by: a.membershipId, updated_by_name: a.label };
      const live = t.status === 'active';
      let row: Row;
      if (body.mode === 'draft') {
        row = live
          ? await updateTemplate(tx, { id: t.row.id }, { $set: { pending: { ...body, mode: undefined, version: undefined, submitted: false, submittedAt: new Date() }, ...who } })
          : await updateTemplate(
              tx,
              { id: t.row.id },
              { $set: { ...bodyFields(body), status: t.status === 'rejected' ? 'draft' : t.status === 'inactive' ? 'inactive' : 'draft', pending: null, ...who } },
            );
      } else if (this.needsApproval(actor)) {
        row = await updateTemplate(
          tx,
          { id: t.row.id },
          {
            $set: {
              pending: { ...body, mode: undefined, version: undefined, submitted: true, submittedBy: a.label, submittedAt: new Date() },
              status: live ? 'active' : 'pending_approval',
              approval_note: null,
              ...who,
            },
          },
        );
        await this.audit.record(tx, { action: 'email_studio.template_submitted', resourceType: 'email_studio_template', resourceId: row.id as string, metadata: { name: body.name } });
      } else {
        row = await updateTemplate(tx, { id: t.row.id }, { $set: { ...bodyFields(body), status: 'active', pending: null, approval_note: null, version: t.version + 1, ...who } });
        await this.snapshot(tx, row, 'Made live');
        await this.audit.record(tx, {
          action: 'email_studio.template_activated',
          resourceType: 'email_studio_template',
          resourceId: row.id as string,
          metadata: { name: body.name, version: row.version },
        });
      }
      if (body.mode === 'draft')
        await this.audit.record(tx, { action: 'email_studio.template_saved', resourceType: 'email_studio_template', resourceId: row.id as string, metadata: { name: body.name, draft: true } });
      return this.detail(tx, actor, fromRow(row, t.scope));
    });
  }

  /** On: the template is used. Off: emails go out in SampCrew's standard design (the email itself still goes). */
  setStatus(id: string, status: 'active' | 'inactive'): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'activate');
      const t = await this.load(tx, actor, id);
      if (!t.row) throw Errors.badRequest('system_template', 'Built-in templates are always available. Customise one to switch your own on or off.');
      if (!ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.forbiddenCode('email_studio_not_yours', 'This template belongs to another workspace.');
      if (status === 'active' && this.needsApproval(actor) && t.status !== 'inactive')
        throw Errors.badRequest('needs_approval', 'Save with "Activate" to send it to the Super Workspace for approval.');
      const row = await updateTemplate(tx, { id: t.row.id }, { $set: { status, updated_by: requestContext.tenantActor().membershipId, updated_by_name: requestContext.tenantActor().label } });
      await this.audit.record(tx, {
        action: status === 'active' ? 'email_studio.template_activated' : 'email_studio.template_deactivated',
        resourceType: 'email_studio_template',
        resourceId: t.row.id as string,
        metadata: { name: t.name },
      });
      return this.detail(tx, actor, fromRow(row, t.scope));
    });
  }

  /** Deletes a template of one's own (for a library email: back to the default). Built-in and Console templates never. */
  remove(id: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'delete');
      const t = await this.load(tx, actor, id);
      if (!t.row) throw Errors.forbiddenCode('system_template', 'Built-in and SAMPLEDGE templates cannot be deleted.');
      if (!ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.forbiddenCode('email_studio_not_yours', 'This template belongs to another workspace.');
      const used = await tx.collection('email_studio_rules').find({ template_ref: t.row.id }, { projection: { name: 1 } });
      if (used.length) throw Errors.conflict('template_in_use', `Automation rules use this template: ${used.map((r) => r.name).join(', ')}. Change them first.`);
      await tx.collection('email_studio_templates').deleteOne({ id: t.row.id });
      await this.audit.record(tx, { action: 'email_studio.template_deleted', resourceType: 'email_studio_template', resourceId: t.row.id as string, metadata: { name: t.name, event: t.eventKey } });
      return { ok: true };
    });
  }

  /** Puts an earlier version back as the working copy (draft); activate it to make it live. */
  restore(id: string, version: number): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'edit');
      const t = await this.load(tx, actor, id);
      if (!t.row || !ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.forbiddenCode('email_studio_not_yours', 'This template belongs to another workspace.');
      const v = await tx.collection('email_studio_template_versions').findOne({ template_id: t.row.id, version });
      if (!v) throw Errors.notFound('Version');
      const s = v.snapshot as Doc;
      const body = { name: s.name, subject: s.subject, preheader: s.preheader ?? '', design: s.design, useBrandColours: Boolean(s.use_brand_colours), blocks: s.blocks ?? [], html: s.html ?? null };
      const row =
        t.status === 'active'
          ? await updateTemplate(tx, { id: t.row.id }, { $set: { pending: { ...body, submitted: false, submittedAt: new Date() } } })
          : await updateTemplate(tx, { id: t.row.id }, { $set: { ...bodyFields(body as StudioTemplateBody) } });
      await this.audit.record(tx, { action: 'email_studio.template_restored', resourceType: 'email_studio_template', resourceId: t.row.id as string, metadata: { version } });
      return this.detail(tx, actor, fromRow(row, t.scope));
    });
  }

  approvals(): Promise<StudioTemplateDetail[]> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const rows = await tx.collection('email_studio_templates').find({ $or: [{ status: 'pending_approval' }, { 'pending.submitted': true }] }, { sort: { updated_at: -1 } });
      const out: StudioTemplateDetail[] = [];
      for (const r of rows) out.push(await this.detail(tx, actor, fromRow(r, r.scope as 'hr')));
      return out;
    });
  }

  decide(id: string, approve: boolean, note?: string): Promise<StudioTemplateDetail> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const r = await tx.collection('email_studio_templates').findOne({ id });
      const p = r?.pending as Doc | undefined;
      if (!r || !p?.submitted) throw Errors.notFound('Template waiting for approval');
      const who = { updated_by: actor.membershipId, updated_by_name: actor.label };
      let row: Row;
      if (approve) {
        row = await updateTemplate(
          tx,
          { id },
          { $set: { ...bodyFields(p as StudioTemplateBody), status: 'active', pending: null, approval_note: note ?? null, version: ((r.version as number) ?? 1) + 1, ...who } },
        );
        await this.snapshot(tx, row, `Approved by ${actor.label}`);
      } else {
        row = await updateTemplate(
          tx,
          { id },
          { $set: { pending: { ...p, submitted: false }, status: r.status === 'pending_approval' ? 'rejected' : r.status, approval_note: note ?? 'Not approved', ...who } },
        );
      }
      await this.audit.record(tx, {
        action: approve ? 'email_studio.template_approved' : 'email_studio.template_rejected',
        resourceType: 'email_studio_template',
        resourceId: id,
        metadata: { name: r.name, note: note ?? null },
      });
      return this.detail(tx, actor, fromRow(row, r.scope as 'hr'));
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Preview and test
  // -------------------------------------------------------------------------------------------------------------------

  /** The email as it would look, with sample data or with a real person's data (oneself; the Super Workspace: anyone). */
  preview(body: StudioTemplateBody & { eventKey: string | null; membershipId: string | null }) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'view');
      if (body.html && !actor.caps.has('html')) throw Errors.forbiddenCode('email_studio_html', 'Your workspace may not use its own HTML in emails.');
      if (body.membershipId && body.membershipId !== actor.membershipId && actor.level !== 'super')
        throw Errors.forbiddenCode('email_studio_preview_person', 'You can preview with your own details only.');
      return this.db.platform(async (p) => {
        const tenant = await p.collection('tenants').findOne({ id: tx.tenantId }, { projection: { name: 1, timezone: 1 } });
        const tz = (tenant?.timezone as string | undefined) || 'UTC';
        const hrGroup = actor.level === 'hr' ? (actor.hrGroups[0] ?? null) : null;
        const settings = await companySettings(p, tx.tenantId);
        const brand = await brandFor(p, this.config, tx.tenantId, hrGroup, actor.rules.allowBranding && settings.distribution.hr.capabilities.includes('branding'));
        const web = this.config.WEB_PUBLIC_URL.replace(/\/+$/, '');
        let vars: StudioVars = { ...STUDIO_SAMPLE_VARS, ...companyVars(tenant, brand, tz, web) };
        if (body.membershipId) {
          const person = await personVars(p, tx.tenantId, tz, { membershipId: body.membershipId });
          vars = { ...vars, ...asEmployee(person.vars), ...asRecipient(person.vars) };
        }
        const sender = settings.senders[actor.level] ?? settings.senders.super;
        if (sender?.signature) brand.signatureText = sender.signature;
        const e = body.eventKey ? studioEvent(body.eventKey) : undefined;
        const out = renderStudioEmail({
          design: body.design,
          useBrandColours: body.useBrandColours,
          subject: body.subject,
          preheader: body.preheader,
          blocks: body.blocks,
          html: body.html,
          vars,
          brand,
          artBaseUrl: artBaseUrl(this.config),
          messageHtml: `<p style="margin:0">${(vars.message as string | undefined) ?? 'This is where SampCrew puts the details of the activity, for example the dates of a leave request or the reason given.'}</p>`,
          unsubscribeUrl: e && (e.security || e.essential) ? null : `${web}/email-studio/mine`,
          footerNote: `This email was sent to ${vars.recipient_email as string} by ${(vars.company_name as string) || 'your company'} through SampCrew.`,
        });
        return { ...out, unknown: unknownVariables([body.subject, body.preheader, body.html ?? '', JSON.stringify(body.blocks)].join(' ')) };
      });
    });
  }

  /**
   * Sends a template to up to 5 addresses through the company's real mail route. Returns the queued emails; their
   * real status (sent, failed with the server's answer) is read with messages().
   */
  test(id: string, to: string[]) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (!actor.caps.has('edit') && !actor.caps.has('create')) requireCap(actor, 'edit');
      const t = await this.load(tx, actor, id);
      const w = working(t);
      // The test uses the working copy: store it as a one-off "test" template so the mailer renders exactly what is on screen.
      const eventKey = t.eventKey ?? `${t.category}.general`;
      return this.db.platform(async (p) => {
        const ids: string[] = [];
        const sample = Object.fromEntries(Object.entries(STUDIO_SAMPLE_VARS).filter(([k]) => !/^(recipient_|company_|workspace_name|app_url|support_|current_)/.test(k)));
        for (const addr of to) {
          const row = await p.collection('email_messages').insert({
            tenant_id: tx.tenantId,
            to_email: addr.toLowerCase(),
            subject: `[Test] ${w.subject}`,
            text_body: '',
            template: 'studio.test',
            studio_event: eventKey,
            studio_category: t.category,
            studio_template_id: t.id,
            studio_vars: { ...sample, _test_template: JSON.stringify(w) },
            recipient_membership_id: null,
            subject_membership_id: actor.membershipId,
            sender_level: actor.level,
            dedupe_key: `test:${randomToken(12)}`,
          });
          ids.push(row.id as string);
        }
        await this.audit.record(tx, { action: 'email_studio.test_sent', resourceType: 'email_studio_template', resourceId: (t.row?.id as string | undefined) ?? t.id, metadata: { to, name: t.name } });
        return { ids };
      });
    });
  }

  /** Real status of emails one queued (tests, rule tests): queued, sent, failed, bounced or skipped, with the reason. */
  messages(ids: string[]) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireOn(actor);
      return this.db.platform(async (p) => {
        const rows = await p
          .collection('email_messages')
          .find(
            { tenant_id: tx.tenantId, id: { $in: ids.slice(0, 50) }, ...this.logScopeMatch(actor, true) },
            { projection: { id: 1, to_email: 1, status: 1, last_error: 1, sent_at: 1, sent_via: 1, sent_from: 1, attempts: 1 } },
          );
        return rows.map((r) => ({
          id: r.id as string,
          to: r.to_email as string,
          status: r.status as string,
          error: (r.last_error as string | null) ?? null,
          sentAt: iso(r.sent_at),
          via: (r.sent_via as string | null) ?? null,
          from: (r.sent_from as string | null) ?? null,
          attempts: (r.attempts as number) ?? 0,
        }));
      });
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Which emails go out
  // -------------------------------------------------------------------------------------------------------------------

  toggles(changes: { eventKey: string; state: 'default' | 'on' | 'off' }[]) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'toggles', actor.level === 'employee' ? 'The Employee Workspace cannot switch company emails on or off.' : undefined);
      if (actor.level === 'employee') throw Errors.forbiddenCode('email_studio_not_allowed', 'The Employee Workspace cannot switch company emails on or off.');
      const s = await companySettings(tx);
      const group = actor.level === 'hr' ? (actor.hrGroups[0] ?? 'central') : null;
      const target = { ...(group ? (s.hrToggles[group] ?? {}) : s.toggles) };
      const refused: string[] = [];
      for (const c of changes) {
        const e = studioEvent(c.eventKey);
        if (!e) throw Errors.badRequest('unknown_event', `Unknown email ${c.eventKey}.`);
        requireCategory(actor, e.category);
        if (e.security && c.state === 'off') {
          refused.push(e.name);
          continue;
        }
        if (c.state === 'default') delete target[e.key];
        else target[e.key] = c.state;
      }
      const set = group ? { hr_toggles: { ...s.hrToggles, [group]: target } } : { toggles: target };
      if (s.row) await tx.collection('email_studio_settings').updateOne({ id: s.row.id }, { $set: { ...set, updated_by: actor.membershipId, updated_by_name: actor.label } });
      else await tx.collection('email_studio_settings').insert({ ...set, updated_by: actor.membershipId, updated_by_name: actor.label });
      await this.audit.record(tx, { action: 'email_studio.emails_switched', resourceType: 'email_studio_settings', metadata: { changes, hrWorkspace: group, refused } });
      return { ok: true, refused: refused.length ? `Security and account emails cannot be switched off: ${refused.join(', ')}.` : null };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Hand-over to the HR and Employee Workspaces
  // -------------------------------------------------------------------------------------------------------------------

  distribution() {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const s = await companySettings(tx);
      return {
        ...s.distribution,
        approvalRequired: s.approvalRequired,
        tracking: s.tracking,
        ceilings: actor.rules.ceilings,
        allowTransfer: actor.rules.allowTransfer,
        allowBranding: actor.rules.allowBranding,
        allowCustomHtml: actor.rules.allowCustomHtml,
      };
    });
  }

  saveDistribution(body: StudioDistributionInput) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const s = await companySettings(tx);
      const clip = (lvl: 'hr' | 'employee') => {
        const ceiling = new Set(actor.rules.ceilings[lvl]);
        const caps = body[lvl].capabilities.filter((c) => c === 'logs' || (actor.rules.allowTransfer[lvl] && ceiling.has(c)));
        return { capabilities: [...new Set(caps)], categories: [...new Set(body[lvl].categories)] };
      };
      const distribution = { hr: clip('hr'), employee: clip('employee') };
      const dropped = (['hr', 'employee'] as const).flatMap((l) => body[l].capabilities.filter((c) => !distribution[l].capabilities.includes(c)).map((c) => `${l === 'hr' ? 'HR' : 'Employee'}: ${c}`));
      const set = { distribution, approval_required: body.approvalRequired, tracking: body.tracking, updated_by: actor.membershipId, updated_by_name: actor.label };
      if (s.row) await tx.collection('email_studio_settings').updateOne({ id: s.row.id }, { $set: set });
      else await tx.collection('email_studio_settings').insert(set);
      await this.audit.record(tx, {
        action: 'email_studio.distribution_saved',
        resourceType: 'email_studio_settings',
        changes: {
          before: { distribution: s.distribution, approvalRequired: s.approvalRequired, tracking: s.tracking },
          after: { distribution, approvalRequired: body.approvalRequired, tracking: body.tracking },
        },
      });
      forgetRules(tx.tenantId);
      return { ...distribution, approvalRequired: body.approvalRequired, tracking: body.tracking, dropped };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Branding
  // -------------------------------------------------------------------------------------------------------------------

  branding(): Promise<StudioBrandingView> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'view');
      const scope: 'company' | 'hr' = actor.level === 'hr' && actor.caps.has('branding') ? 'hr' : 'company';
      const ownerId = scope === 'hr' ? (actor.hrGroups[0] ?? 'central') : null;
      const row = await tx.collection('email_studio_branding').findOne({ scope, owner_id: ownerId });
      const brand = await brandFor(tx, this.config, tx.tenantId, ownerId, scope === 'hr');
      const assets = actor.caps.has('branding') || actor.level === 'super' ? await tx.collection('email_studio_assets').find({}, { sort: { created_at: -1 }, limit: 200 }) : [];
      return {
        brand,
        input: brandingForm(row?.data),
        inherited: !row,
        scope,
        canEdit: actor.level === 'super' ? actor.rules.allowBranding || true : actor.caps.has('branding'),
        assets: assets.map((a) => ({
          id: a.id as string,
          kind: a.kind as string,
          name: a.name as string,
          url: assetUrl(this.config, a.public_token as string)!,
          size: a.size as number,
          createdAt: iso(a.created_at)!,
        })),
      };
    });
  }

  saveBranding(input: StudioBrandingInput) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (actor.level !== 'super') requireCap(actor, 'branding');
      else requireOn(actor);
      const scope: 'company' | 'hr' = actor.level === 'super' ? 'company' : 'hr';
      const ownerId = scope === 'hr' ? (actor.hrGroups[0] ?? 'central') : null;
      const data = studioBrandingInput.parse(input);
      const ids = [data.logoAssetId, data.headerAssetId, data.bannerAssetId, data.footerAssetId, data.letterheadAssetId, data.signatureAssetId].filter(Boolean) as string[];
      if (ids.length && (await tx.collection('email_studio_assets').count({ id: { $in: ids } })) !== new Set(ids).size)
        throw Errors.badRequest('unknown_asset', 'One of the pictures no longer exists. Upload it again.');
      const before = await tx.collection('email_studio_branding').findOne({ scope, owner_id: ownerId });
      if (before) await tx.collection('email_studio_branding').updateOne({ id: before.id }, { $set: { data, updated_by: actor.membershipId } });
      else await tx.collection('email_studio_branding').insert({ scope, owner_id: ownerId, data, updated_by: actor.membershipId });
      await this.audit.record(tx, { action: 'email_studio.branding_saved', resourceType: 'email_studio_branding', metadata: { scope, hrWorkspace: ownerId } });
      return this.brandingAfter(tx);
    });
  }

  private async brandingAfter(tx: TenantTx) {
    void tx;
    return { ok: true };
  }

  async uploadAsset(kind: StudioAssetKind, file?: { mimetype: string; size: number; buffer: Buffer; originalname?: string }) {
    if (!file) throw Errors.badRequest('file_required', 'Choose a picture to upload.');
    if (!(ASSET_TYPES as readonly string[]).includes(file.mimetype)) throw Errors.badRequest('file_type', 'Upload a PNG, JPEG or GIF picture.');
    if (file.size > ASSET_MAX_BYTES) throw Errors.badRequest('file_too_large', 'The picture is larger than 2 MB. Make it smaller and try again.');
    if (!sniffMatches(file.mimetype, file.buffer.subarray(0, 512))) throw Errors.badRequest('content_mismatch', 'The file is not the picture type it claims to be.');
    const size = imageSize(file.buffer, file.mimetype);
    if (!size) throw Errors.badRequest('bad_image', 'The picture could not be read.');
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (actor.level !== 'super') requireCap(actor, kind === 'image' ? 'edit' : 'branding');
      else requireOn(actor);
      const key = this.storage.newKey(tx.tenantId);
      await this.storage.put(key, file.buffer, { upload: true });
      const row = await tx.collection('email_studio_assets').insert({
        kind,
        name: (file.originalname ?? `${kind}.${file.mimetype.split('/')[1]}`).slice(0, 200),
        content_type: file.mimetype,
        size: file.size,
        storage_key: key,
        public_token: randomToken(24),
        width: size.width,
        height: size.height,
        created_by: actor.membershipId,
      });
      await this.audit.record(tx, { action: 'email_studio.picture_uploaded', resourceType: 'email_studio_asset', resourceId: row.id as string, metadata: { kind, size: file.size } });
      return { id: row.id as string, kind, name: row.name as string, url: assetUrl(this.config, row.public_token as string)!, size: file.size, width: size.width, height: size.height };
    });
  }

  removeAsset(id: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (actor.level !== 'super') requireCap(actor, 'branding');
      const a = await tx.collection('email_studio_assets').findOne({ id });
      if (!a) throw Errors.notFound('Picture');
      const inUse = (await tx.collection('email_studio_branding').find({})).some((b) => Object.values((b.data ?? {}) as Doc).includes(id));
      if (inUse) throw Errors.conflict('asset_in_use', 'This picture is used in your branding. Replace it there first.');
      await tx.collection('email_studio_assets').deleteOne({ id });
      await this.storage.remove(a.storage_key as string).catch(() => undefined);
      await this.audit.record(tx, { action: 'email_studio.picture_deleted', resourceType: 'email_studio_asset', resourceId: id, metadata: { kind: a.kind } });
      return { ok: true };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Sender identity
  // -------------------------------------------------------------------------------------------------------------------

  senders(): Promise<StudioSenderView[]> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'view');
      const s = await companySettings(tx);
      const conn = actor.level === 'super' ? await tx.collection('comm_smtp_connections').findOne({ is_default: true, status: 'active' }, { projection: { email: 1, display_name: 1 } }) : undefined;
      const levels: StudioLevel[] = actor.level === 'super' ? ['super', 'hr', 'employee'] : [actor.level];
      const check = (s.row?.domain_check ?? null) as StudioSenderView['domain'];
      return levels.map((level) => ({
        level,
        fromName: s.senders[level]?.fromName ?? '',
        replyTo: s.senders[level]?.replyTo ?? '',
        signature: s.senders[level]?.signature ?? '',
        // The address and route only for the Super Workspace; SMTP details are never shown here.
        sendingAddress: (conn?.email as string | undefined) ?? null,
        route: actor.level === 'super' ? (conn ? 'Your company SMTP connection (Mail setup)' : 'SampCrew’s own mail server (no company SMTP in Mail setup)') : 'Set by your Super Workspace',
        domain: actor.level === 'super' ? check : null,
      }));
    });
  }

  saveSender(body: { level: StudioLevel; fromName: string; replyTo: string; signature: string }) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      if (actor.level !== 'super') {
        requireCap(actor, 'sender');
        if (body.level !== actor.level) throw Errors.forbiddenCode('email_studio_not_allowed', 'You can only set the sender of your own workspace.');
      } else requireOn(actor);
      const s = await companySettings(tx);
      const senders = { ...s.senders, [body.level]: { fromName: body.fromName, replyTo: body.replyTo, signature: body.signature } };
      if (s.row) await tx.collection('email_studio_settings').updateOne({ id: s.row.id }, { $set: { senders, updated_by: actor.membershipId, updated_by_name: actor.label } });
      else await tx.collection('email_studio_settings').insert({ senders, updated_by: actor.membershipId, updated_by_name: actor.label });
      await this.audit.record(tx, { action: 'email_studio.sender_saved', resourceType: 'email_studio_settings', metadata: { level: body.level, fromName: body.fromName, replyTo: body.replyTo } });
      return { ok: true };
    });
  }

  /** Looks up SPF, DKIM and DMARC for the company's sending domain (public DNS) and keeps the answer. */
  checkDomain() {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const conn = await tx.collection('comm_smtp_connections').findOne({ is_default: true, status: 'active' }, { projection: { email: 1 } });
      if (!conn) throw Errors.badRequest('no_smtp', 'Set up your company SMTP in Mail setup first. Until then emails go out from SampCrew’s own server, which is already verified.');
      const domain = String(conn.email).split('@')[1]?.toLowerCase();
      if (!domain) throw Errors.badRequest('no_domain', 'The sending address has no domain.');
      const txt = async (name: string) => {
        try {
          return (await resolveTxt(name)).map((r) => r.join(''));
        } catch {
          return [] as string[];
        }
      };
      const notes: string[] = [];
      const spfRec = (await txt(domain)).find((r) => /^v=spf1/i.test(r));
      const dmarcRec = (await txt(`_dmarc.${domain}`)).find((r) => /^v=DMARC1/i.test(r));
      let dkimSel: string | null = null;
      for (const sel of DKIM_SELECTORS) {
        if ((await txt(`${sel}._domainkey.${domain}`)).some((r) => /v=DKIM1|k=rsa|p=/i.test(r))) {
          dkimSel = sel;
          break;
        }
      }
      if (!spfRec) notes.push(`Add an SPF record (TXT on ${domain}) that includes your mail provider, for example "v=spf1 include:_spf.google.com ~all" for Google Workspace.`);
      else if (/\+all/.test(spfRec)) notes.push('Your SPF record ends in +all, which lets anyone send as you. Use ~all or -all.');
      if (!dkimSel) notes.push('No DKIM key was found under the usual names. Switch on DKIM in your mail provider and add the TXT record it gives you (it may use a name we did not try).');
      if (!dmarcRec) notes.push(`Add a DMARC record (TXT on _dmarc.${domain}), for example "v=DMARC1; p=none; rua=mailto:dmarc@${domain}", then tighten to p=quarantine.`);
      const domainCheck = {
        name: domain,
        spf: spfRec ? 'ok' : 'missing',
        dkim: dkimSel ? `ok (${dkimSel})` : 'not found',
        dmarc: dmarcRec ? (/p=(quarantine|reject)/i.test(dmarcRec) ? 'ok' : 'ok (p=none)') : 'missing',
        checkedAt: new Date().toISOString(),
        notes,
      };
      const s = await companySettings(tx);
      if (s.row) await tx.collection('email_studio_settings').updateOne({ id: s.row.id }, { $set: { domain_check: domainCheck } });
      else await tx.collection('email_studio_settings').insert({ domain_check: domainCheck });
      await this.audit.record(tx, {
        action: 'email_studio.domain_checked',
        resourceType: 'email_studio_settings',
        metadata: { domain, spf: domainCheck.spf, dkim: domainCheck.dkim, dmarc: domainCheck.dmarc },
      });
      return domainCheck;
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Automation rules
  // -------------------------------------------------------------------------------------------------------------------

  private ruleScope(actor: StudioActor): Doc {
    return actor.level === 'super' ? {} : { scope: 'hr', owner_id: { $in: actor.hrGroups } };
  }

  rules(): Promise<StudioRuleView[]> {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'automation');
      const rows = await tx.collection('email_studio_rules').find(this.ruleScope(actor), { sort: { created_at: -1 } });
      const stats = rows.length
        ? await this.db.platform((p) =>
            p
              .collection('email_messages')
              .aggregate([
                { $match: { tenant_id: tx.tenantId, rule_id: { $in: rows.map((r) => r.id) } } },
                { $group: { _id: '$rule_id', sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $in: ['$status', ['failed', 'bounced']] }, 1, 0] } } } },
              ]),
          )
        : [];
      const out: StudioRuleView[] = [];
      for (const r of rows) {
        const st = stats.find((s) => (s.id ?? s._id) === r.id);
        const t = await templateById(tx, tx.tenantId, r.template_ref as string).catch(() => null);
        out.push({
          id: r.id as string,
          name: r.name as string,
          eventKey: r.event_key as string,
          eventName: studioEvent(r.event_key as string)?.name ?? (r.event_key as string),
          enabled: Boolean(r.enabled),
          sender: r.sender as 'super' | 'hr',
          recipients: r.recipients as StudioRuleView['recipients'],
          emails: (r.emails as string[]) ?? [],
          templateRef: r.template_ref as string,
          templateName: t?.name ?? 'Template deleted',
          conditions: (r.conditions as StudioRuleView['conditions']) ?? [],
          delayMinutes: (r.delay_minutes as number) ?? 0,
          repeatEveryHours: (r.repeat_every_hours as number) ?? 0,
          repeatTimes: (r.repeat_times as number) ?? 0,
          scope: r.scope as 'company' | 'hr',
          ownerId: (r.owner_id as string | null) ?? null,
          stats: { fired: (r.fired as number) ?? 0, sent: (st?.sent as number) ?? 0, failed: (st?.failed as number) ?? 0, lastAt: iso(r.last_fired_at) },
          updatedAt: iso(r.updated_at),
          updatedBy: (r.updated_by_name as string | undefined) ?? null,
        });
      }
      return out;
    });
  }

  private async checkRule(tx: TenantTx, actor: StudioActor, body: StudioRuleInput) {
    const e = studioEvent(body.eventKey);
    if (!e) throw Errors.badRequest('unknown_event', 'Pick the activity that starts the rule.');
    requireCategory(actor, e.category);
    if (!studioHasTrigger(e)) throw Errors.badRequest('no_trigger', `"${e.name}" has no automatic trigger in SampCrew yet, so a rule for it would never run.`);
    const t = await templateById(tx, tx.tenantId, body.templateRef);
    if (!t) throw Errors.badRequest('unknown_template', 'Pick the template the rule sends.');
    if (t.row && (t.scope === 'hr' || t.scope === 'personal') && !ownsTemplate(actor, t.scope, t.ownerId)) throw Errors.badRequest('unknown_template', 'Pick one of your own templates.');
    if (actor.level === 'hr' && body.recipients.includes('super')) throw Errors.forbiddenCode('email_studio_not_allowed', 'HR Workspace rules cannot email the Super Workspace.');
    if (actor.level === 'hr' && body.sender !== 'hr') body.sender = 'hr';
    return e;
  }

  createRule(body: StudioRuleInput) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'automation');
      if (actor.level === 'employee') throw Errors.forbiddenCode('email_studio_not_allowed', 'The Employee Workspace cannot create automation rules.');
      await this.checkRule(tx, actor, body);
      const row = await tx.collection('email_studio_rules').insert({
        ...this.ruleFields(body),
        scope: actor.level === 'super' ? 'company' : 'hr',
        owner_id: actor.level === 'super' ? null : (actor.hrGroups[0] ?? 'central'),
        fired: 0,
        sent: 0,
        failed: 0,
        created_by: actor.membershipId,
        updated_by: actor.membershipId,
        updated_by_name: actor.label,
      });
      await this.audit.record(tx, {
        action: 'email_studio.rule_created',
        resourceType: 'email_studio_rule',
        resourceId: row.id as string,
        metadata: { name: body.name, event: body.eventKey, enabled: body.enabled },
      });
      return { id: row.id as string };
    });
  }

  private ruleFields(b: StudioRuleInput) {
    return {
      name: b.name,
      event_key: b.eventKey,
      enabled: b.enabled,
      sender: b.sender,
      recipients: b.recipients,
      emails: b.emails.map((e) => e.toLowerCase()),
      template_ref: b.templateRef,
      conditions: b.conditions,
      delay_minutes: b.delayMinutes,
      repeat_every_hours: b.repeatEveryHours,
      repeat_times: b.repeatTimes,
    };
  }

  private async ownRule(tx: TenantTx, actor: StudioActor, id: string) {
    const r = await tx.collection('email_studio_rules').findOne({ id, ...this.ruleScope(actor) });
    if (!r) throw Errors.notFound('Automation rule');
    return r;
  }

  updateRule(id: string, body: StudioRuleInput) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'automation');
      const before = await this.ownRule(tx, actor, id);
      await this.checkRule(tx, actor, body);
      await tx.collection('email_studio_rules').updateOne({ id }, { $set: { ...this.ruleFields(body), updated_by: actor.membershipId, updated_by_name: actor.label } });
      await this.audit.record(tx, {
        action: 'email_studio.rule_updated',
        resourceType: 'email_studio_rule',
        resourceId: id,
        metadata: { name: body.name, enabledBefore: before.enabled, enabled: body.enabled },
      });
      return { ok: true };
    });
  }

  removeRule(id: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'automation');
      const r = await this.ownRule(tx, actor, id);
      await tx.collection('email_studio_rules').deleteOne({ id });
      await this.audit.record(tx, { action: 'email_studio.rule_deleted', resourceType: 'email_studio_rule', resourceId: id, metadata: { name: r.name } });
      return { ok: true };
    });
  }

  /** Runs the rule once now, as if its activity happened to oneself, and emails the result to one address. */
  testRule(id: string, to: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'automation');
      const r = await this.ownRule(tx, actor, id);
      const ev = await tx.collection('email_studio_events').insert({
        event_key: r.event_key,
        source: 'test',
        dedupe_key: `test:${randomToken(12)}`,
        occurred_at: new Date(),
        subject_membership_id: actor.membershipId,
        actor_membership_id: actor.membershipId,
        vars: {},
        status: 'done',
        processed_at: new Date(),
      });
      const queued = await this.engine.process(tx.tenantId, new Date(), { eventId: ev.id as string, ruleId: id, to });
      const ids = (
        await this.db.platform((p) =>
          p.collection('email_messages').find({ tenant_id: tx.tenantId, rule_id: id, dedupe_key: { $regex: `^rule:${id}:${ev.id as string}:` } }, { projection: { id: 1 } }),
        )
      ).map((m) => m.id as string);
      await this.audit.record(tx, { action: 'email_studio.rule_tested', resourceType: 'email_studio_rule', resourceId: id, metadata: { to } });
      return { queued, ids, note: queued ? null : 'The rule did not send: its conditions do not match your own details, or it sends nothing for this activity.' };
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Logs and analytics
  // -------------------------------------------------------------------------------------------------------------------

  /** Who sees which emails: the Super Workspace all, an HR Workspace its people's (company-wide HR: all), an employee their own. */
  private logScopeMatch(actor: StudioActor, includeOwnTests = false): Doc {
    if (actor.level === 'super') return {};
    if (actor.level === 'hr' && actor.caps.has('logs')) {
      if (actor.hrGroups.includes('central')) return {};
      return {
        $or: [
          { hr_workspace_id: { $in: actor.hrGroups } },
          { recipient_membership_id: actor.membershipId },
          ...(includeOwnTests ? [{ subject_membership_id: actor.membershipId, template: 'studio.test' }] : []),
        ],
      };
    }
    return {
      $or: [
        { recipient_membership_id: actor.membershipId },
        ...(includeOwnTests
          ? [
              { subject_membership_id: actor.membershipId, template: { $in: ['studio.test'] } },
              { subject_membership_id: actor.membershipId, rule_id: { $ne: null } },
            ]
          : []),
      ],
    };
  }

  private async reportScope(actor: StudioActor, tenantId: string) {
    if (actor.level !== 'super') requireCap(actor, 'logs');
    else requireOn(actor);
    return { tenant_id: tenantId, ...this.logScopeMatch(actor) };
  }

  logs(q: StudioLogQuery) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      const scope = await this.reportScope(actor, tx.tenantId);
      return this.db.platform((p) => logs(p, scope, q));
    });
  }

  analytics(q: StudioLogQuery) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      const scope = await this.reportScope(actor, tx.tenantId);
      const names = new Map((await tx.collection('hr_workspaces').find({}, { projection: { id: 1, name: 1 } })).map((w) => [w.id as string, w.name as string]));
      return this.db.platform((p) =>
        analytics(p, scope, q, { trackingOn: actor.tracking, workspaceNames: names, workspaceKey: 'hr_workspace_id', ruleScope: { tenant_id: tx.tenantId, ...this.ruleScope(actor) } }),
      );
    });
  }

  exportLogs(q: StudioLogQuery, format: 'csv' | 'xlsx') {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      const scope = await this.reportScope(actor, tx.tenantId);
      const file = await this.db.platform((p) => exportLogs(p, scope, q, format));
      await this.audit.record(tx, { action: 'email_studio.log_exported', resourceType: 'email_studio_settings', metadata: { format, from: q.from ?? null, to: q.to ?? null } });
      return file;
    });
  }

  // -------------------------------------------------------------------------------------------------------------------
  // My emails (every level): own history and unsubscribe preferences
  // -------------------------------------------------------------------------------------------------------------------

  private async myEmail(tx: TenantTx): Promise<string | null> {
    const p = await this.db.platform((pt: PlatformTx) => personVars(pt, tx.tenantId, 'UTC', { membershipId: requestContext.tenantActor().membershipId }));
    return p.email?.toLowerCase() ?? null;
  }

  myHistory(q: StudioLogQuery) {
    return this.db.tenant(async (tx) => {
      const email = await this.myEmail(tx);
      const me = requestContext.tenantActor().membershipId;
      return this.db.platform((p) => logs(p, { tenant_id: tx.tenantId, $or: [{ recipient_membership_id: me }, ...(email ? [{ to_email: email }] : [])] }, q));
    });
  }

  myPreferences() {
    return this.db.tenant(async (tx) => {
      const email = await this.myEmail(tx);
      const rows = email ? await tx.collection('email_studio_unsubscribes').find({ email }) : [];
      const off = new Set(rows.map((r) => r.category as string));
      return {
        email,
        categories: STUDIO_CATEGORIES.map((c) => {
          const events = STUDIO_EVENTS.filter((e) => e.category === c && !e.security && !e.essential);
          return { category: c, optional: events.length, subscribed: !off.has(c) };
        }).filter((c) => c.optional > 0),
      };
    });
  }

  saveMyPreferences(changes: { category: StudioCategory; subscribed: boolean }[]) {
    return this.db.tenant(async (tx) => {
      const email = await this.myEmail(tx);
      if (!email) throw Errors.badRequest('no_email', 'Your account has no email address.');
      for (const c of changes) {
        if (c.subscribed) await tx.collection('email_studio_unsubscribes').delete({ email, category: c.category });
        else if (!(await tx.collection('email_studio_unsubscribes').exists({ email, category: c.category })))
          await tx.collection('email_studio_unsubscribes').insert({ email, category: c.category, source: 'preferences' });
      }
      await this.audit.record(tx, { action: 'email_studio.preferences_saved', resourceType: 'membership', resourceId: requestContext.tenantActor().membershipId, metadata: { changes } });
      return this.myPreferencesIn(tx, email);
    });
  }

  private async myPreferencesIn(tx: TenantTx, email: string) {
    const rows = await tx.collection('email_studio_unsubscribes').find({ email });
    return { ok: true, unsubscribed: rows.map((r) => r.category as string) };
  }

  /** People the Super Workspace can preview emails as (name search). */
  people(q: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireSuper(actor);
      const rx = { $regex: q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      const emps = await tx
        .collection('employees')
        .find(
          { $or: [{ first_name: rx }, { last_name: rx }, { work_email: rx }], membership_id: { $ne: null } },
          { limit: 15, projection: { membership_id: 1, first_name: 1, last_name: 1, work_email: 1 } },
        );
      return emps.map((e) => ({ membershipId: e.membership_id as string, name: [e.first_name, e.last_name].filter(Boolean).join(' '), email: (e.work_email as string | null) ?? null }));
    });
  }

  /** The base (Console or built-in) template of a library email, used by "Reset to default" in the editor. */
  defaultOf(eventKey: string) {
    return this.db.tenant(async (tx) => {
      const actor = await this.actor(tx);
      requireCap(actor, 'view');
      const e = studioEvent(eventKey);
      if (!e) throw Errors.notFound('Email');
      requireCategory(actor, e.category);
      const t = await baseTemplate(tx, e);
      return { ...working(t), id: t.id, scope: t.scope };
    });
  }

  /** Default distribution, for the screens. */
  static defaults() {
    return DEFAULT_DISTRIBUTION;
  }
}
