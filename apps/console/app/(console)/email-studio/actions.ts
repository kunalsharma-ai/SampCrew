'use server';
import type { StudioBlock } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';
import { inlineEmailImages } from '@/lib/inline-email-images';

const refresh = () => revalidatePath('/email-studio');

export async function saveStudioSettingsAction(input: Record<string, unknown>) {
  const r = await act(() => api('/platform/email-studio/settings', { method: 'PUT', body: input }), 'Saved for every company. It applies within 15 seconds.');
  refresh();
  return r;
}
export async function saveCompanyStudioAction(tenantId: string, input: Record<string, unknown>) {
  const r = await act(() => api(`/platform/email-studio/companies/${tenantId}`, { method: 'PUT', body: input }), 'Saved for this company.');
  refresh();
  return r;
}
export async function loadDefaultTemplateAction(eventKey: string) {
  return act(() =>
    api<{ eventKey: string; name: string; subject: string; preheader: string; design: string; useBrandColours: boolean; blocks: StudioBlock[]; html: string | null; status: string; custom: boolean }>(
      `/platform/email-studio/templates/${encodeURIComponent(eventKey)}`,
    ),
  );
}
export async function saveDefaultTemplateAction(eventKey: string, input: Record<string, unknown>) {
  const r = await act(
    () => api(`/platform/email-studio/templates/${encodeURIComponent(eventKey)}`, { method: 'PUT', body: input }),
    'Default saved. Every company without its own version uses it now.',
  );
  refresh();
  return r;
}
export async function resetDefaultTemplateAction(eventKey: string) {
  const r = await act(() => api(`/platform/email-studio/templates/${encodeURIComponent(eventKey)}`, { method: 'DELETE' }), 'Back to the built-in design.');
  refresh();
  return r;
}
export async function previewDefaultAction(input: Record<string, unknown>) {
  return act(async () => {
    const r = await api<{ subject: string; html: string; unknown: string[] }>('/platform/email-studio/preview', { method: 'POST', body: input });
    return { ...r, html: await inlineEmailImages(r.html) };
  });
}
