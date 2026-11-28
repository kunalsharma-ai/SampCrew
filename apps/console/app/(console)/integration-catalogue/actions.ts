'use server';
import type { CustomProviderInput, HubCompanyAccess } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const done = <T,>(r: T, tenantId?: string) => {
  revalidatePath('/integration-catalogue');
  if (tenantId) revalidatePath(`/tenants/${tenantId}/integrations`);
  return r;
};

export async function setProviderStateAction(key: string, state: 'offered' | 'hidden') {
  return done(await act(() => api(`/platform/integration-catalogue/providers/${key}/state`, { method: 'PUT', body: { state } }), state === 'offered' ? 'Offered to companies (on the plans that include it).' : 'Hidden. Companies can no longer use it.'));
}

export async function setPlanRuleAction(planKey: string, body: { mode: 'all' | 'selected'; categories: string[]; providers: string[]; addonProviders: string[]; maxConnections: number; monthlyCalls: number }) {
  return done(await act(() => api(`/platform/integration-catalogue/plans/${planKey}`, { method: 'PUT', body }), 'Plan rule saved. Companies on this plan see it at once.'));
}

export async function createProviderAction(body: CustomProviderInput) {
  return done(await act(() => api<{ key: string }>('/platform/integration-catalogue/providers', { method: 'POST', body }), 'Connection type created. It is hidden until you offer it.'));
}

export async function updateProviderAction(key: string, body: CustomProviderInput) {
  return done(await act(() => api(`/platform/integration-catalogue/providers/${key}`, { method: 'PUT', body }), 'Connection type saved'));
}

export async function setCompanyAccessAction(tenantId: string, body: HubCompanyAccess) {
  return done(await act(() => api(`/platform/integration-catalogue/companies/${tenantId}`, { method: 'PUT', body }), 'Saved. The company sees the change at once.'), tenantId);
}
