import { Injectable } from '@nestjs/common';
import {
  type CatalogueState, customProviderDef, type CustomProviderInput, defaultHubPlanRule, EMPTY_COMPANY_ACCESS, HUB_PROVIDERS, type HubAccess, hubAccessFor, type HubAction,
  type HubCompanyAccess, type HubPlanRule, type HubProviderDef, UNLIMITED_HUB,
} from '@crew/contracts';
import { MongoService as DatabaseService, type PlatformTx, type TenantTx } from '../../platform/database/mongo.service';
import { loadEntitlements } from '../../platform/entitlements/entitlements.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
type AnyTx = TenantTx | PlatformTx;

export interface CompanyHubAccess {
  planKey: string | null;
  rule: HubPlanRule;
  company: HubCompanyAccess;
  /** Every provider in the master catalogue (built in and Console-made) with this company's access. */
  providers: { def: HubProviderDef; state: CatalogueState; access: HubAccess; restricted: HubAction[] }[];
  maxConnections: number;
  monthlyCalls: number;
}

export function ruleFromRow(planKey: string, r: Doc | null | undefined, hasAdvanced: boolean): HubPlanRule {
  if (!r) return defaultHubPlanRule(planKey, hasAdvanced);
  return {
    planKey, mode: r.mode, categories: r.categories ?? [], providers: r.providers ?? [], addonProviders: r.addon_providers ?? [],
    maxConnections: r.max_connections ?? UNLIMITED_HUB, monthlyCalls: r.monthly_calls ?? UNLIMITED_HUB,
  };
}

export function companyFromRow(r: Doc | null | undefined): HubCompanyAccess {
  if (!r) return { ...EMPTY_COMPANY_ACCESS };
  return {
    granted: r.granted ?? [], blocked: r.blocked ?? [], blockedCategories: r.blocked_categories ?? [], restricted: r.restricted ?? {},
    maxConnections: r.max_connections ?? null, monthlyCalls: r.monthly_calls ?? null, note: r.note ?? '',
  };
}

/**
 * What the master catalogue, the company's plan and the Console's choices for the company allow. Worked out on
 * every request (no cache), so a Console change applies at once. Read-only for companies.
 */
@Injectable()
export class HubAccessService {
  constructor(private readonly db: DatabaseService) {}

  /** The master catalogue: built-in providers plus the Console's own, with their state. */
  async catalogue(tx: AnyTx): Promise<{ def: HubProviderDef; state: CatalogueState }[]> {
    const rows = await tx.collection('integration_catalogue').find({});
    const byKey = new Map(rows.map((r) => [r.key as string, r]));
    const builtIn = HUB_PROVIDERS.map((def) => ({ def, state: ((byKey.get(def.key)?.state as CatalogueState | undefined) ?? 'offered') }));
    const custom = rows.filter((r) => r.custom && r.definition).map((r) => ({ def: customProviderDef(r.key as string, r.definition as CustomProviderInput), state: r.state as CatalogueState }));
    return [...builtIn, ...custom];
  }

  async customDefs(tx: AnyTx): Promise<HubProviderDef[]> {
    return (await this.catalogue(tx)).filter((c) => c.def.custom).map((c) => c.def);
  }

  async provider(tx: AnyTx, key: string): Promise<HubProviderDef | undefined> {
    return (await this.catalogue(tx)).find((c) => c.def.key === key)?.def;
  }

  /** The current company's access (inside its own transaction). */
  async forTenant(tx: TenantTx): Promise<CompanyHubAccess> {
    const e = await loadEntitlements(tx);
    const planKey = e.planKey;
    const rule = ruleFromRow(planKey ?? 'none', planKey ? await tx.collection('integration_plan_rules').findOne({ plan_key: planKey }) : null, e.features.has('integrations_advanced'));
    const company = companyFromRow(await tx.collection('integration_company_access').findOne({}));
    return this.resolve(await this.catalogue(tx), planKey, rule, company);
  }

  /** Any company's access, for the Console. */
  async forCompany(tenantId: string): Promise<CompanyHubAccess> {
    return this.db.tenant((tx) => this.forTenant(tx), { tenantId });
  }

  resolve(catalogue: { def: HubProviderDef; state: CatalogueState }[], planKey: string | null, rule: HubPlanRule, company: HubCompanyAccess): CompanyHubAccess {
    return {
      planKey, rule, company,
      providers: catalogue.map(({ def, state }) => ({ def, state, access: hubAccessFor(def, state, rule, company), restricted: (company.restricted[def.key] ?? []) as HubAction[] })),
      maxConnections: company.maxConnections ?? rule.maxConnections,
      monthlyCalls: company.monthlyCalls ?? rule.monthlyCalls,
    };
  }
}
