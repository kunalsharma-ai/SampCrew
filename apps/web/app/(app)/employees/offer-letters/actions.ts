'use server';
import type { OfferLetterView, OfferTemplateView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api } from '@/lib/api';

type Body = Record<string, unknown>;
const refresh = () => revalidatePath('/employees/offer-letters');

export async function offerTemplatesAction() {
  return act(() => api<OfferTemplateView[]>('/offer-letters/templates'));
}

export async function offerLettersForDraftAction(hireDraftId: string) {
  return act(() => api<OfferLetterView[]>(`/offer-letters?hireDraftId=${encodeURIComponent(hireDraftId)}`));
}

export async function createOfferLetterAction(body: Body) {
  const r = await act(() => api<OfferLetterView>('/offer-letters', { method: 'POST', body }), 'Offer letter saved as a draft.');
  refresh();
  return r;
}

export async function updateOfferLetterAction(id: string, body: Body, message = 'Offer letter saved.') {
  const r = await act(() => api<OfferLetterView>(`/offer-letters/${id}`, { method: 'PATCH', body }), message);
  refresh();
  return r;
}

export async function createOfferTemplateAction(body: Body) {
  const r = await act(() => api<OfferTemplateView>('/offer-letters/templates', { method: 'POST', body }), 'Template added.');
  refresh();
  return r;
}

export async function updateOfferTemplateAction(id: string, body: Body, message = 'Template saved.') {
  const r = await act(() => api<OfferTemplateView>(`/offer-letters/templates/${id}`, { method: 'PATCH', body }), message);
  refresh();
  return r;
}
