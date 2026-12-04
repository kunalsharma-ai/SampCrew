import type { OfferLetterView, OfferTemplateView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { Me } from '@/lib/types';
import { OfferLettersView } from './offer-letters-view';

export const metadata: Metadata = { title: 'Offer letters' };

/** Offer letters (3 December 2026): every letter made while adding employees, and the company's templates. */
export default async function OfferLettersPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; status?: string; open?: string }> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries({ q: sp.q?.slice(0, 80), status: sp.status === 'draft' || sp.status === 'final' ? sp.status : undefined }).filter((e): e is [string, string] => Boolean(e[1])));
  const [letters, templates, me] = await Promise.all([
    load<OfferLetterView[]>(`/offer-letters?${qs}`),
    load<OfferTemplateView[]>('/offer-letters/templates?archived=true'),
    load<Me>('/me'),
  ]);
  return (
    <>
      <PageHeader title="Offer letters" description="Offer letters made from your templates while adding employees: drafts to finish, final letters, and the templates themselves." />
      <OfferLettersView letters={letters} templates={templates} currency={me.tenant.currency} tab={sp.tab === 'templates' ? 'templates' : 'letters'} filters={{ q: sp.q ?? '', status: sp.status ?? '' }} openId={sp.open ?? null} />
    </>
  );
}
