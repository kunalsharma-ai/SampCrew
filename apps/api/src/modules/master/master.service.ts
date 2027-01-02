import { Injectable } from '@nestjs/common';
import { mongo } from '@crew/db';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { BillingEngine } from '../billing/billing-engine.service';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { loadPortfolio } from '../console/portfolio';

const DAY = 86_400_000;

/** Health and counts for the Master Samp Console. Its lists and changes are in master-console.service.ts. */
@Injectable()
export class MasterService {
  constructor(
    private readonly db: DatabaseService,
    private readonly engine: BillingEngine,
    private readonly settings: ConsoleSettingsService,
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
}
