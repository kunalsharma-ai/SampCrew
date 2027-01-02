import { Check as Tick, Minus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Cta, JsonLd, PageHero } from '@/components/site/parts';
import { money, websitePlans, type WebsitePlan, type WebsitePlans } from '@/lib/site/plans';
import { absoluteUrl } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';
import { sampledgeOffer } from '@/lib/sampledge';

export const dynamic = 'force-dynamic';

const SEO = {
  key: 'pricing' as const,
  title: 'Plans and Pricing',
  description: 'SampCrew plans and prices: compare what each plan includes, for monthly and yearly payment.',
  keywords: ['HR software pricing', 'HRMS price per employee', 'SampCrew plans'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

const number = (v: number | null) => (v === null ? 'No limit' : new Intl.NumberFormat('en-IN').format(v));

function Price({ p, plans, currency }: { p: WebsitePlan; plans: WebsitePlans; currency: string | undefined }) {
  const month = p.prices.find((x) => x.currency === currency && x.every === 'month');
  const year = p.prices.find((x) => x.currency === currency && x.every === 'year');
  if (p.priceText || (!month && !year)) return <p className="sx-price"><b className="sx-price-text">{p.priceText || 'Contact us'}</b></p>;
  const yearly = year && (plans.yearlyByMonth ? `${money(year.amount / 12, year.currency)} per ${plans.per} a month` : `${money(year.amount, year.currency)} per ${plans.per} a year`);
  if (!month) return <p className="sx-price"><b>{money(plans.yearlyByMonth ? year!.amount / 12 : year!.amount, year!.currency)}</b><span>per {plans.per} a {plans.yearlyByMonth ? 'month, paid yearly' : 'year'}</span></p>;
  return <p className="sx-price"><b>{money(month.amount, month.currency)}</b><span>per {plans.per} a month</span>{yearly && <small>{yearly}{plans.yearlyByMonth ? ', paid yearly' : ''}</small>}</p>;
}

/** The plans exactly as the SampCrew team keeps them (Console > Plans or the Master Console). Nothing is typed here. */
export default async function PricingPage({ searchParams }: { searchParams: Promise<{ currency?: string }> }) {
  const [plans, account] = await Promise.all([websitePlans(), sampledgeOffer()]);
  const wanted = (await searchParams).currency;
  const currency = plans?.currencies.find((c) => c === wanted) ?? plans?.currencies[0];
  const shown = plans?.plans ?? [];
  const groups = [...new Set(shown[0]?.features.map((f) => f.group) ?? [])];
  const start = (account.live && account.registerUrl) || '/contact';
  const offers = shown.filter((p) => !p.priceText).flatMap((p) => p.prices.filter((x) => x.every === 'month').map((x) => ({ '@type': 'Offer', name: p.name, url: absoluteUrl('/pricing'), priceSpecification: { '@type': 'UnitPriceSpecification', price: x.amount, priceCurrency: x.currency, unitText: `${plans!.per} per month` } })));
  return (
    <>
      <JsonLd data={[webPageLd({ path: '/pricing', name: SEO.title, description: SEO.description }), ...(offers.length ? [{ '@context': 'https://schema.org', '@type': 'Product', name: 'SampCrew', description: SEO.description, offers }] : [])]} />
      <PageHero crumbs={[{ name: 'Pricing', path: '/pricing' }]} eyebrow="Pricing" title={<>A plan for <span className="sx-grad">every team.</span></>} lead={plans?.trial && shown.length ? `Try the ${plans.trial.plan} plan free for ${plans.trial.days} days. No card needed.` : 'Compare what each plan includes, or ask us which one fits.'} />
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }} aria-label="Plans">
        <div className="sx-wrap">
          {!shown.length ? (
            <div className="sx-tile" style={{ maxWidth: '40rem', margin: '0 auto', textAlign: 'center' }} data-testid="plans-unavailable">
              <h2 className="sx-h3">{plans && !plans.subscriptions ? 'SampCrew is free' : 'Our prices cannot be shown right now'}</h2>
              <p style={{ margin: '0.6rem 0 1.25rem' }}>{plans && !plans.subscriptions ? 'There is nothing to choose or pay.' : 'Please try again in a few minutes, or ask us and we will send them to you.'}</p>
              <Link href="/contact" className="sx-btn sx-btn-primary">Contact us</Link>
            </div>
          ) : (
            <>
              {plans!.currencies.length > 1 && (
                <nav className="sx-currency" aria-label="Currency">{plans!.currencies.map((c) => <Link key={c} href={`/pricing?currency=${c}`} scroll={false} aria-current={c === currency ? 'true' : undefined}>{c}</Link>)}</nav>
              )}
              <div className="sx-plans">
                {shown.map((p) => (
                  <article key={p.key} className="sx-tile sx-plan" data-highlighted={p.highlighted || undefined} data-testid={`plan-${p.key}`}>
                    {p.highlighted && <span className="sx-badge">Recommended</span>}
                    <h2 className="sx-h3">{p.name}</h2>
                    {p.text && <p>{p.text}</p>}
                    <Price p={p} plans={plans!} currency={currency} />
                    <Link href={p.priceText || !p.prices.length ? '/contact' : start} className={`sx-btn sx-btn-sm ${p.highlighted ? 'sx-btn-primary' : 'sx-btn-ghost'}`}>{p.priceText || !p.prices.length ? 'Contact us' : 'Get started'}</Link>
                    <ul className="sx-ticks">
                      {p.points.map((x) => <li key={x}><Check /><div><strong>{x}</strong></div></li>)}
                      {p.limits.filter((l) => l.value !== 0).slice(0, 3).map((l) => <li key={l.name}><Check /><div>{l.name}: {number(l.value).toLowerCase()}</div></li>)}
                    </ul>
                  </article>
                ))}
              </div>
              <h2 className="sx-h2 sx-center" id="compare" style={{ marginTop: 'clamp(3.5rem, 7vw, 5.5rem)' }}>Compare plans</h2>
              <div className="sx-compare" role="region" aria-labelledby="compare" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col"><span className="sr-only">Included</span></th>{shown.map((p) => <th key={p.key} scope="col">{p.name}</th>)}</tr></thead>
                  <tbody>
                    {shown[0]!.limits.map((l, i) => <tr key={l.name}><th scope="row">{l.name}</th>{shown.map((p) => <td key={p.key}>{number(p.limits[i]!.value)}</td>)}</tr>)}
                  </tbody>
                  {groups.map((g) => (
                    <tbody key={g ?? ''}>
                      {g && <tr className="sx-compare-group"><th scope="rowgroup" colSpan={shown.length + 1}>{g}</th></tr>}
                      {shown[0]!.features.map((f, i) => f.group === g && (
                        <tr key={f.name}><th scope="row">{f.name}</th>{shown.map((p) => <td key={p.key}>{p.features[i]!.included ? <Tick role="img" aria-label="Included" /> : <Minus role="img" aria-label="Not included" className="no" />}</td>)}</tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </>
          )}
        </div>
      </section>
      <div className="sx-light"><Cta /></div>
    </>
  );
}
