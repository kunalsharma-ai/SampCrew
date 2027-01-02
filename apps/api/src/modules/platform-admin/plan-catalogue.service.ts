import { HttpException, Injectable } from '@nestjs/common';
import { BOOLEAN_FEATURES, isCoreFeature, isPlannedFeature, LIMIT_FEATURES, publicPlans, UNLIMITED, type PlanEdit, type PlanPart, type PlansChange, type PlansSaveResult, type PlansStatus, type PublicPlans } from '@crew/contracts';
import { createHash, randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { PlansService } from './plans.service';
import { PlatformService } from './platform.service';

interface PlanRow {
  id: string; key: string; name: string; tagline: string | null; sort_order: number; quote_only: boolean; is_public: boolean; highlighted: boolean | null; points: string[] | null; price_text: string | null;
  archived_at: Date | null; retired_at: Date | null;
}
const PARTS: PlanPart[] = ['name', 'text', 'prices', 'priceText', 'features', 'limits', 'points', 'public', 'active', 'highlighted', 'order'];
/** Storage is left out: SampCrew shows that limit but stops nobody at it. */
const LIMITS = LIMIT_FEATURES.filter((l) => l.key !== 'storage_gb');
const AT_LEAST_ONE = new Set<string>(['max_employees', 'max_legal_entities', 'max_employee_workspaces']);
const MAX_LIMIT = 10_000_000;
const LIVE = ['trialing', 'active', 'past_due'];
const ON_REQUEST = 'On request';
const LOCK = 'planCatalogue';
const cents = (v: number) => Math.round(v * 100);

class Refused extends Error { constructor(message: string, readonly fields: Record<string, string> = {}) { super(message); } }

/**
 * SampCrew's plans as the Master Samp Console changes them and as the websites show them. They are the same plans as in
 * Console > Plans, changed through the same services, so there is one price only: on the page, at sign-up and on the
 * invoice. Prices are kept for each user a month, also for yearly payment.
 */
@Injectable()
export class PlanCatalogueService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
    private readonly platform: PlatformService,
    private readonly settings: ConsoleSettingsService,
  ) {}

  status(): Promise<PlansStatus> {
    return this.db.platform((tx) => this.read(tx));
  }

  /** For SampCrew's own website, without sign-in: public plans only, and the trial of its own sign-up. */
  async forWebsite(): Promise<PublicPlans & { trial: { plan: string; days: number } | null }> {
    return this.db.platform(async (tx) => {
      const defaults = (await this.settings.read(tx)).workspaceDefaults;
      const plan = await tx.collection<{ name: string }>('plans').findOne({ key: defaults.defaultPlan ?? 'professional' }, { projection: { name: 1 } });
      return { ...publicPlans(await this.read(tx)), trial: plan && defaults.trialDays > 0 ? { plan: plan.name, days: defaults.trialDays } : null };
    });
  }

  private async read(tx: PlatformTx): Promise<PlansStatus> {
    const rows = await tx.collection<PlanRow>('plans').find({}, { sort: { sort_order: 1, name: 1 } });
    const contents = await tx.collection<{ plan_id: string; feature_key: string; limit_value: number | null }>('plan_features').find({});
    const prices = await tx.collection<{ plan_id: string; currency: string; monthly_per_seat: string; annual_per_seat_month: string }>('plan_prices').find({}, { sort: { currency: 1 } });
    const subscriptions = await tx.collection<{ plan_id: string }>('subscriptions').find({ status: { $in: LIVE } }, { projection: { plan_id: 1 } });
    // A module that is switched off for all of SampCrew works in no plan, so no plan may promise it.
    const off = new Set((await tx.collection<{ key: string }>('platform_feature_states').find({ state: { $in: ['off', 'pending'] } })).map((s) => s.key));
    const features = BOOLEAN_FEATURES.filter((f) => !isPlannedFeature(f.key) && !off.has(f.key)).map((f) => ({ key: f.key as string, label: f.name as string, text: '', group: f.module as string, always: isCoreFeature(f.key) }));
    const known = new Set(features.map((f) => f.key));
    const used = new Set(prices.map((p) => p.currency));
    const content = {
      parts: PARTS, subscriptions: { on: true, canSwitch: false }, canAdd: true, priceAppliesTo: 'new' as const, contentsApplyTo: 'all' as const,
      pricing: { per: 'user', currencies: ['INR', 'USD', ...used].filter((c, i, a) => a.indexOf(c) === i && (used.has(c) || !used.size)), periods: ['month' as const, 'year' as const], single: false, yearlyByMonth: true },
      features,
      limits: LIMITS.map((l) => ({ key: l.key as string, label: l.name as string, unit: l.unit as string, min: AT_LEAST_ONE.has(l.key) ? 1 : 0, max: MAX_LIMIT, unlimited: true })),
      plans: rows.map((p) => {
        const has = new Map(contents.filter((c) => c.plan_id === p.id).map((c) => [c.feature_key, c.limit_value]));
        const own = prices.filter((x) => x.plan_id === p.id);
        return {
          id: p.key, name: p.name, text: p.tagline ?? '',
          prices: own.flatMap((x) => [{ currency: x.currency, every: 'month' as const, amount: Number(x.monthly_per_seat) }, { currency: x.currency, every: 'year' as const, amount: (cents(Number(x.annual_per_seat_month)) * 12) / 100 }]),
          // A plan sold on request never shows the prices that are kept for it.
          priceText: p.price_text || (p.quote_only && own.length ? ON_REQUEST : ''),
          features: [...has.keys()].filter((k) => known.has(k)).sort(),
          limits: Object.fromEntries(LIMITS.map((l) => { const v = has.get(l.key) ?? (l.key === 'ai_credits_monthly' ? 0 : UNLIMITED); return [l.key, v === UNLIMITED ? null : v]; })),
          points: p.points ?? [], public: p.is_public, active: !p.archived_at && !p.retired_at, highlighted: !!p.highlighted, subscribers: subscriptions.filter((x) => x.plan_id === p.id).length, locked: null,
        };
      }),
    };
    // Clients coming and going are no edit of a plan.
    const version = createHash('sha256').update(JSON.stringify([content.features, content.pricing, content.plans.map((p) => ({ ...p, subscribers: 0 }))])).digest('base64url').slice(0, 22);
    return { version, ...content };
  }

  async save({ baseVersion, change }: { baseVersion: string; change: PlansChange }): Promise<PlansSaveResult> {
    const touched = { tenants: [] as string[] };
    try {
      const result = await this.db.platform(async (tx): Promise<PlansSaveResult> => {
        touched.tenants = [];
        // Two edits at the same moment write this row, so one of them starts again and sees the other.
        await tx.collection('platform_settings').upsert({ key: LOCK }, { key: LOCK, value: { edit: randomUUID() } }, { $set: { value: { edit: randomUUID() } } });
        const now = await this.read(tx);
        if (now.version !== baseVersion) return { outcome: 'conflict', message: 'The plans were changed in the meantime.', status: now };
        if (change.kind === 'subscriptions') throw new Refused('SampCrew always works with subscriptions.');
        if (change.kind === 'order') await this.order(tx, now, change.ids);
        else {
          const key = change.kind === 'add' ? await this.add(tx, now, change.plan.name) : change.id;
          const plan = (change.kind === 'add' ? await this.read(tx) : now).plans.find((p) => p.id === key);
          if (!plan) throw new Refused('This plan no longer exists.');
          await this.edit(tx, now, plan, change.plan, touched.tenants);
        }
        return { outcome: 'applied', status: await this.read(tx) };
      });
      await this.plans.recalculate([...new Set(touched.tenants)]);
      return result;
    } catch (e) {
      const own = e instanceof Refused;
      if (!own && !(e instanceof HttpException && e.getStatus() < 500)) throw e;
      const details = (e as { details?: unknown }).details;
      const fields = own ? e.fields : Array.isArray(details) ? Object.fromEntries(details.map((d: { path: string; message: string }) => [d.path, d.message.slice(0, 300)])) : {};
      return { outcome: 'refused', message: e.message.slice(0, 1000), fields, status: await this.status() };
    }
  }

  private async add(tx: PlatformTx, now: PlansStatus, name: string): Promise<string> {
    const plain = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^[_0-9]+|_+$/g, '').slice(0, 30) || 'plan';
    const taken = new Set(now.plans.map((p) => p.id));
    let key = plain;
    for (let n = 2; taken.has(key); n += 1) key = `${plain}_${n}`;
    // Without a price yet, so it can only be asked for.
    await this.plans.create({ key, name, isPublic: false, quoteOnly: true }, tx);
    await this.plans.setEntitlements(key, { features: [], limits: { max_employees: 1, max_legal_entities: 1, max_employee_workspaces: 1, storage_gb: UNLIMITED } } as never, tx);
    return key;
  }

  private async order(tx: PlatformTx, now: PlansStatus, ids: string[]) {
    if (ids.length !== now.plans.length || new Set(ids).size !== ids.length || ids.some((id) => !now.plans.some((p) => p.id === id))) throw new Refused('The order must name every plan once.', { order: 'Every plan, once' });
    for (const [i, id] of ids.entries()) if (now.plans[i]!.id !== id) await this.plans.update(id, { sortOrder: i + 1 }, tx);
    // The others keep their place only if the numbers leave no tie.
    for (const [i, id] of ids.entries()) await tx.collection('plans').updateOne({ key: id, sort_order: { $ne: i + 1 } }, { $set: { sort_order: i + 1, customised_at: new Date() } });
  }

  private async edit(tx: PlatformTx, now: PlansStatus, plan: PlansStatus['plans'][number], n: PlanEdit, tenants: string[]) {
    const fields: Record<string, string> = {};
    const features = new Map(now.features.map((f) => [f.key, f]));
    for (const k of n.features ?? []) if (!features.has(k)) fields[`features.${k}`] = 'SampCrew does not have this module, or it is switched off for everyone';
    for (const [k, v] of Object.entries(n.limits ?? {})) {
      const l = now.limits.find((x) => x.key === k);
      if (!l) fields[`limits.${k}`] = 'SampCrew does not have this limit';
      else if (v !== null && (!Number.isInteger(v) || v < l.min || v > (l.max ?? MAX_LIMIT))) fields[`limits.${k}`] = `Enter a whole number from ${l.min} to ${l.max}, or nothing for no limit`;
    }
    const prices = new Map<string, { month?: number; year?: number }>();
    for (const p of n.prices ?? []) {
      if (p.every === 'quarter') { fields.prices = 'SampCrew charges by the month or the year'; continue; }
      prices.set(p.currency, { ...prices.get(p.currency), [p.every]: p.amount });
    }
    for (const [currency, p] of prices) {
      if (p.month === undefined || p.year === undefined) fields.prices = `Enter the price for both monthly and yearly payment in ${currency}`;
      else if (cents(p.year) % 12) fields.prices = `The yearly price in ${currency} must be twelve times an amount with two decimals at most`;
    }
    if (n.name !== undefined && now.plans.some((p) => p.id !== plan.id && p.name.toLowerCase() === n.name!.toLowerCase())) fields.name = 'Another plan has this name';
    if (Object.keys(fields).length) throw new Refused('The plan was not changed.', fields);

    const row = (await tx.collection<PlanRow>('plans').findOne({ key: plan.id }))!;
    const was = JSON.stringify;
    if (n.prices && was(n.prices.map((p) => was(p)).sort()) !== was(plan.prices.map((p) => was(p)).sort())) {
      for (const [currency, p] of prices) {
        const before = plan.prices.filter((x) => x.currency === currency);
        if (before.find((x) => x.every === 'month')?.amount === p.month && before.find((x) => x.every === 'year')?.amount === p.year) continue;
        await this.platform.setPrice(plan.id, { currency, monthly: p.month!.toFixed(2), annualPerMonth: (cents(p.year!) / 12 / 100).toFixed(2) }, tx);
      }
      const gone = [...new Set(plan.prices.map((p) => p.currency))].filter((c) => !prices.has(c));
      if (gone.length) {
        await tx.collection('plan_prices').delete({ plan_id: row.id, currency: { $in: gone } });
        await this.audit.record(tx, { tenantId: null, action: 'platform.plan_price_changed', resourceType: 'plan', resourceId: plan.id, changes: { removed: gone } });
      }
    }
    const priceText = n.priceText ?? plan.priceText;
    const count = n.prices ? prices.size : plan.prices.length;
    // What has no price, or a text in its place, is bought by asking for it, as with the Console's "Price on request".
    const quoteOnly = !!priceText || !count;
    const set = {
      ...(n.name !== undefined && n.name !== plan.name ? { name: n.name } : {}), ...(n.text !== undefined && n.text !== plan.text ? { tagline: n.text } : {}), ...(n.public !== undefined && n.public !== plan.public ? { isPublic: n.public } : {}),
      ...((n.priceText !== undefined || n.prices) && quoteOnly !== row.quote_only ? { quoteOnly } : {}),
    };
    if (Object.keys(set).length) await this.plans.update(plan.id, set, tx);
    const shown = {
      ...(n.priceText !== undefined && n.priceText !== plan.priceText ? { price_text: n.priceText || null } : {}), ...(n.points && was(n.points) !== was(plan.points) ? { points: n.points } : {}), ...(n.highlighted !== undefined && n.highlighted !== plan.highlighted ? { highlighted: n.highlighted } : {}),
    };
    // Marked as changed by hand, so that an update of SampCrew never puts the built-in plan back.
    await tx.collection('plans').updateOne({ id: row.id }, { $set: { ...shown, customised_at: new Date() } });
    if (Object.keys(shown).length) await this.audit.record(tx, { tenantId: null, action: 'platform.plan_updated', resourceType: 'plan', resourceId: plan.id, changes: shown });

    const wanted = new Set(n.features ?? plan.features);
    const limits = Object.fromEntries(Object.entries(n.limits ?? {}).filter(([k, v]) => plan.limits[k] !== v).map(([k, v]) => [k, v ?? UNLIMITED]));
    const same = plan.features.every((f) => wanted.has(f) || features.get(f)?.always) && [...wanted].every((f) => plan.features.includes(f) || features.get(f)?.always);
    if (!same || Object.keys(limits).length) {
      // Modules that are not offered here (planned, or switched off for everyone) stay in the plan as they were.
      const hidden = (await tx.collection<{ feature_key: string }>('plan_features').find({ plan_id: row.id })).map((f) => f.feature_key).filter((k) => !features.has(k) && BOOLEAN_FEATURES.some((f) => f.key === k));
      await this.plans.setEntitlements(plan.id, { features: [...wanted, ...hidden], limits } as never, tx);
      tenants.push(...(await tx.collection('subscriptions').distinct<string>('tenant_id', { plan_id: row.id, status: { $in: LIVE } })));
    }
    if (n.active !== undefined && n.active !== plan.active) {
      if (!n.active && !now.plans.some((p) => p.id !== plan.id && p.active && p.public)) throw new Refused('Keep at least one public plan that can be chosen.', { active: 'The last public plan' });
      const defaults = (await this.settings.read(tx)).workspaceDefaults;
      if (!n.active && (defaults.defaultPlan ?? 'professional') === plan.id) throw new Refused('New workspaces start on this plan. Choose another one in the workspace defaults first.', { active: 'New workspaces start on it' });
      if (n.active && row.retired_at) await this.plans.setRetired(plan.id, false, undefined, tx);
      await this.plans.setArchived(plan.id, !n.active, tx);
    }
  }
}
