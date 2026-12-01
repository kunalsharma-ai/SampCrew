import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService } from '../../platform/database/mongo.service';
import { loadEntitlements } from '../../platform/entitlements/entitlements.service';
import { SalaryCyclesService } from './salary-cycles.service';

/**
 * The monthly salary cycle: on the policy's day (the 1st by default) last month is calculated for everyone, and people
 * whose pay date is near get one reminder. Both steps are idempotent, so the job runs hourly and a missed run is caught
 * up by the next one.
 */
@Injectable()
export class SalaryJobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('SalaryJobs');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly cycles: SalaryCyclesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap() {
    if (this.config.CREW_DISABLE_DISPATCHER === 'true' || this.config.CREW_ENV === 'test') return;
    const tick = () => void this.runAll().catch((err: Error) => this.logger.error(`Salary job failed: ${err.message}`));
    setTimeout(tick, 20_000).unref();
    this.timer = setInterval(tick, 60 * 60 * 1000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runAll(asOf = new Date().toISOString().slice(0, 10)) {
    if (this.running) return [];
    this.running = true;
    let release: (() => Promise<void>) | null = null;
    try {
      release = await this.db.tryLease('salary_jobs', 60 * 60 * 1000);
      if (!release) return [];
      const tenants = await this.db.platform((tx) => tx.collection('tenants').find({ status: 'active' }, { projection: { id: 1 } }));
      const out: { tenantId: string; generated: boolean; reminded: number }[] = [];
      for (const t of tenants) {
        const tenantId = t.id as string;
        try {
          const r = await this.runTenant(tenantId, asOf);
          if (r) out.push(r);
        } catch (err) {
          this.logger.error(`Salary job failed for tenant ${tenantId}: ${(err as Error).message}`);
        }
      }
      return out;
    } finally {
      if (release) await release().catch(() => undefined);
      this.running = false;
    }
  }

  /** One workspace's run (null when its plan has no payroll). */
  async runTenant(tenantId: string, asOf: string) {
    const on = await this.db.tenant(async (tx) => (await loadEntitlements(tx)).features.has('payroll'), { tenantId });
    return on ? { tenantId, ...(await this.cycles.runScheduled(tenantId, asOf)) } : null;
  }
}
