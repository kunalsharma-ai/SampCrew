import { Injectable } from '@nestjs/common';
import {
  HELP_NOTICE_DONE,
  HELP_NOTICE_KIND_LABEL,
  HELP_NOTICE_STATE_LABEL,
  type HelpAudience,
  type HelpNoticeAdminView,
  type HelpNoticeInput,
  type HelpNoticeKind,
  type HelpNoticeSeverity,
  type HelpNoticeState,
  type HelpNoticeView,
  type HelpWalkthroughForPage,
  type HelpWalkthroughInput,
  type HelpWalkthroughStep,
  type HelpWalkthroughView,
} from '@crew/contracts';
import { mongo } from '@crew/db';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type AnyTx, type PlatformTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { NotificationService } from '../../platform/notify/notification.service';
import { HelpContentService, membersAtLevels, type HelpViewer } from './help-content.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
/** Finished notices stay under "Past notices" this long. */
const PAST_DAYS = 30;

function noticeView(n: Doc): HelpNoticeView {
  const state = n.state as HelpNoticeState;
  const done = HELP_NOTICE_DONE.includes(state);
  const now = Date.now();
  const started = !n.starts_at || new Date(n.starts_at).getTime() <= now;
  const ended = !!n.ends_at && new Date(n.ends_at).getTime() <= now;
  return {
    id: n.id,
    kind: n.kind as HelpNoticeKind,
    kindLabel: HELP_NOTICE_KIND_LABEL[n.kind as HelpNoticeKind],
    title: n.title,
    body: n.body ?? '',
    state,
    stateLabel: HELP_NOTICE_STATE_LABEL[state],
    severity: (n.severity as HelpNoticeSeverity) ?? 'minor',
    modules: (n.modules as string[]) ?? [],
    // Maintenance announced ahead is current (people plan around it); a finished or ended notice is not.
    active: !done && !ended && (started || n.kind === 'maintenance'),
    banner: !!n.banner,
    startsAt: iso(n.starts_at),
    endsAt: iso(n.ends_at),
    articleSlug: n.article_slug ?? null,
    updates: ((n.updates as Doc[]) ?? []).map((u) => ({ state: u.state, stateLabel: HELP_NOTICE_STATE_LABEL[u.state as HelpNoticeState], text: u.text, at: iso(u.at)! })).reverse(),
    updatedAt: iso(n.updated_at ?? n.created_at)!,
    createdAt: iso(n.created_at)!,
  };
}

function walkthroughView(w: Doc): HelpWalkthroughView {
  return {
    id: w.id,
    key: w.key,
    title: w.title,
    route: w.route,
    feature: w.feature ?? null,
    audiences: w.audiences ?? [],
    steps: (w.steps as HelpWalkthroughStep[]) ?? [],
    version: (w.version as number) ?? 1,
    active: w.active !== false,
    builtin: !!w.builtin_key,
  };
}

/** The walkthrough for a page: the active one whose route is the page or the closest page above it. */
function matchRoute(route: string, path: string) {
  return path === route || path.startsWith(route.endsWith('/') ? route : `${route}/`);
}

/**
 * Known Issues & Maintenance notices (Console Admin team → everyone it concerns) and first-use walkthroughs.
 */
