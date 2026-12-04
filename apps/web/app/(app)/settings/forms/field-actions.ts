'use server';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

const refresh = () => revalidatePath('/settings/forms');

export async function saveFieldAction(id: string | null, body: Record<string, unknown>) {
  const r = await act(() => api<{ valuesNotMatchingType?: number }>(id ? `/custom-fields/${id}` : '/custom-fields', { method: id ? 'PATCH' : 'POST', body }), id ? 'Field saved. Existing values are kept.' : 'Field added.');
  refresh();
  return r;
}

export async function archiveFieldAction(id: string, archived: boolean) {
  const r = await act(() => api(`/custom-fields/${id}/archive`, { method: 'POST', body: { archived } }), archived ? 'Field deleted. Answers already saved on records are kept: bring it back under Deleted added fields any time.' : 'Field brought back.');
  refresh();
  return r;
}

/**
 * Deletes an added field (one password confirmation). The API removes a field that never held a value and archives
 * one that holds answers on records: it then moves to "Deleted added fields" with its answers kept, to bring back.
 */
export async function deleteFieldAction(id: string) {
  const r = await act(() => api<{ archived: boolean; valuesKept: number }>(`/custom-fields/${id}`, { method: 'DELETE' }));
  refresh();
  if (!r.ok) return r;
  const kept = r.data?.archived ? r.data.valuesKept : 0;
  return { ...r, message: kept ? `Field deleted. The answers on ${kept} record${kept === 1 ? '' : 's'} are kept: bring it back under Deleted added fields any time.` : 'Field deleted.' };
}

export async function reorderFieldsAction(entity: string, ids: string[]) {
  const r = await act(() => api('/custom-fields/order', { method: 'PUT', body: { entity, ids } }), 'Order saved.');
  refresh();
  return r;
}
