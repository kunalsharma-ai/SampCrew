'use server';
import type { OfferLetterView, OfferTemplateImportResult, OfferTemplateView } from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';

export type OfferSendResult = { letter: OfferLetterView; temporaryPassword: string | null; mailReady: boolean };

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

export async function updateOfferDesignAction(id: string, body: Body) {
  const r = await act(() => api<OfferTemplateView>(`/offer-letters/templates/${id}/design`, { method: 'PATCH', body }), 'Letterhead saved.');
  refresh();
  return r;
}

/** Letterhead PDF, header or footer picture (form field "file"). */
export async function uploadOfferDesignAction(id: string, part: 'letterhead' | 'header' | 'footer', form: FormData) {
  const r = await act(() => apiForm<OfferTemplateView>(`/offer-letters/templates/${id}/design/${part}`, form), part === 'letterhead' ? 'Letterhead uploaded.' : `${part === 'header' ? 'Header' : 'Footer'} picture uploaded.`);
  refresh();
  return r;
}

export async function removeOfferDesignAction(id: string, part: 'letterhead' | 'header' | 'footer') {
  const r = await act(() => api<OfferTemplateView>(`/offer-letters/templates/${id}/design/${part}`, { method: 'DELETE' }), 'Removed.');
  refresh();
  return r;
}

/** A new template from the company's Word letter (form fields "file" and "name"). */
export async function importOfferTemplateAction(form: FormData) {
  const r = await act(() => apiForm<OfferTemplateImportResult>('/offer-letters/templates/import', form), 'Your letter is now a template.');
  refresh();
  return r;
}

export async function sendOfferLetterAction(id: string, body: Body) {
  const r = await act(() => api<OfferSendResult>(`/offer-letters/${id}/send`, { method: 'POST', body }), 'Offer letter sent.');
  refresh();
  return r;
}
