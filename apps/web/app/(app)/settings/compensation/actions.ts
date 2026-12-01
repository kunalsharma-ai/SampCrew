'use server';
import type { CompensationSettings, CompensationSettingsInput } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

export async function saveCompensationSettingsAction(body: CompensationSettingsInput) {
  const r = await act(() => api<CompensationSettings>('/compensation/settings', { method: 'PUT', body }), 'Salary components saved');
  revalidatePath('/settings/compensation');
  revalidatePath('/employees');
  return r;
}
