import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { mongo } from '@crew/db';
import { clientsQuery, CLIENT_STATUS_LABEL, consoleAuditQuery, WEBSITE_ENQUIRY_TOPIC_LABELS } from '@crew/contracts';
import { ilike, MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { BillingEngine } from '../billing/billing-engine.service';
import { CompaniesService } from '../console/companies.service';
import { ConsoleAuditService } from '../console/console-audit.service';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { loadPortfolio } from '../console/portfolio';
import { HelpQueriesService } from '../help/help-queries.service';
import { PlansService } from '../platform-admin/plans.service';
import { PlatformFeaturesService } from '../platform-admin/platform-features.service';
import { PlatformService } from '../platform-admin/platform.service';
import { TenantControlService } from '../platform-admin/tenant-control.service';
import { WebsiteService } from '../website/website.service';
import type { ListKey } from './manifest';

type Field = string | number | boolean | Date | null | undefined;
interface Query { q?: string; after?: string; limit: number }
const DAY = 86_400_000;
const words = (s: string) => { const t = s.replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };

/** One record for the Master Console. The version changes whenever a field shown here changes. */
function row(id: string, label: string, input: Record<string, Field>) {
  const fields = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.slice(0, 4000) : v ?? null]));
  return { id, version: createHash('sha256').update(JSON.stringify(fields)).digest('base64url').slice(0, 22), label: label.slice(0, 300), fields };
}
type Row = ReturnType<typeof row>;
interface Page { items: Row[]; next: string | null; total?: number }

/**
 * Reads for the Master Samp Console. Each list comes from the service behind the same Console screen, so both show the
 * same records and numbers. Nothing here writes.
 */
