import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { CareerContext, CareerList } from '../career-types';
import { CareerShell } from '../career-ui';
import { ApplicationsView } from './applications-view';

export const metadata: Metadata = { title: 'Career applications' };

const KEYS = ['q', 'stage', 'position', 'department', 'kind', 'assigned', 'crm', 'from', 'to', 'sort'] as const;

export default async function CareerApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const board = sp.view === 'board';
  const q = new URLSearchParams();
  for (const k of KEYS) if (sp[k] && !(board && k === 'stage')) q.set(k, sp[k]!);
  q.set('limit', board ? '500' : '200');
  const [ctx, list] = await Promise.all([load<CareerContext>('/career-enquiry/context'), load<CareerList>(`/career-enquiry/applications?${q}`)]);
  return (
    <CareerShell ctx={ctx} current={board ? '/career-enquiry/applications?view=board' : '/career-enquiry/applications'} title={board ? 'Pipeline board' : 'Applications'}
      description={board ? 'Drag a card to another stage. The candidate’s history and the website are updated.' : 'Every application and enquiry from the website. Search, filter and open a candidate.'}>
      <ApplicationsView ctx={ctx} list={list} board={board} filters={Object.fromEntries(KEYS.map((k) => [k, sp[k] ?? '']))} />
    </CareerShell>
  );
}
