import { HttpException, Injectable } from '@nestjs/common';
import { BOOLEAN_FEATURES, isCoreFeature, isPlannedFeature, LIMIT_FEATURES, slug as slugSchema, UNLIMITED } from '@crew/contracts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { PlatformIntegrationsService } from '../../platform/integrations/platform-integrations.service';
import { SampledgeService } from '../identity/sampledge.service';
import { ConsoleSettingsService } from '../console/console-settings.service';
import { clientInvitationOn, PlatformService } from '../platform-admin/platform.service';

const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/);
export const trialSaveInput = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({ days: z.number().int(), plan: z.string().min(1).max(200).nullable(), features: z.record(key, z.boolean()), limits: z.record(key, z.number().nullable()) }).strict(),
}).strict();
export const trialStartInput = z.object({
  id: z.string().min(8).max(150), company: z.string().trim().min(2).max(120), name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  phone: z.string().trim().max(40).nullable(), country: z.string().regex(/^[A-Z]{2}$/).nullable(), source: z.string().max(120),
  /** The registration form, by field key. What SampCrew has a place for goes into the client's profile. */
  answers: z.record(z.string().max(40), z.union([z.string().max(2000), z.boolean(), z.array(z.string().max(80)).max(100)])).refine((a) => Object.keys(a).length <= 100, 'Too many answers').default({}),
  /** The Sampledge account of the person, with a confirmed email. */
  identity: z.object({ issuer: z.string().min(1).max(300), sub: z.string().min(1).max(255) }).strict().optional(),
}).strict();

/** Only what differs from the plan is kept, so a trial follows its plan until someone decides otherwise. */
interface Offer { days?: number; plan?: string; features?: Record<string, boolean>; limits?: Record<string, number> }
type Started = { outcome: 'started'; client: { id: string; name: string }; endsAt: string };
type StartResult = Started | { outcome: 'exists'; message: string } | { outcome: 'refused'; message: string };

const SETTING = 'masterTrial';
const MAX_DAYS = 90;
const MAX_LIMIT = 10_000_000;
/** The same as an own sign-up gets. */
const SEATS = 10;
const MODULES = BOOLEAN_FEATURES.filter((f) => !isPlannedFeature(f.key));
/** Currency and time zone for the countries SampCrew's own sign-up offers. Elsewhere: US dollars and the country's own time. */
const PLACES: Record<string, [currency: string, timezone: string]> = {
  IN: ['INR', 'Asia/Kolkata'], AE: ['AED', 'Asia/Dubai'], GB: ['GBP', 'Europe/London'], US: ['USD', 'America/New_York'], SG: ['SGD', 'Asia/Singapore'], DE: ['EUR', 'Europe/Berlin'], AU: ['AUD', 'Australia/Sydney'], SA: ['SAR', 'Asia/Riyadh'],
};
const place = (country: string) => PLACES[country] ?? ['USD', (new Intl.Locale('und', { region: country }) as unknown as { getTimeZones?: () => string[] }).getTimeZones?.()?.[0] ?? 'UTC'];