@Injectable()
export class MasterService {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: BillingEngine,
    private readonly settings: ConsoleSettingsService,
    private readonly companies: CompaniesService,
    private readonly control: TenantControlService,
    private readonly platform: PlatformService,
    private readonly plans: PlansService,
    private readonly features: PlatformFeaturesService,
    private readonly help: HelpQueriesService,
    private readonly website: WebsiteService,
    private readonly auditLog: ConsoleAuditService,
  ) {}

  /** Asked every minute, so it leaves out the slow parts of Console > System health (the whole audit chain, backups). */
  async health() {
    return this.db.platform(async (tx) => {
      const applied = new Set((await tx.database.collection(mongo.MIGRATIONS_COLLECTION).find({}, { session: tx.session, projection: { _id: 1 } }).toArray()).map((m) => String(m._id)));
      const pending = mongo.MONGO_MIGRATIONS.filter((m) => !applied.has(m.name)).length;
      const oldest = await tx.collection<{ occurred_at: Date }>('outbox_events').findOne({ published_at: null }, { sort: { occurred_at: 1 }, projection: { occurred_at: 1 } });
      const waiting = oldest ? Math.round((Date.now() - oldest.occurred_at.getTime()) / 60_000) : 0;
      const checks = [
        { name: 'Database', ok: true },
        { name: 'Database updates', ok: pending === 0, detail: pending ? `${pending} not applied` : undefined },
        // The same limit at which Console > System health shows a warning.
        { name: 'Background work', ok: waiting < 5, detail: waiting < 5 ? undefined : `The oldest waiting event is ${waiting} minutes old` },
      ];
      return { status: checks.every((c) => c.ok) ? 'ok' : 'degraded', checks };
    });
  }

  /**
   * The same counting rules as the Console dashboard: demo and archived companies are left out. SampCrew has no approval
   * of new clients and no "expired" subscription status, so those two counts are not sent.
   */
  async stats() {
    return this.db.platform(async (tx) => {
      const { notifications: n } = await this.settings.read(tx);
      const clients = (await loadPortfolio(tx, this.engine, n.inactiveAfterDays)).filter((c) => !c.company.is_demo && !c.company.archived_at);
      const spaces = clients.flatMap((c) => c.tenants);
      const soon = new Date(Date.now() + n.renewalNoticeDays * DAY).toISOString().slice(0, 10);
      const having = (...s: string[]) => clients.filter((c) => s.includes(c.status)).length;
      const queries = (status: string[]) => tx.collection('help_queries').count({ route: 'console', status: { $in: status } });
      return {
        clientsTotal: clients.length, clientsActive: having('active', 'trial', 'payment_due'), clientsInactive: having('inactive'), clientsSuspended: having('suspended'), clientsTrial: having('trial'),
        usersTotal: spaces.reduce((sum, t) => sum + t.users, 0),
        subscriptionsActive: spaces.filter((t) => t.sub && ['active', 'past_due'].includes(t.sub.status)).length,
        subscriptionsExpiringSoon: spaces.filter(({ sub }) => sub && ((sub.status === 'trialing' && sub.trial_ends_on && sub.trial_ends_on <= soon) || (sub.cancel_at_period_end && sub.status !== 'cancelled' && sub.current_period_end <= soon))).length,
        ticketsOpen: await queries(['open', 'under_review', 'in_progress', 'awaiting_user']),
        ticketsResolved: await queries(['resolved', 'closed']),
        enquiriesNew: await tx.collection('website_enquiries').count({ status: 'new' }),
      };
    });
  }

  list(resource: ListKey, q: Query): Promise<Page> {
    const lists: Record<ListKey, () => Promise<Page>> = {
      organisations: () => this.clientPage(q), users: () => this.userPage(q), admins: () => this.adminPage(q), plans: () => this.planPage(q),
      features: () => this.featurePage(q), tickets: () => this.ticketPage(q), enquiries: () => this.enquiryPage(q), audit: () => this.auditPage(q),
    };
    return lists[resource]();
  }

  private offset(q: Query) {
    if (q.after && !/^\d{1,7}$/.test(q.after)) throw Errors.badRequest('bad_page', 'Unknown page');
    return Number(q.after ?? 0);
  }
  private page(items: Row[], from: number, limit: number, total: number): Page {
    return { items, next: from + limit < total ? String(from + limit) : null, total };
  }
  /** For lists the Console loads whole: search and paging happen here. */
  private whole(rows: Row[], q: Query): Page {
    const needle = q.q ? new RegExp(ilike(q.q).$regex, 'i') : null;
    const found = needle ? rows.filter((r) => needle.test(Object.values(r.fields).join('\n'))) : rows;
    const from = this.offset(q);
    return this.page(found.slice(from, from + q.limit), from, q.limit, found.length);
  }

  private async clientPage(q: Query) {
    const from = this.offset(q);
    const r = await this.companies.list({ ...clientsQuery.parse({}), q: q.q, sort: 'name', dir: 'asc', limit: q.limit, offset: from });
    return this.page(r.items.map((c) => row(c.id, c.name, {
      name: c.name, plan: c.planName, status: CLIENT_STATUS_LABEL[c.status], users: c.users, employees: c.employees, workspaces: c.superWorkspaces, location: c.location, renewsOn: c.nextRenewal, createdAt: c.createdAt, demo: c.isDemo,
    })), from, q.limit, r.total);
  }

  private async userPage(q: Query) {
    const from = this.offset(q);
    const r = await this.control.users({ q: q.q, limit: q.limit, offset: from });
    return this.page(r.items.map((u) => row(u.membershipId, u.fullName, {
      name: u.fullName, email: u.email, workspace: u.tenantName, roles: u.roles.join(', '), status: words(u.status), lastLoginAt: u.lastLoginAt, joinedAt: u.joinedAt,
    })), from, q.limit, r.total);
  }

  private async adminPage(q: Query) {
    const rows = await this.platform.admins();
    return this.whole(rows.map((a) => row(a.id as string, a.fullName as string, {
      name: a.fullName, email: a.email, role: words(a.role as string), status: words(a.status as string), twoStep: a.mfaEnabled, lastLoginAt: a.lastLoginAt,
    })), q);
  }

  private async planPage(q: Query) {
    const rows = await this.plans.list();
    return this.whole(rows.map((p) => {
      const price = (k: 'monthly' | 'annualPerMonth') => (p.quoteOnly ? 'On request' : p.prices.map((x) => `${x.currency} ${x[k]}`).join(', '));
      return row(p.id, p.name, {
        name: p.name, status: p.retiredAt ? 'Retired' : p.archivedAt ? 'Archived' : p.isPublic ? 'Public' : 'Not public', monthly: price('monthly'), annual: price('annualPerMonth'),
        minimumUsers: p.minimumSeats, trialDays: p.trialDays, modules: p.features.filter((f) => f.limitValue === null).length, workspaces: p.tenants,
      });
    }), q);
  }

  private async featurePage(q: Query) {
    const { items } = await this.features.list();
    const names = new Map(items.map((f) => [f.key, f.name]));
    return this.whole(items.map((f) => row(f.key, f.name, {
      name: f.name, module: words(f.module), partOf: f.parent && names.get(f.parent), status: f.core ? 'Always on' : f.state === 'active' ? 'On' : words(f.state), workspaces: f.companies,
    })), q);
  }

  private async ticketPage(q: Query) {
    const from = this.offset(q);
    const { items } = await this.help.consoleList({ q: q.q });
    return this.page(items.slice(from, from + q.limit).map((t) => row(t.id, `${t.ticketId} ${t.subject}`, {
      ticket: t.ticketId, subject: t.subject, client: t.workspace.name, raisedBy: t.raisedBy.name, category: t.category.label, status: t.statusLabel, assignee: t.assignee?.name, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
    })), from, q.limit, items.length);
  }

  /** The Console pages enquiries by 25, so a page here may need parts of several of those. */
  private async enquiryPage(q: Query) {
    const from = this.offset(q);
    const found: Awaited<ReturnType<WebsiteService['listEnquiries']>>['items'] = [];
    let page = Math.floor(from / 25) + 1;
    const skip = from % 25;
    let total = 0;
    do {
      const r = await this.website.listEnquiries({ q: q.q, page });
      total = r.total;
      found.push(...r.items);
      page += 1;
    } while (found.length < skip + q.limit && (page - 1) * 25 < total);
    return this.page(found.slice(skip, skip + q.limit).map((e) => row(e.id, `${e.name}, ${e.company}`, {
      name: e.name, company: e.company, email: e.email, phone: e.phone, topic: WEBSITE_ENQUIRY_TOPIC_LABELS[e.topic], message: e.message, status: words(e.status), createdAt: e.createdAt,
    })), from, q.limit, total);
  }

  /** Console actions only, as the Console shows them first; what people do inside a client's workspace stays there. */
  private async auditPage(q: Query): Promise<Page> {
    const r = await this.auditLog.list({ ...consoleAuditQuery.parse({}), q: q.q, cursor: q.after, limit: q.limit });
    return { items: r.items.map((e) => row(e.id, e.label, { at: e.at, who: e.actor, what: e.label, area: words(e.area), result: words(e.status), ip: e.ip })), next: r.next };
  }
}
