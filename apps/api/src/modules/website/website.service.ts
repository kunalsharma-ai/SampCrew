import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_WEBSITE_SETTINGS, websiteSettings, type PublicWebsiteConfig, type WebsiteEnquiry, type WebsiteEnquiryInput, type WebsiteSettings,
  type WebsiteSettingsInput, type websiteEnquiryQuery, type websiteEnquiryUpdate,
} from '@crew/contracts';
import type { z } from 'zod';
import { AuditService, diff } from '../../platform/audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';

const KEY = 'website';
const PAGE = 25;

interface EnquiryRow {
  id: string;
  name: string;
  email: string;
  company: string;
  phone: string;
  company_size: string | null;
  topic: WebsiteEnquiry['topic'];
  message: string;
  page: string;
  utm: Record<string, string>;
  status: WebsiteEnquiry['status'];
  note: string;
  created_at: Date;
  updated_at: Date;
}

const toEnquiry = (r: EnquiryRow): WebsiteEnquiry => ({
  id: r.id, name: r.name, email: r.email, company: r.company, phone: r.phone ?? '', companySize: r.company_size ?? null, topic: r.topic,
  message: r.message ?? '', page: r.page ?? '', utm: r.utm ?? {}, status: r.status, note: r.note ?? '',
  createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at ?? r.created_at).toISOString(),
});

/**
 * The public website's settings and enquiries (2 January 2027, Kunal: SEO managed without developers, and a website
 * that brings in enquiries). Settings are one platform_settings row ("website"); the SampCrew team edits them in the
 * Console (settings:manage) and every change is audited with before and after. Enquiries from the contact form are
 * website_enquiries rows the team works through in the Console (tenants:read to see, tenants:manage to update).
 */
@Injectable()
export class WebsiteService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async read(tx: PlatformTx): Promise<WebsiteSettings> {
    const row = await tx.collection<{ key: string; value: unknown }>('platform_settings').findOne({ key: KEY });
    const parsed = websiteSettings.safeParse(row?.value ?? {});
    return parsed.success ? parsed.data : structuredClone(DEFAULT_WEBSITE_SETTINGS);
  }

  get(): Promise<WebsiteSettings> {
    return this.db.platform((tx) => this.read(tx));
  }

  /** What the website reads: everything here is public by nature (it ends up in the pages), plus the Console address. */
  async publicConfig(): Promise<PublicWebsiteConfig> {
    const s = await this.get();
    return { ...s, consoleUrl: this.config.CONSOLE_PUBLIC_URL ? this.config.CONSOLE_PUBLIC_URL.replace(/\/+$/, '') : null };
  }

  update(input: WebsiteSettingsInput): Promise<WebsiteSettings> {
    const admin = requestContext.platformActor();
    return this.db.platform(async (tx) => {
      const before = await this.read(tx);
      const next = websiteSettings.parse({ ...before, ...input });
      const froms = new Set<string>();
      for (const r of next.redirects) {
        const k = r.from.replace(/\/+$/, '').toLowerCase() || '/';
        if (froms.has(k)) throw Errors.badRequest('duplicate_redirect', `${r.from} is redirected twice. Keep one.`);
        froms.add(k);
      }
      const changes: Record<string, unknown> = {};
      for (const key of Object.keys(next) as (keyof WebsiteSettings)[]) {
        if (JSON.stringify(before[key]) === JSON.stringify(next[key])) continue;
        changes[key] = Array.isArray(next[key]) ? { before: before[key], after: next[key] } : diff(before[key] as Record<string, unknown>, next[key] as Record<string, unknown>);
      }
      if (!Object.keys(changes).length) return before;
      await tx.collection('platform_settings').upsert({ key: KEY }, { key: KEY, value: next, updated_by_admin_id: admin.adminId }, { $set: { value: next, updated_by_admin_id: admin.adminId } });
      await this.audit.record(tx, { tenantId: null, action: 'platform.website_updated', resourceType: 'platform_settings', resourceId: null, changes });
      return next;
    });
  }

  /** A contact form message. The same email and company within ten minutes is one enquiry (a double click, a retry). */
  submitEnquiry(input: WebsiteEnquiryInput): Promise<{ received: true }> {
    if (input.website) return Promise.resolve({ received: true });
    return this.db.platform(async (tx) => {
      const t = tx.collection<EnquiryRow>('website_enquiries');
      const email = input.email.trim().toLowerCase();
      const recent = await t.findOne({ email, company: input.company, created_at: { $gte: new Date(Date.now() - 10 * 60_000) } });
      if (recent) return { received: true as const };
      await t.insert({
        name: input.name, email, company: input.company, phone: input.phone ?? '', company_size: input.companySize ?? null, topic: input.topic,
        message: input.message ?? '', page: input.page ?? '', utm: input.utm ?? {}, status: 'new', note: '',
      });
      return { received: true as const };
    });
  }

  listEnquiries(q: z.infer<typeof websiteEnquiryQuery>) {
    return this.db.platform(async (tx) => {
      const filter: Record<string, unknown> = {};
      if (q.status) filter.status = q.status;
      if (q.q) {
        const rx = { $regex: q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
        filter.$or = [{ name: rx }, { email: rx }, { company: rx }];
      }
      const t = tx.collection<EnquiryRow>('website_enquiries');
      // One after another: a transaction runs one operation at a time.
      const rows = await t.find(filter, { sort: { created_at: -1 }, skip: (q.page - 1) * PAGE, limit: PAGE });
      const total = await t.count(filter);
      const fresh = await t.count({ status: 'new' });
      return { items: rows.map(toEnquiry), total, page: q.page, pageSize: PAGE, newCount: fresh };
    });
  }

  updateEnquiry(id: string, input: z.infer<typeof websiteEnquiryUpdate>) {
    return this.db.platform(async (tx) => {
      const t = tx.collection<EnquiryRow>('website_enquiries');
      const row = await t.findOne({ id });
      if (!row) throw Errors.notFound('Enquiry');
      const set: Partial<EnquiryRow> = { status: input.status, ...(input.note !== undefined ? { note: input.note } : {}) };
      const updated = (await t.updateAndGet({ id }, { $set: set }))!;
      await this.audit.record(tx, { tenantId: null, action: 'platform.website_enquiry_updated', resourceType: 'website_enquiry', resourceId: id, changes: diff({ status: row.status, note: row.note }, { status: updated.status, note: updated.note }) });
      return toEnquiry(updated);
    });
  }
}
