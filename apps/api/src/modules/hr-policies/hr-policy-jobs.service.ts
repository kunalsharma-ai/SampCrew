import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { indiaDay } from '@crew/contracts';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { NotificationService } from '../../platform/notify/notification.service';
import { superWorkspaceMembers } from '../communication/identity';
import { HrPoliciesService } from './hr-policies.service';
import { livePolicies, policySettings } from './policy-access';

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * HR policy reminders, once a day per policy: people who still have to acknowledge a policy whose deadline is near,
 * and the Super Workspace when a policy's review date is near. Runs hourly; each reminder goes out once per day.
 */
@Injectable()
export class HrPolicyJobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('HrPolicyJobs');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationService,
    private readonly policies: HrPoliciesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true' || this.config.CREW_ENV === 'test') return;
    this.timer = setInterval(() => void this.runAll().catch((err: Error) => this.logger.error(`HR policy reminders failed: ${err.message}`)), 60 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll(today = indiaDay()) {
    if (this.running) return 0;
    this.running = true;
    let release: (() => Promise<void>) | null = null;
    try {
      release = await this.db.tryLease('hr_policy_reminders', 50 * 60_000);
      if (!release) return 0;
      const tenants = await this.db.platform((tx) => tx.collection('hr_policies').distinct<string>('tenant_id', { status: 'published', deleted_at: null }));
      let sent = 0;
      for (const t of tenants) sent += await this.runTenant(t, today).catch((e: Error) => { this.logger.warn(`HR policy reminders for ${t}: ${e.message}`); return 0; });
      return sent;
    } finally {
      if (release) await release().catch(() => undefined);
      this.running = false;
    }
  }

  /** Reminders for one company (tests call this directly). */
  runTenant(tenantId: string, today = indiaDay()) {
    return this.db.tenant(async (tx) => {
      const settings = await policySettings(tx);
      let sent = 0;
      if (settings.deadlineReminderDays > 0) {
        for (const p of await livePolicies(tx)) {
          const d = p.head.ack_deadline as string | null;
          if (!p.head.ack_required || !d || d < today || d > addDays(today, settings.deadlineReminderDays) || p.head.deadline_reminded_on === today) continue;
          const to = await this.policies.openPeople(tx, p);
          if (to.length) {
            sent += await this.notifications.notify(tx, {
              membershipIds: to, kind: 'hr_policy.deadline', priority: 'high', email: settings.emailNotices,
              title: d === today ? `Last day to acknowledge ${p.snapshot.title}` : `Acknowledge ${p.snapshot.title} by ${d}`,
              body: 'Open HR Policies, read the policy and submit your acknowledgment. If you disagree, raise a concern instead.',
              link: `/hr-policies/${p.head.id}`, dedupeKey: `hr_policy.deadline:${p.head.id}:${today}`,
            });
          }
          await tx.collection('hr_policies').updateOne({ id: p.head.id }, { $set: { deadline_reminded_on: today } });
        }
      }
      if (settings.reviewReminderDays > 0) {
        const due = await tx.collection('hr_policies').find({ status: 'published', deleted_at: null, review_on: { $ne: null, $lte: addDays(today, settings.reviewReminderDays) } });
        const supers = due.length ? await superWorkspaceMembers(tx) : [];
        for (const p of due) {
          if (p.review_reminded_on && p.review_reminded_on >= addDays(today, -6)) continue; // weekly at most
          sent += await this.notifications.notify(tx, {
            membershipIds: supers, kind: 'hr_policy.review_due', title: `${p.title} is due for review${p.review_on < today ? ' (overdue)' : ` on ${p.review_on}`}`,
            body: 'Check it against current law and company practice, then publish a revised version or set the next review date.', link: `/hr-policies/manage/${p.id}`,
            dedupeKey: `hr_policy.review:${p.id}:${today}`,
          });
          await tx.collection('hr_policies').updateOne({ id: p.id }, { $set: { review_reminded_on: today } });
        }
      }
      return sent;
    }, { tenantId });
  }
}
