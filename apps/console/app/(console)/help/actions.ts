'use server';
import type {
  HelpArticleInput, HelpArticleSummary, HelpCategoryInput, HelpCategoryView, HelpNoticeInput, HelpOrgSettings, HelpQueryCategoryInput, HelpQueryStatus, HelpReplyInput, HelpSettings, HelpWalkthroughInput,
} from '@crew/contracts';
import { revalidatePath } from 'next/cache';
import { act, api, apiForm } from '@/lib/api';

// Answering queries that reached SampCrew Support ------------------------------------------------------------

export async function consoleReplyAction(id: string, input: Partial<HelpReplyInput> & { body: string }) {
  const r = await act(() => api(`/platform/help/queries/${id}/replies`, { method: 'POST', body: { ...input, fileIds: [] } }));
  revalidatePath(`/help-queries/${id}`);
  return r;
}

export async function consoleStatusAction(id: string, status: HelpQueryStatus, note?: string | null) {
  const r = await act(() => api(`/platform/help/queries/${id}/status`, { method: 'PUT', body: { status, note: note ?? null } }));
  revalidatePath('/help-queries');
  return r;
}

export async function consoleAssignAction(id: string, assigneeId: string | null) {
  return act(() => api(`/platform/help/queries/${id}/assignee`, { method: 'PUT', body: { assigneeId } }));
}

// The content manager -----------------------------------------------------------------------------------------

const done = () => { revalidatePath('/help-content'); revalidatePath('/help'); };

export async function saveCategoryAction(id: string | null, input: HelpCategoryInput) {
  const r = await act(() => api<{ id: string }>(id ? `/platform/help/manage/categories/${id}` : '/platform/help/manage/categories', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Category saved.' : 'Category created.');
  done();
  return r;
}

export async function deleteCategoryAction(id: string) {
  const r = await act(() => api(`/platform/help/manage/categories/${id}`, { method: 'DELETE' }), 'Category deleted.');
  done();
  return r;
}

export async function saveArticleAction(id: string | null, input: HelpArticleInput) {
  const r = await act(() => api<{ id: string }>(id ? `/platform/help/manage/articles/${id}` : '/platform/help/manage/articles', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Article saved.' : 'Article created.');
  done();
  return r;
}

export async function articleStatusAction(id: string, status: 'published' | 'draft' | 'archived', notify = false) {
  const r = await act(() => api(`/platform/help/manage/articles/${id}/status`, { method: 'PUT', body: { status, notify } }), status === 'published' ? 'Published.' : status === 'archived' ? 'Archived: hidden from readers, kept here.' : 'Unpublished: saved as a draft.');
  done();
  return r;
}

export async function deleteArticleAction(id: string) {
  const r = await act(() => api(`/platform/help/manage/articles/${id}`, { method: 'DELETE' }), 'Article deleted.');
  done();
  return r;
}

export async function saveQueryCategoryAction(id: string | null, input: HelpQueryCategoryInput) {
  const r = await act(() => api(id ? `/platform/help/manage/query-categories/${id}` : '/platform/help/manage/query-categories', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Query category saved.' : 'Query category created.');
  done();
  return r;
}

export async function deleteQueryCategoryAction(id: string) {
  const r = await act(() => api(`/platform/help/manage/query-categories/${id}`, { method: 'DELETE' }), 'Query category deleted.');
  done();
  return r;
}

export async function saveHelpSettingsAction(input: HelpSettings) {
  const r = await act(() => api('/platform/help/manage/settings', { method: 'PUT', body: input }), 'Settings saved.');
  done();
  return r;
}

// Reading helpers ------------------------------------------------------------------------------------------------

export async function consoleSuggestAction(q: string) {
  return act(() => api<{ articles: HelpArticleSummary[]; categories: HelpCategoryView[] }>(`/platform/help/suggest?${new URLSearchParams({ q: q.slice(0, 120) })}`));
}

// Questions: SampConnect and conversion ----------------------------------------------------------------------------

export async function consoleConnectAction(id: string) {
  return act(() => api<{ url: string }>(`/platform/help/queries/${id}/connect`, { method: 'POST', body: { view: 'tab' } }));
}

export async function convertQueryAction(id: string, kind: 'faq' | 'article' | 'troubleshooting', categoryId: string) {
  const r = await act(() => api<{ articleId: string; redacted: string[] }>(`/platform/help/queries/${id}/convert`, { method: 'POST', body: { kind, categoryId } }));
  done();
  revalidatePath(`/help-queries/${id}`);
  return r;
}

// Article tools ----------------------------------------------------------------------------------------------------

export async function duplicateArticleAction(id: string) {
  const r = await act(() => api<{ id: string; slug: string }>(`/platform/help/manage/articles/${id}/duplicate`, { method: 'POST' }), 'Copied as a new draft.');
  done();
  return r;
}

export async function restoreRevisionAction(id: string, revisionId: string) {
  const r = await act(() => api<{ ok: boolean; version: number }>(`/platform/help/manage/articles/${id}/revisions/${revisionId}/restore`, { method: 'POST' }), 'Earlier version restored as a draft.');
  done();
  revalidatePath(`/help-content/articles/${id}`);
  return r;
}

export async function helpMediaAction(form: FormData) {
  return act(() => apiForm<{ id: string; url: string; type: string; size: number }>('/platform/help/manage/media', form));
}

// Known issues and maintenance -------------------------------------------------------------------------------------

export async function saveNoticeAction(id: string | null, input: HelpNoticeInput) {
  const r = await act(() => api(id ? `/platform/help/manage/notices/${id}` : '/platform/help/manage/notices', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Notice saved.' : 'Notice created.');
  done();
  return r;
}

export async function noticeUpdateAction(id: string, input: { state: string; text: string; notify: boolean }) {
  const r = await act(() => api(`/platform/help/manage/notices/${id}/updates`, { method: 'POST', body: input }), 'Update posted.');
  done();
  return r;
}

export async function deleteNoticeAction(id: string) {
  const r = await act(() => api(`/platform/help/manage/notices/${id}`, { method: 'DELETE' }), 'Notice deleted.');
  done();
  return r;
}

// Walkthroughs -----------------------------------------------------------------------------------------------------

export async function saveWalkthroughAction(id: string | null, input: HelpWalkthroughInput) {
  const r = await act(() => api(id ? `/platform/help/manage/walkthroughs/${id}` : '/platform/help/manage/walkthroughs', { method: id ? 'PUT' : 'POST', body: input }), id ? 'Walkthrough saved.' : 'Walkthrough created.');
  done();
  return r;
}

export async function deleteWalkthroughAction(id: string) {
  const r = await act(() => api(`/platform/help/manage/walkthroughs/${id}`, { method: 'DELETE' }), 'Walkthrough deleted.');
  done();
  return r;
}

// Company help content: permission per company and approvals ------------------------------------------------------

export async function orgSettingsAction(tenantId: string, input: HelpOrgSettings) {
  const r = await act(() => api(`/platform/help/manage/organizations/${tenantId}`, { method: 'PUT', body: input }), 'Saved.');
  done();
  return r;
}

export async function reviewAction(id: string, approve: boolean, note: string | null) {
  const r = await act(() => api(`/platform/help/manage/reviews/${id}`, { method: 'POST', body: { approve, note } }), approve ? 'Approved and published.' : 'Sent back to the company with your note.');
  done();
  return r;
}

export async function feedbackReviewedAction(id: string, reviewed: boolean) {
  const r = await act(() => api(`/platform/help/manage/feedback/${id}`, { method: 'PUT', body: { reviewed } }));
  done();
  return r;
}
