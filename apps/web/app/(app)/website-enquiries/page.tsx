import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { CareerContext, CareerList, CareerProfile } from '../career-enquiry/career-types';
import { InboxView } from './inbox-view';

export const metadata: Metadata = { title: 'Website Enquiries' };

const SHOW: Record<string, Record<string, string>> = { all: {}, new: { stage: 'new_application' }, out: { crm: 'out' }, in: { crm: 'in' } };

/**
 * Website Enquiries: every job application and career enquiry from the company website, as one inbox for Super
 * Workspace and HR Workspace. The list on the left, the chosen applicant on the right with the CV and every detail
 * they gave, and one button that adds them to Candidate CRM with all of it.
 */
export default async function WebsiteEnquiriesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const show = sp.show && SHOW[sp.show] ? sp.show : 'all';
  const q = new URLSearchParams({ ...SHOW[show], limit: '300', ...(sp.q ? { q: sp.q } : {}) });
  const [ctx, list] = await Promise.all([load<CareerContext>('/career-enquiry/context'), load<CareerList>(`/career-enquiry/applications?${q}`)]);
  const id = sp.id && /^[0-9a-f-]{36}$/.test(sp.id) ? sp.id : null;
  const profile = id ? await load<CareerProfile>(`/career-enquiry/applications/${id}`) : null;
  return <InboxView ctx={ctx} list={list} profile={profile} show={show} q={sp.q ?? ''} />;
}
