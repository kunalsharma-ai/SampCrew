import 'server-only';
import { FEATURES, publicPlansSchema, type BooleanFeatureKey, type PublicPlans } from '@crew/contracts';
import { z } from 'zod';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';
const KEEP = 30_000;
const shape = publicPlansSchema.extend({ trial: z.object({ plan: z.string(), days: z.number() }).nullable() });
export type WebsitePlans = PublicPlans & { trial: { plan: string; days: number } | null };
export type WebsitePlan = PublicPlans['plans'][number];

let cached: { at: number; value: WebsitePlans | null } | null = null;
let asking: Promise<WebsitePlans | null> | null = null;

/**
 * SampCrew's plans as they are now (GET /public/plans), kept for half a minute. Null when they cannot be read: the pages
 * then say so and offer contact. Older prices are never shown instead.
 */
export async function websitePlans(): Promise<WebsitePlans | null> {
  if (cached && Date.now() - cached.at < (cached.value ? KEEP : 3000)) return cached.value;
  asking ??= read().then((value) => { cached = { at: Date.now(), value }; asking = null; return value; });
  return asking;
}

async function read(): Promise<WebsitePlans | null> {
  try {
    const res = await fetch(`${API_URL}/api/v1/public/plans`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    const parsed = res.ok ? shape.safeParse(await res.json()) : null;
    return parsed?.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The names of the plans that include every one of these modules, and a short sentence about it. Null when unknown or in no plan. */
export function includedIn(plans: WebsitePlans | null, keys: readonly BooleanFeatureKey[]): { names: string[]; text: string } | null {
  if (!plans?.plans.length || !keys.length) return null;
  const labels = keys.map((k) => FEATURES.find((f) => f.key === k)?.name);
  const has = plans.plans.map((p) => labels.every((l) => p.features.some((f) => f.name === l && f.included)));
  const names = plans.plans.filter((_, i) => has[i]).map((p) => p.name);
  if (!names.length) return null;
  const first = has.indexOf(true);
  const text = names.length === plans.plans.length ? 'Included in every plan' : names.length > 1 && has.slice(first).every(Boolean) ? `Included from the ${names[0]} plan` : `Included in ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : `the ${names[0]} plan`}`;
  return { names, text };
}

export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
}
