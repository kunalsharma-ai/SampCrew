import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { CareerContext, CareerProfile } from '../../career-types';
import { CareerShell } from '../../career-ui';
import { ProfileView } from './profile-view';

export const metadata: Metadata = { title: 'Career application' };

export default async function CareerApplicationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [ctx, p] = await Promise.all([load<CareerContext>('/career-enquiry/context'), load<CareerProfile>(`/career-enquiry/applications/${id}`)]);
  return (
    <CareerShell ctx={ctx} current="/career-enquiry/applications" title={p.application.name || 'Candidate'} description={`${p.application.code} · ${p.application.position ?? (p.application.kind === 'enquiry' ? 'Career enquiry' : 'Position not given')}${p.application.websiteName ? ` · from ${p.application.websiteName}` : ''}`}>
      <ProfileView ctx={ctx} p={p} tab={sp.tab ?? 'overview'} />
    </CareerShell>
  );
}
