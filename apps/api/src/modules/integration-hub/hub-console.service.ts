import { Injectable } from '@nestjs/common';
import {
  type CatalogueState, customProviderDef, type CustomProviderInput, HUB_ACCESS_LABEL, HUB_BUILD_LABEL, HUB_CATEGORIES, HUB_PROVIDER_KEYS, hubActions, hubCategoryName,
  type HubAction, type HubCompanyAccess,
} from '@crew/contracts';
import type { z } from 'zod';
import type { hubCompanyAccessInput, hubPlanRuleInput } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { MongoService as DatabaseService, type PlatformTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { companyFromRow, HubAccessService, ruleFromRow } from './hub-access.service';

/**
 * Console > Integration catalogue. SAMPLEDGE decides what is offered, to which plans, and to which companies, with
 * limits. There is deliberately nothing here that reads, writes, tests or switches on a company's connection: the
 * Console sees only how many connections a company has of each provider, their status and their usage.
 */
@Injectable()
export class HubConsoleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: HubAccessService,
    private readonly audit: AuditService,
  ) {}

  private adminId() {
    return requestContext.platformActor().adminId;
  }

  private async record(tx: PlatformTx, action: string, resourceType: string, resourceId: string, changes: Record<string, unknown>, tenantId: string | null = null) {
    if (tenantId) await this.audit.record(tx, { tenantId, action, resourceType, resourceId, changes, metadata: { by: 'SAMPLEDGE' } });
    await this.audit.record(tx, { tenantId: null, action: `platform.${action.replace(/\./g, '_')}`, resourceType, resourceId, changes });
  }

  async catalogue() {
    return this.db.platform(async (tx) => {
      const list = await this.access.catalogue(tx);
      const rows = await tx.collection<{ tenant_id: string; provider: string; status: string }>('integration_connections').find({ status: { $ne: 'disconnected' } }, { projection: { tenant_id: 1, provider: 1, status: 1 } });
      const usedBy = new Map<string, Set<string>>();
      const errors = new Map<string, number>();
      for (const r of rows) {
        usedBy.set(r.provider, (usedBy.get(r.provider) ?? new Set()).add(r.tenant_id));
        if (r.status === 'error') errors.set(r.provider, (errors.get(r.provider) ?? 0) + 1);
      }
      const plans = await tx.collection('plans').find({ archived_at: null }, { sort: { sort_order: 1 }, projection: { key: 1, name: 1 } });
      const planRules = new Map((await tx.collection('integration_plan_rules').find({})).map((r) => [r.plan_key as string, r]));
      const features = await tx.collection<{ plan_id: string; feature_key: string }>('plan_features').find({ feature_key: 'integrations_advanced' }, { projection: { plan_id: 1, feature_key: 1 } });
      const advanced = new Set(features.map((f) => f.plan_id));
      // Console-made providers carry what was typed, so the Console can edit them.
      const inputs = new Map((await tx.collection('integration_catalogue').find({ custom: true }, { projection: { key: 1, definition: 1 } })).map((r) => [r.key as string, r.definition as CustomProviderInput]));
      return {
        categories: HUB_CATEGORIES,
        providers: list.map(({ def, state }) => ({
          key: def.key, name: def.name, category: def.category, categoryName: hubCategoryName(def.category), description: def.description, build: def.build, buildLabel: HUB_BUILD_LABEL[def.build],
          tier: def.tier, actions: hubActions(def), state, custom: !!def.custom, companies: usedBy.get(def.key)?.size ?? 0, errors: errors.get(def.key) ?? 0, ...(def.custom ? { input: inputs.get(def.key) ?? null } : {}),
        })),
        plans: plans.map((p) => ({ key: p.key as string, name: p.name as string, rule: ruleFromRow(p.key as string, planRules.get(p.key as string), advanced.has(p.id as string)) })),
      };
    });
  }

  async setState(key: string, state: CatalogueState) {
    await this.db.platform(async (tx) => {
      const known = HUB_PROVIDER_KEYS.includes(key) || (await tx.collection('integration_catalogue').exists({ key, custom: true }));
      if (!known) throw Errors.notFound('Provider');
      const t = tx.collection('integration_catalogue');
      const before = await t.findOne({ key });
      if (before) await t.updateOne({ key }, { $set: { state, updated_by_admin_id: this.adminId(), updated_at: new Date() } });
      else await t.insert({ key, state, custom: false, updated_by_admin_id: this.adminId() });
      await this.record(tx, 'integration_catalogue.state_changed', 'integration_provider', key, { from: before?.state ?? 'offered', to: state });
    });
    return { key, state };
  }

  /** A provider defined by the Console. It starts hidden; offer it, then add it to plans or grant it to companies. */
  async createProvider(input: CustomProviderInput) {
    const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'provider';
    return this.db.platform(async (tx) => {
      let key = `x_${slug}`;
      for (let n = 2; HUB_PROVIDER_KEYS.includes(key) || (await tx.collection('integration_catalogue').exists({ key })); n++) key = `x_${slug}_${n}`;
      customProviderDef(key, input);
      await tx.collection('integration_catalogue').insert({ key, state: 'hidden', custom: true, definition: input, updated_by_admin_id: this.adminId() });
      await this.record(tx, 'integration_catalogue.provider_created', 'integration_provider', key, { name: input.name, category: input.category, auth: input.auth });
      return { key };
    });
  }

  async updateProvider(key: string, input: CustomProviderInput) {
    await this.db.platform(async (tx) => {
      const row = await tx.collection('integration_catalogue').findOne({ key, custom: true });
      if (!row) throw Errors.notFound('Provider');
      await tx.collection('integration_catalogue').updateOne({ key }, { $set: { definition: input, updated_by_admin_id: this.adminId(), updated_at: new Date() } });
      await this.record(tx, 'integration_catalogue.provider_changed', 'integration_provider', key, { from: row.definition, to: input });
    });
    return { key };
  }

  async setPlanRule(planKey: string, input: z.infer<typeof hubPlanRuleInput>) {
    await this.db.platform(async (tx) => {
      if (!(await tx.collection('plans').exists({ key: planKey }))) throw Errors.notFound('Plan');
      await this.checkKeys(tx, [...input.providers, ...input.addonProviders]);
      const t = tx.collection('integration_plan_rules');
      const before = await t.findOne({ plan_key: planKey });
      const values = { mode: input.mode, categories: input.categories, providers: input.providers, addon_providers: input.addonProviders, max_connections: input.maxConnections, monthly_calls: input.monthlyCalls, updated_by_admin_id: this.adminId(), updated_at: new Date() };
      if (before) await t.updateOne({ plan_key: planKey }, { $set: values });
      else await t.insert({ plan_key: planKey, ...values });
      await this.record(tx, 'integration_plan.rule_changed', 'plan', planKey, { from: before ? { mode: before.mode, categories: before.categories, providers: before.providers, addonProviders: before.addon_providers, maxConnections: before.max_connections, monthlyCalls: before.monthly_calls } : null, to: input });
    });
    return this.catalogue();
  }

  private async checkKeys(tx: PlatformTx, keys: string[]) {
    const custom = new Set(await tx.collection('integration_catalogue').distinct<string>('key', { custom: true }));
    const bad = keys.filter((k) => !HUB_PROVIDER_KEYS.includes(k) && !custom.has(k));
    if (bad.length) throw Errors.validation([{ path: 'providers', message: `Unknown providers: ${bad.join(', ')}` }]);
  }

  /** One company: its plan's rule, the Console's choices for it, and what it has connected (no details). */
  async company(tenantId: string) {
    const tenant = await this.db.platform((tx) => tx.collection('tenants').findOne({ id: tenantId }, { projection: { name: 1 } }));
    if (!tenant) throw Errors.notFound('Workspace');
    const acc = await this.access.forCompany(tenantId);
    const conns = await this.db.platform((tx) => tx.collection<{ provider: string; status: string; last_used_at: Date | null }>('integration_connections').find({ tenant_id: tenantId, status: { $ne: 'disconnected' } }, { projection: { provider: 1, status: 1, last_used_at: 1 } }));
    const since = new Date(); since.setUTCDate(1); since.setUTCHours(0, 0, 0, 0);
    const calls = await this.db.platform((tx) => tx.collection('integration_logs').count({ tenant_id: tenantId, metered: true, created_at: { $gte: since } }));
    return {
      tenantId, name: tenant.name as string, planKey: acc.planKey, rule: acc.rule, company: acc.company,
      limits: { maxConnections: acc.maxConnections, monthlyCalls: acc.monthlyCalls, connections: conns.length, callsThisMonth: calls },
      providers: acc.providers.map((p) => {
        const mine = conns.filter((c) => c.provider === p.def.key);
        return {
          key: p.def.key, name: p.def.name, category: p.def.category, build: p.def.build, actions: hubActions(p.def), state: p.state, access: p.access, accessLabel: HUB_ACCESS_LABEL[p.access],
          restricted: p.restricted, connected: mine.length, errors: mine.filter((c) => c.status === 'error').length, custom: !!p.def.custom,
        };
      }),
    };
  }

  async setCompany(tenantId: string, input: z.infer<typeof hubCompanyAccessInput>) {
    await this.db.platform(async (tx) => {
      if (!(await tx.collection('tenants').exists({ id: tenantId }))) throw Errors.notFound('Workspace');
      await this.checkKeys(tx, [...input.granted, ...input.blocked, ...Object.keys(input.restricted)]);
      const restricted = Object.fromEntries(Object.entries(input.restricted).filter(([, v]) => v.length).map(([k, v]) => [k, [...new Set(v)] as HubAction[]]));
      const t = tx.collection('integration_company_access');
      const before = await t.findOne({ tenant_id: tenantId });
      const values = { granted: input.granted, blocked: input.blocked, blocked_categories: input.blockedCategories, restricted, max_connections: input.maxConnections, monthly_calls: input.monthlyCalls, note: input.note, updated_by_admin_id: this.adminId(), updated_at: new Date() };
      if (before) await t.updateOne({ tenant_id: tenantId }, { $set: values });
      else await t.insert({ tenant_id: tenantId, ...values });
      const from: HubCompanyAccess = companyFromRow(before);
      await this.record(tx, 'integrations.access_changed', 'tenant', tenantId, { from, to: { ...input, restricted } }, tenantId);
    });
    return this.company(tenantId);
  }
}
