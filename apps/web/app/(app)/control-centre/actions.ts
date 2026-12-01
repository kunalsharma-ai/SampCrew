'use server';
import type { AdminCentreView, AdminHandOverInput, DashboardDesignInput, DashboardDesignView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

/** Lets an HR Workspace change an area too, or takes it back (saved as its Workspace Permissions switch). */
export async function handOverAction(input: AdminHandOverInput) {
  const r = await act(() => api<AdminCentreView>('/admin-centre/hand-over', { method: 'PUT', body: input }), input.on ? 'Handed over. That HR Workspace can now change this too.' : 'Taken back. Only the Super Workspace changes this now.');
  revalidatePath('/control-centre');
  revalidatePath('/settings/workspace-permissions');
  return r;
}

/** Saves the cards of one dashboard for the whole company. */
export async function saveDashboardDesignAction(input: DashboardDesignInput) {
  const r = await act(() => api<DashboardDesignView>('/admin-centre/dashboard-design', { method: 'PUT', body: input }), 'Saved. Every dashboard at this level now shows these cards.');
  revalidatePath('/control-centre/dashboards');
  revalidatePath('/');
  revalidatePath('/my-day');
  return r;
}