const INDUSTRIES: Record<string, string> = { technology: 'it_services', 'financial-services': 'financial_services', healthcare: 'healthcare', education: 'education', 'retail-and-consumer-goods': 'retail', manufacturing: 'manufacturing' };
const SIZES: Record<string, string> = { '1-10': '1-10', '11-50': '11-50', '51-200': '51-200', '201-500': '201-500', '501-1000': '501-1000', '1001+': '1000+' };
/** The answers that have a place in the client's profile. The rest stays in the Master Console. */
function profileOf(v: z.infer<typeof trialStartInput>) {
  const text = (k: string, max: number) => { const a = v.answers[k]; return typeof a === 'string' && a.trim() ? a.trim().slice(0, max) : undefined; };
  const website = text('website', 2000);
  const industry = text('industry', 80);
  const size = SIZES[text('companySize', 80) ?? ''];
  const [city, state] = [text('city', 80), text('state', 80)];
  return {
    email: v.email, ...(v.phone ? { phone: v.phone } : {}),
    ...(website && website.length <= 200 && /^https?:\/\//.test(website) ? { website } : {}), ...(industry ? { industry: INDUSTRIES[industry] ?? 'other' } : {}), ...(size ? { company_size: size } : {}),
    ...(city || state ? { address: { ...(city ? { city } : {}), ...(state ? { state } : {}), ...(v.country ? { country: v.country } : {}) } } : {}),
    primary_contact: { name: v.name, email: v.email, phone: v.phone ?? undefined, title: text('designation', 120) },
  };
}

class Exists extends Error {}
class Blocked extends Error {}
class Changed extends Error {}
class Already extends Error { constructor(readonly result: Started) { super(); } }

/**
 * Free trials that a visitor of the Sampledge website asks for. The Master Samp Console confirms the address, decides
 * what a trial includes, and asks for the account. It is created by the same code as a client added in the Console;
 * SampCrew's own sign-up and its plans' trials stay as they are.
 */
@Injectable()
export class MasterTrialService {
  constructor(
    private readonly db: DatabaseService,
    private readonly integrations: PlatformIntegrationsService,
    private readonly settings: ConsoleSettingsService,
    private readonly clients: PlatformService,
    private readonly audit: AuditService,
    private readonly people: SampledgeService,
  ) {}

  async status() {
    const mail = !!(await this.integrations.email());
    return this.db.platform(async (tx) => (await this.read(tx, mail)).status);
  }

  private async read(tx: PlatformTx, mail: boolean) {
    const offer = (await tx.collection<{ value: Offer }>('platform_settings').findOne({ key: SETTING }))?.value ?? {};
    const defaults = (await this.settings.read(tx)).workspaceDefaults;
    const plans = await tx.collection<{ id: string; key: string; name: string; trial_features: string[] | null }>('plans').find({ archived_at: null, retired_at: null }, { sort: { sort_order: 1 } });
    const plan = plans.find((p) => p.key === offer.plan) ?? plans.find((p) => p.key === (defaults.defaultPlan ?? 'professional')) ?? plans[0];
    const rows = plan ? await tx.collection<{ feature_key: string; limit_value: number | null }>('plan_features').find({ plan_id: plan.id }) : [];
    const inPlan = new Map(rows.map((r) => [r.feature_key, r.limit_value]));
    const off = new Set((await tx.collection<{ key: string }>('platform_feature_states').find({ state: { $in: ['off', 'pending'] } })).map((s) => s.key));
    const only = plan?.trial_features?.length ? new Set(plan.trial_features) : null;

    const features = MODULES.map((f) => {
      const core = isCoreFeature(f.key);
      const fixed = core || off.has(f.key);
      return { key: f.key as string, label: f.name as string, group: f.module as string, included: core ? inPlan.has(f.key) : fixed ? false : offer.features?.[f.key] ?? (inPlan.has(f.key) && (!only || only.has(f.key))), fixed };
    });
    // Storage is left out: SampCrew shows that limit but stops nobody at it.
    const limits = LIMIT_FEATURES.filter((l) => l.key !== 'storage_gb').map((l) => {
      const value = offer.limits?.[l.key] ?? inPlan.get(l.key) ?? (l.key === 'ai_credits_monthly' ? 0 : UNLIMITED);
      return { key: l.key as string, label: l.name as string, value: value === UNLIMITED ? null : value, min: l.key === 'max_employees' || l.key === 'max_legal_entities' ? 1 : 0, max: MAX_LIMIT, fixed: false };
    });
    const days = Math.min(Math.max(offer.days ?? defaults.trialDays, 1), MAX_DAYS);
    const blocked = !plan ? 'SampCrew has no plan a trial could run on.'
      : !mail ? 'Email is not set up for SampCrew yet, so a visitor could not get in. Set it up in the section Email.'
        : !(await clientInvitationOn(tx)) ? 'The invitation to a new client is switched off in the section Email, so a visitor could not get in.' : null;
    const content = { days, plan: plan?.key ?? null, features, limits };
    return {
      offer, plan,
      status: {
        version: createHash('sha256').update(JSON.stringify([content, offer])).digest('base64url').slice(0, 22),
        blocked, appliesTo: 'new' as const, ...content, plans: plans.map((p) => ({ value: p.key, label: p.name })),
      },
    };
  }

  async save({ baseVersion, settings: n }: z.infer<typeof trialSaveInput>) {
    const mail = !!(await this.integrations.email());
    return this.db.platform(async (tx) => {
      const { offer, status: now } = await this.read(tx, mail);
      if (now.version !== baseVersion) return { outcome: 'conflict' as const, message: 'The free trial was changed in the meantime.', status: now };
      const fields: Record<string, string> = {};
      if (n.days < 1 || n.days > MAX_DAYS) fields.days = `Enter 1 to ${MAX_DAYS} days`;
      if (!n.plan || !now.plans.some((p) => p.value === n.plan)) fields.plan = 'Choose a plan from the list';
      for (const [k, on] of Object.entries(n.features)) {
        const f = now.features.find((x) => x.key === k);
        if (!f) fields[k] = 'SampCrew does not have this module';
        else if (f.fixed && f.included !== on) fields[k] = f.included ? 'Every workspace has this module' : 'This module is switched off for all of SampCrew';
      }
      for (const [k, v] of Object.entries(n.limits)) {
        const l = now.limits.find((x) => x.key === k);
        if (!l) fields[k] = 'SampCrew does not have this limit';
        else if (v !== null && (!Number.isInteger(v) || v < l.min || v > l.max)) fields[k] = `Enter a whole number from ${l.min} to ${l.max}, or nothing for no limit`;
      }
      if (Object.keys(fields).length) return { outcome: 'refused' as const, message: 'The free trial was not changed.', fields, status: now };

      // What the form sent back unchanged is not a decision of its own.
      const changed = Object.entries(n.features).filter(([k, on]) => now.features.find((x) => x.key === k)!.included !== on);
      const limited = Object.entries(n.limits).filter(([k, v]) => now.limits.find((x) => x.key === k)!.value !== v).map(([k, v]) => [k, v ?? UNLIMITED] as const);
      const next: Offer = {
        ...offer, ...(n.days !== now.days ? { days: n.days } : {}), ...(n.plan !== now.plan ? { plan: n.plan! } : {}),
        features: { ...offer.features, ...Object.fromEntries(changed) }, limits: { ...offer.limits, ...Object.fromEntries(limited) },
      };
      await tx.collection('platform_settings').upsert({ key: SETTING }, { key: SETTING, value: next }, { $set: { value: next } });
      const changes = {
        ...(n.days !== now.days ? { days: { from: now.days, to: n.days } } : {}), ...(n.plan !== now.plan ? { plan: { from: now.plan, to: n.plan } } : {}),
        ...Object.fromEntries(changed.map(([k, on]) => [k, { from: !on, to: on }])), ...Object.fromEntries(Object.entries(n.limits).filter(([k]) => limited.some(([x]) => x === k)).map(([k, to]) => [k, { from: now.limits.find((x) => x.key === k)!.value, to }])),
      };
      await this.audit.record(tx, { tenantId: null, action: 'platform.settings_updated', resourceType: 'platform_settings', resourceId: null, changes: { websiteTrial: changes } });
      return { outcome: 'applied' as const, status: (await this.read(tx, mail)).status };
    });
  }

  async start(v: z.infer<typeof trialStartInput>): Promise<StartResult> {
    const ledgerId = `trial:${v.id}`;
    const mail = !!(await this.integrations.email());
    const country = v.country ?? 'IN';
    const [currency, timezone] = place(country);
    for (let attempt = 0; ; attempt += 1) {
      const offered = await this.db.platform((tx) => this.read(tx, mail));
      if (!offered.plan) return { outcome: 'refused', message: offered.status.blocked! };
      let started: Started | null = null;
      const people = this.people;
      const read = (tx: PlatformTx) => this.read(tx, mail);
      try {
        await this.clients.createTenant({
          companyName: v.company, slug: slugOf(v.company, attempt > 0), ownerEmail: v.email, ownerName: v.name, planKey: offered.status.plan ?? '', seats: SEATS,
          countryCode: country, currency, timezone, trialDays: offered.status.days, ownerAccess: 'invite',
        }, {
          company: profileOf(v),
          trial: {
            source: v.source,
            owner: null,
            async before(tx) {
              const before = await tx.collection<{ result: Started }>('master_command_results').findOne({ command_id: ledgerId });
              if (before) throw new Already(before.result);
              if (await tx.collection('users').exists({ email: v.email })) throw new Exists();
              const { status } = await read(tx);
              if (status.blocked) throw new Blocked(status.blocked);
              if (status.version !== offered.status.version) throw new Changed();
              const how = v.identity ? await people.forTrial(tx, v.identity) : 'invite';
              if (how === 'exists') throw new Exists();
              if (how === 'suspended') throw new Blocked('This person is suspended.');
              this.owner = how === 'connect' ? { url: people.startUrl, connect: (t, userId) => people.connectOwner(t, v.identity!, userId) } : null;
            },
            after: async (tx, { tenantId, companyId }) => {
              const contents = {
                planId: offered.plan!.id, features: offered.status.features.filter((f) => f.included).map((f) => f.key), limits: Object.fromEntries(offered.status.limits.map((l) => [l.key, l.value ?? UNLIMITED])),
              };
              await tx.collection('subscriptions').updateOne({ tenant_id: tenantId }, { $set: { trial_contents: contents, trial_used_at: new Date() } });
              const sub = (await tx.collection<{ trial_ends_on: string }>('subscriptions').findOne({ tenant_id: tenantId }))!;
              started = { outcome: 'started', client: { id: companyId, name: v.company }, endsAt: `${String(sub.trial_ends_on).slice(0, 10)}T23:59:59.000Z` };
              await tx.collection('master_command_results').insert({ command_id: ledgerId, nonce: randomUUID(), result: started });
            },
          },
        });
        return started!;
      } catch (e) {
        if (e instanceof Already) return e.result;
        if (e instanceof Exists) return { outcome: 'exists', message: 'SampCrew already has an account with this email address.' };
        if (e instanceof Blocked) return { outcome: 'refused', message: e.message };
        const code = (e as { code?: unknown }).code;
        // The address of the workspace was taken, or the same request or person came twice at once: look again.
        if (attempt < 4 && (e instanceof Changed || code === '23505' || (e instanceof HttpException && e.getStatus() === 409))) continue;
        if (e instanceof HttpException && e.getStatus() < 500) return { outcome: 'refused', message: e.message.slice(0, 500) };
        throw e;
      }
    }
  }
}

function slugOf(company: string, another: boolean): string {
  const plain = company.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 33).replace(/-+$/, '');
  const s = another || plain.length < 3 ? `${plain || 'team'}-${randomBytes(3).toString('hex')}` : plain;
  return slugSchema.parse(s);
}
