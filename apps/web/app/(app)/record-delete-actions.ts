'use server';
import { revalidatePath } from 'next/cache';
import { RECORD_DELETE_KIND, recordDeletePath } from '@crew/contracts';
import { act, api } from '@/lib/api';

/**
 * Delete anything (DELETE /records/<kind>/<id>): the password was typed in the dialog just before (delete-guard), and
 * the API checks the delete area the level above gave. `paths` are the pages to refresh afterwards.
 */
export async function deleteRecordAction(kind: string, id: string, paths: string[] = []) {
  const label = RECORD_DELETE_KIND[kind]?.label ?? 'Record';
  const r = await act(() => api<{ deleted: true; removed: Record<string, number> }>(recordDeletePath(kind, id), { method: 'DELETE' }), `${label} deleted.`);
  for (const p of paths) revalidatePath(p);
  return r;
}
