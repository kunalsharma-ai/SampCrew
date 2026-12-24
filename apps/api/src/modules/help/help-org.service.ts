import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  HELP_CONTENT_STATUS_LABEL,
  type HelpArticleKind,
  type HelpAudience,
  type HelpContentStatus,
  type HelpOrgArticleInput,
  type HelpOrgArticleRow,
  type HelpOrgSettings,
  type HelpOrgSettingsRow,
} from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type AnyTx, type PlatformTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { memberIdentities } from '../communication/identity';
import { HelpContentService, troubleshootingView } from './help-content.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const LEVELS = ['super', 'hr', 'employee'] as const;
const DEFAULT: HelpOrgSettings = { publish: 'off', levels: [...LEVELS] };

const slugify = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'article';

export async function orgSettingsIn(tx: AnyTx, tenantId: string): Promise<HelpOrgSettings> {
  const row = await tx.collection('help_org_settings').findOne({ tenant_id: tenantId });
  return row ? { publish: row.publish, levels: (row.levels as HelpOrgSettings['levels']) ?? [...LEVELS] } : { ...DEFAULT };
}

/**
 * A company's own help content. The Console Admin team decides per company whether its Super Workspace may write help
 * (off, with approval, or directly) and for which levels. The Super Workspace then writes FAQs and guides that only its
 * own company sees, never touching SampCrew's articles: every read and write here is scoped to the company's own rows
 * (tenant_id), and global articles have none.
 */