@Injectable()
export class HelpNoticesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly content: HelpContentService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  // ------------------------------------------------------------------------------------------- notices: readers

  /** Notices for a reader, current first, then the past ones (finished in the last 30 days). */
  async noticesIn(tx: AnyTx, v: HelpViewer): Promise<HelpNoticeView[]> {
    const since = new Date(Date.now() - PAST_DAYS * 86_400_000);
    const rows = await tx.collection('help_notices').find({ published: true, deleted_at: null, audiences: { $in: v.audiences }, updated_at: { $gte: since } }, { sort: { updated_at: -1 }, limit: 100 });
    const mine = rows.filter((n) => {
      const t = (n.target_tenant_ids as string[]) ?? [];
      if (!t.length) return true;
      return v.level === 'console' || (!!v.tenantId && t.includes(v.tenantId));
    });
    const views = mine.map(noticeView);
    return [...views.filter((n) => n.active), ...views.filter((n) => !n.active)];
  }

  async notices(): Promise<HelpNoticeView[]> {
    return this.db.tenant(async (tx) => this.noticesIn(tx, await this.content.tenantViewer(tx)));
  }

  consoleNotices(): Promise<HelpNoticeView[]> {
    return this.db.platform((tx) => this.noticesIn(tx, this.content.consoleViewer()));
  }

  publicNotices(): Promise<HelpNoticeView[]> {
    return this.db.platform((tx) => this.noticesIn(tx, this.content.publicViewer()));
  }

  // ------------------------------------------------------------------------------------------- notices: Console

  private adminView(n: Doc): HelpNoticeAdminView {
    return { ...noticeView(n), audiences: n.audiences ?? [], targetTenantIds: n.target_tenant_ids ?? [], published: !!n.published };
  }

  noticeList(): Promise<HelpNoticeAdminView[]> {
    return this.db.platform(async (tx) => (await tx.collection('help_notices').find({ deleted_at: null }, { sort: { updated_at: -1 }, limit: 500 })).map((n) => this.adminView(n)));
  }

  private async checkNotice(tx: PlatformTx, input: HelpNoticeInput) {
    const ids = [...new Set(input.targetTenantIds)];
    if (ids.length) {
      if ((await tx.collection('tenants').count({ id: { $in: ids } })) !== ids.length) throw Errors.badRequest('invalid_company', 'Choose companies that exist');
      if (input.audiences.includes('public')) throw Errors.badRequest('public_targeted', 'The public page is for everyone: remove "Everyone (public)" or the chosen companies');
    }
    if (input.startsAt && input.endsAt && new Date(input.endsAt) <= new Date(input.startsAt)) throw Errors.badRequest('ends_before_start', 'The end must be after the start');
    if (input.articleSlug && !(await tx.collection('help_articles').exists({ slug: input.articleSlug, deleted_at: null, tenant_id: null })))
      throw Errors.badRequest('invalid_article', 'Link an existing SampCrew help article');
  }

  private row(input: HelpNoticeInput) {
    return {
      kind: input.kind, title: input.title, body: input.body, state: input.state, severity: input.severity, modules: input.modules, audiences: input.audiences,
      target_tenant_ids: [...new Set(input.targetTenantIds)], starts_at: input.startsAt ? new Date(input.startsAt) : null, ends_at: input.endsAt ? new Date(input.endsAt) : null,
      banner: input.banner, published: input.published, article_slug: input.articleSlug,
    };
  }

  /** In-app notification to everyone the notice is for (Super, HR and Employee Workspace levels, in the companies it targets). */
  private async notify(tx: PlatformTx, n: Doc, title: string) {
    const levels = (n.audiences as HelpAudience[]).filter((x): x is 'super' | 'hr' | 'employee' => x === 'super' || x === 'hr' || x === 'employee');
    if (!levels.length || !n.published) return 0;
    const tenantIds: string[] = (n.target_tenant_ids as string[])?.length ? n.target_tenant_ids : await tx.collection('tenants').distinct<string>('id', { status: { $in: ['active', 'trial', 'trialing'] } });
    let sent = 0;
    for (const tenantId of tenantIds.slice(0, 1000)) {
      const ids = await membersAtLevels(tx, tenantId, levels);
      if (!ids.length) continue;
      sent += await this.notifications.notify(tx, {
        membershipIds: ids.slice(0, 5000), kind: 'help.notice', category: 'system', title, body: n.body ? String(n.body).slice(0, 280) : undefined,
        link: '/help/status', dedupeKey: `help-notice:${n.id}:${((n.updates as unknown[]) ?? []).length}`, resource: { type: 'help_notice', id: n.id },
      });
    }
    return sent;
  }

  createNotice(input: HelpNoticeInput) {
    return this.db.platform(async (tx) => {
      await this.checkNotice(tx, input);
      const adminId = requestContext.platformActor().adminId;
      const row = await tx.collection('help_notices').insert({ ...this.row(input), created_by_admin_id: adminId, updates: [{ state: input.state, text: input.body || HELP_NOTICE_STATE_LABEL[input.state], at: new Date() }] });
      await this.audit.record(tx, { tenantId: null, action: 'help.notice_created', resourceType: 'help_notice', resourceId: row.id, changes: { kind: input.kind, title: input.title, state: input.state, published: input.published } });
      if (input.notify) await this.notify(tx, row, `${HELP_NOTICE_KIND_LABEL[input.kind]}: ${input.title}`);
      return this.adminView(row);
    });
  }

  updateNotice(id: string, input: HelpNoticeInput) {
    return this.db.platform(async (tx) => {
      const n = await tx.collection('help_notices').findOne({ id, deleted_at: null });
      if (!n) throw Errors.notFound('Notice');
      await this.checkNotice(tx, input);
      const updates = (n.updates as Doc[]) ?? [];
      // A change of state is part of its timeline.
      if (n.state !== input.state) updates.push({ state: input.state, text: HELP_NOTICE_STATE_LABEL[input.state], at: new Date() });
      await tx.collection('help_notices').updateOne({ id }, { $set: { ...this.row(input), updates } });
      const after = (await tx.collection('help_notices').findOne({ id }))!;
      await this.audit.record(tx, { tenantId: null, action: 'help.notice_updated', resourceType: 'help_notice', resourceId: id, changes: { from: { title: n.title, state: n.state, published: n.published }, to: { title: input.title, state: input.state, published: input.published } } });
      if (input.notify) await this.notify(tx, after, `${HELP_NOTICE_KIND_LABEL[input.kind]} ${HELP_NOTICE_DONE.includes(input.state) ? 'resolved' : 'updated'}: ${input.title}`);
      return this.adminView(after);
    });
  }

  /** A line on the notice's timeline ("Fix released, monitoring: …"), optionally changing its state. */
  addNoticeUpdate(id: string, u: { state: HelpNoticeState; text: string; notify: boolean }) {
    return this.db.platform(async (tx) => {
      const n = await tx.collection('help_notices').findOne({ id, deleted_at: null });
      if (!n) throw Errors.notFound('Notice');
      const updates = [...((n.updates as Doc[]) ?? []), { state: u.state, text: u.text, at: new Date() }];
      await tx.collection('help_notices').updateOne({ id }, { $set: { state: u.state, updates } });
      const after = (await tx.collection('help_notices').findOne({ id }))!;
      await this.audit.record(tx, { tenantId: null, action: 'help.notice_progress', resourceType: 'help_notice', resourceId: id, changes: { from: n.state, to: u.state, text: u.text } });
      if (u.notify) await this.notify(tx, after, `${HELP_NOTICE_STATE_LABEL[u.state]}: ${n.title}`);
      return this.adminView(after);
    });
  }

  deleteNotice(id: string) {
    return this.db.platform(async (tx) => {
      const n = await tx.collection('help_notices').findOne({ id, deleted_at: null });
      if (!n) throw Errors.notFound('Notice');
      await tx.collection('help_notices').updateOne({ id }, { $set: { deleted_at: new Date(), published: false } });
      await this.audit.record(tx, { tenantId: null, action: 'help.notice_deleted', resourceType: 'help_notice', resourceId: id, changes: { title: n.title } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------------------------------- walkthroughs: people

  private async walkthroughsFor(tx: AnyTx, v: HelpViewer) {
    const rows = await tx.collection('help_walkthroughs').find({ deleted_at: null, active: true }, { sort: { route: 1 } });
    return rows.filter((w) => (w.audiences ?? []).includes(v.level) && (!v.features || !w.feature || v.features.has(w.feature)));
  }

  /** The walkthrough for the page someone just opened, and whether they already went through this version. */
  forPage(path: string): Promise<HelpWalkthroughForPage> {
    return this.db.tenant(async (tx) => {
      const v = await this.content.tenantViewer(tx);
      const list = (await this.walkthroughsFor(tx, v)).filter((w) => matchRoute(w.route, path)).sort((a, b) => String(b.route).length - String(a.route).length);
      const w = list[0];
      if (!w) return { walkthrough: null, seen: true };
      const done = await tx.collection('help_walkthrough_progress').findOne({ membership_id: requestContext.tenantActor().membershipId, key: w.key });
      return { walkthrough: walkthroughView(w), seen: !!done && (done.version as number) >= ((w.version as number) ?? 1) };
    });
  }

  /** Every walkthrough the person can take (Help centre: "Walkthroughs", to replay one). */
  mine(): Promise<(HelpWalkthroughView & { seen: boolean })[]> {
    return this.db.tenant(async (tx) => {
      const v = await this.content.tenantViewer(tx);
      const list = await this.walkthroughsFor(tx, v);
      const progress = await tx.collection('help_walkthrough_progress').find({ membership_id: requestContext.tenantActor().membershipId });
      const seen = new Map(progress.map((p) => [p.key as string, p.version as number]));
      return list.map((w) => ({ ...walkthroughView(w), seen: (seen.get(w.key) ?? 0) >= ((w.version as number) ?? 1) }));
    });
  }

  done(key: string, version: number, outcome: 'completed' | 'dismissed') {
    return this.db.tenant(async (tx) => {
      const membershipId = requestContext.tenantActor().membershipId;
      await tx.collection('help_walkthrough_progress').upsert({ membership_id: membershipId, key }, { membership_id: membershipId, key, version, outcome }, { $set: { version, outcome } });
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------------------------------- walkthroughs: Console

  walkthroughList(): Promise<HelpWalkthroughView[]> {
    return this.db.platform(async (tx) => (await tx.collection('help_walkthroughs').find({ deleted_at: null }, { sort: { route: 1 } })).map(walkthroughView));
  }

  createWalkthrough(input: HelpWalkthroughInput) {
    return this.db.platform(async (tx) => {
      if (await tx.collection('help_walkthroughs').exists({ key: input.key })) throw Errors.conflict('key_taken', 'Another walkthrough already uses this key');
      const row = await tx.collection('help_walkthroughs').insert({ key: input.key, title: input.title, route: input.route, feature: input.feature, audiences: input.audiences, steps: input.steps, active: input.active, version: 1 });
      await this.audit.record(tx, { tenantId: null, action: 'help.walkthrough_created', resourceType: 'help_walkthrough', resourceId: row.id, changes: { key: input.key, route: input.route } });
      return walkthroughView(row);
    });
  }

  updateWalkthrough(id: string, input: HelpWalkthroughInput) {
    return this.db.platform(async (tx) => {
      const w = await tx.collection('help_walkthroughs').findOne({ id, deleted_at: null });
      if (!w) throw Errors.notFound('Walkthrough');
      if (input.key !== w.key && (await tx.collection('help_walkthroughs').exists({ key: input.key }))) throw Errors.conflict('key_taken', 'Another walkthrough already uses this key');
      const stepsChanged = JSON.stringify(w.steps ?? []) !== JSON.stringify(input.steps);
      const version = ((w.version as number) ?? 1) + (stepsChanged ? 1 : 0);
      await tx.collection('help_walkthroughs').updateOne({ id }, { $set: { key: input.key, title: input.title, route: input.route, feature: input.feature, audiences: input.audiences, steps: input.steps, active: input.active, version, customised_at: new Date() } });
      await this.audit.record(tx, { tenantId: null, action: 'help.walkthrough_updated', resourceType: 'help_walkthrough', resourceId: id, changes: { key: input.key, version, active: input.active } });
      return walkthroughView((await tx.collection('help_walkthroughs').findOne({ id }))!);
    });
  }

  deleteWalkthrough(id: string) {
    return this.db.platform(async (tx) => {
      const w = await tx.collection('help_walkthroughs').findOne({ id, deleted_at: null });
      if (!w) throw Errors.notFound('Walkthrough');
      // Built-in ones stay deleted (the next SampCrew update does not bring them back).
      if (w.builtin_key) await tx.collection('help_walkthroughs').updateOne({ id }, { $set: { deleted_at: new Date(), active: false } });
      else await tx.collection('help_walkthroughs').deleteOne({ id });
      await this.audit.record(tx, { tenantId: null, action: 'help.walkthrough_deleted', resourceType: 'help_walkthrough', resourceId: id, changes: { key: w.key } });
      return { ok: true };
    });
  }

  /** How many built-in walkthroughs come with SampCrew (for the Console's "built-in" note). */
  builtinCount() {
    return mongo.HELP_WALKTHROUGHS.length;
  }
}
