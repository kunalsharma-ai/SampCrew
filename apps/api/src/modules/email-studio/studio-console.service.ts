import { Inject, Injectable } from '@nestjs/common';
import {
  STUDIO_EVENTS,
  STUDIO_SAMPLE_VARS,
  renderStudioEmail,
  studioEvent,
  studioTriggerLabel,
  unknownVariables,
  type StudioBrand,
  type StudioCompanyInput,
  type StudioLogQuery,
  type StudioPlatformInput,
  type StudioTemplateBody,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { artBaseUrl, builtIn, companyOverride, consoleBrand, effectiveRules, forgetRules, fromRow, platformStudio, type Doc } from './studio-core';
import { analytics, exportLogs, logs } from './studio-reports';

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

/**
 * Email Studio in the Console (SAMPLEDGE): the switch for everyone, what each level may be given, branding of
 * SampCrew's own emails, per-company access and limits, default templates for every company, delivery across
 * companies and the audit trail.
 */
@Injectable()
export class StudioConsoleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private who() {
    const a = requestContext.platformActor();
    return { id: a.adminId, label: a.label };
  }

  settings() {
    return this.db.platform(async (tx) => {
      const p = await platformStudio(tx);
      const row = await tx.collection('platform_email_studio').findOne({ key: 'global' });
      return { ...p, updatedAt: iso(row?.updated_at), updatedBy: (row?.updated_by as string | undefined) ?? null };
    });
  }

  saveSettings(body: StudioPlatformInput & { brand?: Partial<StudioBrand> }) {
    return this.db.platform(async (tx) => {
      const before = await platformStudio(tx);
      const data = { ...before, ...body, brand: { ...before.brand, ...(body.brand ?? {}) } };
      await this.put(tx, 'global', data);
      await this.audit.record(tx, { action: 'email_studio.console_settings_saved', resourceType: 'platform_email_studio', tenantId: null, changes: { before, after: data } });
      forgetRules();
      return data;
    });
  }

  private async put(tx: PlatformTx, key: string, data: Doc) {
    const row = await tx.collection('platform_email_studio').findOne({ key });
    if (row) await tx.collection('platform_email_studio').updateOne({ id: row.id }, { $set: { data, updated_by: this.who().label } });
    else await tx.collection('platform_email_studio').insert({ key, data, updated_by: this.who().label });
  }

  /** Every company: whether Email Studio is on for it and why, its overrides, and its last 30 days of email. */
  async companies() {
    const tenants = await this.db.platform((tx) => tx.collection('tenants').find({ status: { $nin: ['deleted'] } }, { projection: { id: 1, name: 1, status: 1 }, sort: { name: 1 } }));
    const counts = await this.db.platform((tx) =>
      tx
        .collection('email_messages')
        .aggregate([
          { $match: { created_at: { $gte: new Date(Date.now() - 30 * 86_400_000) }, tenant_id: { $ne: null } } },
          { $group: { _id: '$tenant_id', sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $in: ['$status', ['failed', 'bounced']] }, 1, 0] } } } },
        ]),
    );
    const out = [];
    for (const t of tenants) {
      const rules = await effectiveRules(this.db, t.id as string).catch(() => null);
      const o = await this.db.platform((tx) => companyOverride(tx, t.id as string));
      const n = counts.find((c) => (c.id ?? c._id) === t.id);
      out.push({
        id: t.id as string,
        name: t.name as string,
        status: t.status as string,
        on: Boolean(rules?.on),
        reason: rules?.reason ?? null,
        override: o,
        sent30d: (n?.sent as number) ?? 0,
        failed30d: (n?.failed as number) ?? 0,
      });
    }
    return out;
  }

  saveCompany(tenantId: string, body: StudioCompanyInput) {
    return this.db.platform(async (tx) => {
      const tenant = await tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1 } });
      if (!tenant) throw Errors.notFound('Company');
      const before = await companyOverride(tx, tenantId);
      await this.put(tx, `company:${tenantId}`, body);
      await this.audit.record(tx, { action: 'email_studio.company_access_saved', resourceType: 'tenant', resourceId: tenantId, tenantId, changes: { before, after: body } });
      forgetRules(tenantId);
      return { ok: true };
    });
  }

  // ---- default templates (used by every company that has not made its own) -------------------------------------

  templates() {
    return this.db.platform(async (tx) => {
      const rows = await tx.collection('platform_email_templates').find({});
      return STUDIO_EVENTS.map((e) => {
        const r = rows.find((x) => x.event_key === e.key);
        return {
          key: e.key,
          category: e.category,
          name: e.name,
          audience: e.audience,
          security: e.security,
          trigger: studioTriggerLabel(e),
          design: (r?.design as string | undefined) ?? e.design,
          custom: Boolean(r),
          status: (r?.status as string | undefined) ?? 'built_in',
          updatedAt: iso(r?.updated_at),
          updatedBy: (r?.updated_by as string | undefined) ?? null,
        };
      });
    });
  }

  template(eventKey: string) {
    const e = studioEvent(eventKey);
    if (!e) throw Errors.notFound('Email');
    return this.db.platform(async (tx) => {
      const r = await tx.collection('platform_email_templates').findOne({ event_key: e.key });
      const t = r ? fromRow(r, 'console') : builtIn(e);
      return {
        eventKey: e.key,
        category: e.category,
        name: t.name,
        subject: t.subject,
        preheader: t.preheader,
        design: t.design,
        useBrandColours: t.useBrandColours,
        blocks: t.blocks,
        html: t.html,
        status: r ? (r.status as string) : 'built_in',
        version: t.version,
        custom: Boolean(r),
      };
    });
  }

  saveTemplate(eventKey: string, body: StudioTemplateBody & { status: 'draft' | 'active' | 'inactive' }) {
    const e = studioEvent(eventKey);
    if (!e) throw Errors.notFound('Email');
    const unknown = unknownVariables([body.subject, body.preheader, body.html ?? '', JSON.stringify(body.blocks)].join(' '));
    if (unknown.length) throw Errors.badRequest('unknown_variable', `These variables do not exist: ${unknown.map((u) => `{{${u}}}`).join(', ')}.`);
    return this.db.platform(async (tx) => {
      const r = await tx.collection('platform_email_templates').findOne({ event_key: e.key });
      const fields = {
        name: body.name,
        subject: body.subject,
        preheader: body.preheader,
        design: body.design,
        use_brand_colours: body.useBrandColours,
        blocks: body.blocks,
        html: body.html,
        status: body.status,
        updated_by: this.who().label,
      };
      if (r) await tx.collection('platform_email_templates').updateOne({ id: r.id }, { $set: { ...fields, version: ((r.version as number) ?? 1) + 1 } });
      else await tx.collection('platform_email_templates').insert({ ...fields, event_key: e.key, category: e.category, version: 1 });
      await this.audit.record(tx, {
        action: 'email_studio.default_template_saved',
        resourceType: 'platform_email_template',
        resourceId: e.key,
        tenantId: null,
        metadata: { status: body.status, design: body.design },
      });
      return { ok: true };
    });
  }

  resetTemplate(eventKey: string) {
    return this.db.platform(async (tx) => {
      await tx.collection('platform_email_templates').deleteOne({ event_key: eventKey });
      await this.audit.record(tx, { action: 'email_studio.default_template_reset', resourceType: 'platform_email_template', resourceId: eventKey, tenantId: null });
      return { ok: true };
    });
  }

  preview(body: StudioTemplateBody & { eventKey?: string | null }) {
    return this.db.platform(async (tx) => {
      const brand = consoleBrand(await platformStudio(tx));
      const out = renderStudioEmail({
        ...body,
        vars: { ...STUDIO_SAMPLE_VARS },
        brand,
        artBaseUrl: artBaseUrl(this.config),
        messageHtml: '<p style="margin:0">This is where SampCrew puts the details of the activity.</p>',
        unsubscribeUrl: '#',
        footerNote: 'This email was sent to priya@example.com by Acme Ltd through SampCrew.',
      });
      return { ...out, unknown: unknownVariables([body.subject, body.preheader, body.html ?? '', JSON.stringify(body.blocks)].join(' ')) };
    });
  }

  // ---- reports across companies ----------------------------------------------------------------------------------

  private async names() {
    return new Map((await this.db.platform((tx) => tx.collection('tenants').find({}, { projection: { id: 1, name: 1 } }))).map((t) => [t.id as string, t.name as string]));
  }

  private scope(q: StudioLogQuery): Doc {
    return q.tenantId ? { tenant_id: q.tenantId === 'none' ? null : q.tenantId } : {};
  }

  async logs(q: StudioLogQuery) {
    const names = await this.names();
    return this.db.platform((tx) => logs(tx, this.scope(q), q, names));
  }

  async analytics(q: StudioLogQuery) {
    const names = await this.names();
    return this.db.platform((tx) => analytics(tx, this.scope(q), q, { trackingOn: true, workspaceNames: names, workspaceKey: 'tenant_id', ruleScope: q.tenantId ? { tenant_id: q.tenantId } : {} }));
  }

  async exportLogs(q: StudioLogQuery, format: 'csv' | 'xlsx') {
    const names = await this.names();
    const file = await this.db.platform((tx) => exportLogs(tx, this.scope(q), q, format, names));
    await this.db.platform((tx) =>
      this.audit.record(tx, { action: 'email_studio.console_log_exported', resourceType: 'platform_email_studio', tenantId: null, metadata: { format, company: q.tenantId ?? null } }),
    );
    return file;
  }

  /** Every Email Studio change, in every company and the Console, newest first. */
  async auditTrail(page = 1) {
    const names = await this.names();
    return this.db.platform(async (tx) => {
      const f = { action: { $regex: '^email_studio\\.' } };
      const rows = await tx.collection('audit_events').find(f, { sort: { created_at: -1 }, skip: (page - 1) * 50, limit: 50 });
      const total = await tx.collection('audit_events').count(f);
      return {
        total,
        page,
        rows: rows.map((r) => ({
          id: r.id as string,
          at: iso(r.created_at)!,
          action: r.action as string,
          company: r.tenant_id ? (names.get(r.tenant_id as string) ?? null) : null,
          actor: (r.actor_label as string | undefined) ?? (r.actor_id as string | undefined) ?? null,
          resource: (r.resource_type as string) ?? null,
          details: (r.metadata ?? r.changes ?? null) as Doc | null,
        })),
      };
    });
  }
}