@Injectable()
export class HelpOrgService {
  constructor(
    private readonly db: DatabaseService,
    private readonly content: HelpContentService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  // ------------------------------------------------------------------------------------------- Super Workspace

  /** Who is writing: must be the company's Super Workspace. Returns the company's settings and the writer's name. */
  private async writer() {
    return this.db.tenant(async (tx) => {
      const v = await this.content.tenantViewer(tx);
      if (v.level !== 'super') throw Errors.forbiddenCode('help_org_super_only', 'Only the Super Workspace can manage your company\'s help content');
      const settings = await orgSettingsIn(tx, tx.tenantId);
      const membershipId = requestContext.tenantActor().membershipId;
      const name = (await memberIdentities(tx, [membershipId])).get(membershipId)?.name ?? 'Super Workspace';
      return { tenantId: tx.tenantId, membershipId, name, settings };
    });
  }

  private async rows(tx: AnyTx, tenantId: string): Promise<HelpOrgArticleRow[]> {
    const arts = await tx.collection('help_articles').find({ tenant_id: tenantId, deleted_at: null }, { sort: { updated_at: -1 } });
    const catIds = [...new Set(arts.map((a) => a.category_id as string))];
    const cats = new Map((catIds.length ? await tx.collection('help_categories').find({ id: { $in: catIds } }, { projection: { name: 1 } }) : []).map((c) => [c.id as string, c.name as string]));
    const views = arts.length ? await tx.collection('help_activity').aggregate([{ $match: { tenant_id: tenantId, article_id: { $in: arts.map((a) => a.id) } } }, { $group: { _id: '$article_id', views: { $sum: '$views' } } }]) : [];
    const viewsOf = new Map(views.map((v) => [(v._id ?? v.id) as string, v.views as number]));
    return arts.map((a) => ({
      id: a.id, slug: a.slug, kind: a.kind as HelpArticleKind, title: a.title, status: a.status as HelpContentStatus, statusLabel: HELP_CONTENT_STATUS_LABEL[a.status as HelpContentStatus] ?? a.status,
      audiences: a.audiences ?? [], categoryName: cats.get(a.category_id) ?? '', reviewNote: a.review_note ?? null, version: (a.version as number) ?? 1,
      updatedAt: iso(a.updated_at ?? a.created_at)!, views: viewsOf.get(a.id) ?? 0,
    }));
  }

  /** The Company help page: what the company may do, its articles and the categories to file them under. */
  async manageHome() {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      const cats = await tx.collection('help_categories').find({ deleted_at: null, status: 'published', audiences: { $in: [...LEVELS] } }, { sort: { sort: 1, name: 1 }, projection: { name: 1, key: 1, parent_id: 1 } });
      return {
        settings: w.settings,
        articles: await this.rows(tx, w.tenantId),
        categories: cats.map((c) => ({ id: c.id as string, key: c.key as string, name: c.name as string, parentId: (c.parent_id as string | null) ?? null })),
      };
    });
  }

  async editorView(id: string) {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, tenant_id: w.tenantId, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      return {
        id: a.id, slug: a.slug, categoryId: a.category_id, kind: a.kind, title: a.title, summary: a.summary ?? '', body: a.body ?? '', steps: a.steps ?? [],
        audiences: a.audiences ?? [], feature: a.feature ?? null, keywords: a.keywords ?? [], notes: a.notes ?? '', faqs: a.faqs ?? [],
        troubleshooting: a.kind === 'troubleshooting' ? troubleshootingView(a.troubleshooting) : null, videoUrl: a.video_url ?? null, pinned: !!a.pinned,
        status: a.status as HelpContentStatus, statusLabel: HELP_CONTENT_STATUS_LABEL[a.status as HelpContentStatus], reviewNote: a.review_note ?? null, version: (a.version as number) ?? 1,
      };
    });
  }

  private async check(tx: PlatformTx, input: HelpOrgArticleInput, settings: HelpOrgSettings) {
    if (settings.publish === 'off') throw Errors.forbiddenCode('help_org_off', 'SampCrew has not switched on company help content for your company');
    const cat = await tx.collection('help_categories').findOne({ id: input.categoryId, deleted_at: null, status: 'published' });
    if (!cat || !(cat.audiences as string[]).some((x) => (LEVELS as readonly string[]).includes(x))) throw Errors.badRequest('invalid_category', 'Choose an existing category');
    const outside = input.audiences.filter((l) => !settings.levels.includes(l));
    if (outside.length) throw Errors.forbiddenCode('help_org_level', `Your company may not publish help for: ${outside.map((l) => (l === 'super' ? 'Super Workspace' : l === 'hr' ? 'HR Workspace' : 'Employee Workspace')).join(', ')}`);
    if (input.kind === 'guide' && !input.steps.length) throw Errors.badRequest('steps_required', 'Guides need at least one step');
    if (input.kind !== 'guide' && !input.body) throw Errors.badRequest('body_required', 'Write the answer');
  }

  /** Draft, sent for approval, or published (when the company may publish directly). */
  private nextStatus(action: 'draft' | 'submit', settings: HelpOrgSettings): HelpContentStatus {
    if (action === 'draft') return 'draft';
    return settings.publish === 'direct' ? 'published' : 'pending_review';
  }

  private row(input: HelpOrgArticleInput) {
    return {
      category_id: input.categoryId, kind: input.kind, title: input.title, summary: input.summary, body: input.body, steps: input.steps, audiences: input.audiences,
      feature: input.feature, permission: null, keywords: input.keywords, notes: input.notes, faqs: input.faqs, video_url: input.videoUrl, pinned: input.pinned,
      troubleshooting: input.kind === 'troubleshooting' && input.troubleshooting ? { symptoms: input.troubleshooting.symptoms, causes: input.troubleshooting.causes, resolution: input.troubleshooting.resolution, contact_when: input.troubleshooting.contactWhen } : null,
    };
  }

  private async afterSave(tx: PlatformTx, a: Doc, status: HelpContentStatus, w: { tenantId: string; name: string; membershipId: string }, created: boolean) {
    const action = status === 'published' ? 'published' : status === 'pending_review' ? 'submitted' : created ? 'created' : 'updated';
    await this.content.revise(tx, a, action, { name: w.name, membershipId: w.membershipId });
    await this.audit.record(tx, { tenantId: w.tenantId, action: `help.org_article_${action}`, resourceType: 'help_article', resourceId: a.id, changes: { title: a.title, status } });
    if (status === 'published') await this.content.announce(tx, a, created ? 'new' : 'updated');
  }

  async create(input: HelpOrgArticleInput) {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      await this.check(tx, input, w.settings);
      let slug = `${slugify(input.title)}-${randomBytes(3).toString('hex')}`;
      while (await tx.collection('help_articles').exists({ slug })) slug = `${slugify(input.title)}-${randomBytes(3).toString('hex')}`;
      const status = this.nextStatus(input.action, w.settings);
      const a = await tx.collection('help_articles').insert({
        ...this.row(input), slug, status, tenant_id: w.tenantId, version: 1, author_name: w.name, created_by_membership_id: w.membershipId, updated_by_membership_id: w.membershipId,
        featured: false, priority: 'normal', internal: false, target_tenant_ids: [], sort: 100, related: [],
        published_at: status === 'published' ? new Date() : null, submitted_at: status === 'pending_review' ? new Date() : null,
      });
      await this.afterSave(tx, a, status, w, true);
      return { id: a.id as string, status, statusLabel: HELP_CONTENT_STATUS_LABEL[status] };
    });
  }

  async update(id: string, input: HelpOrgArticleInput) {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, tenant_id: w.tenantId, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      await this.check(tx, input, w.settings);
      // A published article that is changed with approval needed goes back for approval (readers keep nothing half-reviewed).
      const status = input.action === 'draft' && a.status === 'published' && w.settings.publish === 'direct' ? 'published' : this.nextStatus(input.action, w.settings);
      const version = ((a.version as number) ?? 1) + 1;
      await tx.collection('help_articles').updateOne(
        { id, tenant_id: w.tenantId },
        { $set: { ...this.row(input), status, version, review_note: null, updated_by_membership_id: w.membershipId, ...(status === 'published' && a.status !== 'published' ? { published_at: new Date() } : {}), ...(status === 'pending_review' ? { submitted_at: new Date() } : {}) } },
      );
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      await this.afterSave(tx, after, status, w, false);
      return { ok: true, status, statusLabel: HELP_CONTENT_STATUS_LABEL[status], version };
    });
  }

  /** Unpublish (back to draft) or archive the company's own article. */
  async setStatus(id: string, status: 'draft' | 'archived') {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, tenant_id: w.tenantId, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      await tx.collection('help_articles').updateOne({ id, tenant_id: w.tenantId }, { $set: { status, ...(status === 'archived' ? { archived_at: new Date() } : {}), updated_by_membership_id: w.membershipId } });
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      await this.content.revise(tx, after, status === 'archived' ? 'archived' : 'unpublished', { name: w.name, membershipId: w.membershipId });
      await this.audit.record(tx, { tenantId: w.tenantId, action: `help.org_article_${status === 'archived' ? 'archived' : 'unpublished'}`, resourceType: 'help_article', resourceId: id, changes: { from: a.status, to: status } });
      return { ok: true };
    });
  }

  async remove(id: string) {
    const w = await this.writer();
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, tenant_id: w.tenantId, deleted_at: null });
      if (!a) throw Errors.notFound('Help article');
      await tx.collection('help_articles').updateOne({ id, tenant_id: w.tenantId }, { $set: { deleted_at: new Date(), status: 'archived' } });
      await this.audit.record(tx, { tenantId: w.tenantId, action: 'help.org_article_deleted', resourceType: 'help_article', resourceId: id, changes: { title: a.title } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------------------------------- Console

  orgSettingsList(): Promise<HelpOrgSettingsRow[]> {
    return this.db.platform(async (tx) => {
      const tenants = await tx.collection('tenants').find({}, { projection: { name: 1 }, sort: { name: 1 } });
      const settings = new Map((await tx.collection('help_org_settings').find({})).map((r) => [r.tenant_id as string, r]));
      const counts = await tx.collection('help_articles').aggregate([{ $match: { tenant_id: { $ne: null }, deleted_at: null } }, { $group: { _id: '$tenant_id', n: { $sum: 1 }, waiting: { $sum: { $cond: [{ $eq: ['$status', 'pending_review'] }, 1, 0] } } } }]);
      const byTenant = new Map(counts.map((c) => [(c._id ?? c.id) as string, c]));
      return tenants.map((t) => {
        const s = settings.get(t.id);
        return {
          tenantId: t.id, name: t.name, publish: (s?.publish as HelpOrgSettings['publish']) ?? 'off', levels: (s?.levels as HelpOrgSettings['levels']) ?? [...LEVELS],
          articles: (byTenant.get(t.id)?.n as number) ?? 0, waiting: (byTenant.get(t.id)?.waiting as number) ?? 0,
        };
      });
    });
  }

  setOrgSettings(tenantId: string, input: HelpOrgSettings) {
    return this.db.platform(async (tx) => {
      if (!(await tx.collection('tenants').exists({ id: tenantId }))) throw Errors.notFound('Company');
      const before = await orgSettingsIn(tx, tenantId);
      const adminId = requestContext.platformActor().adminId;
      await tx.collection('help_org_settings').upsert({ tenant_id: tenantId }, { tenant_id: tenantId, publish: input.publish, levels: input.levels, updated_by_admin_id: adminId }, { $set: { publish: input.publish, levels: input.levels, updated_by_admin_id: adminId } });
      await this.audit.record(tx, { tenantId, action: 'help.org_settings_updated', resourceType: 'help_org_settings', resourceId: tenantId, changes: { from: before, to: input } });
      return input;
    });
  }

  /** Company articles waiting for the Console Admin team's approval, oldest first. */
  reviewQueue() {
    return this.db.platform(async (tx) => {
      const arts = await tx.collection('help_articles').find({ status: 'pending_review', deleted_at: null, tenant_id: { $ne: null } }, { sort: { submitted_at: 1 } });
      const tenantIds = [...new Set(arts.map((a) => a.tenant_id as string))];
      const names = new Map((tenantIds.length ? await tx.collection('tenants').find({ id: { $in: tenantIds } }, { projection: { name: 1 } }) : []).map((t) => [t.id as string, t.name as string]));
      return arts.map((a) => ({
        id: a.id as string, title: a.title as string, kind: a.kind as HelpArticleKind, audiences: (a.audiences as HelpAudience[]) ?? [], company: { id: a.tenant_id as string, name: names.get(a.tenant_id) ?? 'Company' },
        author: (a.author_name as string) ?? null, version: (a.version as number) ?? 1, submittedAt: iso(a.submitted_at ?? a.updated_at),
      }));
    });
  }

  review(id: string, approve: boolean, note: string | null) {
    return this.db.platform(async (tx) => {
      const a = await tx.collection('help_articles').findOne({ id, status: 'pending_review', deleted_at: null, tenant_id: { $ne: null } });
      if (!a) throw Errors.notFound('Article waiting for approval');
      if (!approve && !note) throw Errors.badRequest('note_required', 'Say what needs to change');
      const adminId = requestContext.platformActor().adminId;
      const status = approve ? 'published' : 'draft';
      await tx.collection('help_articles').updateOne({ id }, { $set: { status, review_note: note, reviewed_by_admin_id: adminId, ...(approve ? { published_at: new Date() } : {}) } });
      const after = (await tx.collection('help_articles').findOne({ id }))!;
      const admin = await tx.collection('platform_admins').findOne({ id: adminId }, { projection: { full_name: 1 } });
      await this.content.revise(tx, after, approve ? 'approved' : 'rejected', { name: (admin?.full_name as string) ?? 'Console Admin', adminId }, note);
      await this.audit.record(tx, { tenantId: a.tenant_id, action: approve ? 'help.org_article_approved' : 'help.org_article_rejected', resourceType: 'help_article', resourceId: id, changes: { note } });
      if (a.created_by_membership_id || a.updated_by_membership_id) {
        await this.notifications.notify(tx, {
          membershipIds: [...new Set([a.created_by_membership_id, a.updated_by_membership_id].filter(Boolean))] as string[],
          kind: approve ? 'help.article_approved' : 'help.article_returned', category: 'system',
          title: approve ? `Published: ${a.title}` : `Sent back: ${a.title}`, body: note ?? undefined, link: `/help/manage?article=${id}`,
          dedupeKey: `help-review:${id}:${after.version ?? 1}`, resource: { type: 'help_article', id },
        });
      }
      if (approve) await this.content.announce(tx, after, 'new');
      return { ok: true, status };
    });
  }
}
