import { ArrowRight, Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PlanBadge } from '@/components/site/feature-row';
import { BrowserBar, Check, Cta, Icon, JsonLd, PageHero, Reveal, ShotImg } from '@/components/site/parts';
import { FEATURE_BY_SLUG, LEVELS, featureNames } from '@/lib/site/content';
import { includedIn, websitePlans } from '@/lib/site/plans';
import { siteUrl } from '@/lib/site/config';
import { faqLd, pageMetadata, serviceLd, webPageLd } from '@/lib/site/seo';
import { FEATURE_SLUGS, type FeatureSlug } from '@/lib/site/routes';

export function generateStaticParams() {
  return FEATURE_SLUGS.map((slug) => ({ slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const f = FEATURE_BY_SLUG[(await params).slug as FeatureSlug];
  if (!f) return {};
  return pageMetadata({ key: `feature:${f.slug}` as const, title: f.seoTitle, description: f.description, keywords: [f.primaryKeyword, ...f.keywords], image: f.shot });
}

export default async function FeaturePage({ params }: { params: Promise<{ slug: string }> }) {
  const f = FEATURE_BY_SLUG[(await params).slug as FeatureSlug];
  if (!f) notFound();
  const path = `/features/${f.slug}`;
  const all = await websitePlans();
  const plans = (f.planKeys ?? f.featureKeys).flatMap((k) => { const a = includedIn(all, [k]); return a ? [{ name: featureNames([k])[0]!, text: a.text }] : []; });
  return (
    <>
      <JsonLd data={[webPageLd({ path, name: f.seoTitle, description: f.description }), serviceLd({ name: `SampCrew ${f.name}`, description: f.description, path, keyword: f.primaryKeyword }), faqLd(f.faqs)]} />
      <PageHero crumbs={[{ name: 'Features', path: '/features' }, { name: f.name, path }]} eyebrow={f.name} title={f.headline} lead={f.intro}>
        <div className="sx-actions sx-fade-up" style={{ '--d': '0.35s', alignItems: 'center' } as React.CSSProperties}>
          <Link href="/contact" className="sx-btn sx-btn-primary">Get started <ArrowRight aria-hidden /></Link>
          <Link href="/login" className="sx-btn sx-btn-ghost">Sign in</Link>
          <PlanBadge f={f} />
        </div>
      </PageHero>

      <section aria-label={`${f.name} screenshot`} style={{ paddingBottom: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap">
          <Reveal kind="scale" className="sx-show-frame">
            <div className="sx-stage-glow" aria-hidden />
            <figure className="sx-browser" style={{ margin: 0 }}>
              <BrowserBar url={siteUrl().replace(/^https?:\/\//, '')} />
              <div className="sx-shot"><ShotImg k={f.shot} priority /></div>
              <figcaption className="sr-only">SampCrew {f.name}, from the demo workspace</figcaption>
            </figure>
          </Reveal>
        </div>
      </section>

      <section className="sx-section sx-light" aria-labelledby="caps-title">
        <div className="sx-wrap">
          <Reveal className="sx-head">
            <p className="sx-eyebrow">Key capabilities</p>
            <h2 id="caps-title" className="sx-h2">What {f.name.toLowerCase()} in SampCrew does</h2>
          </Reveal>
          <div className="sx-bento" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 17rem), 1fr))' }}>
            {f.capabilities.map((c, i) => (
              <Reveal key={c.title} className="sx-tile" i={i % 3}>
                <span className="sx-ico" data-accent={f.accent}><Icon name={f.icon} /></span>
                <h3>{c.title}</h3>
                <p>{c.text}</p>
              </Reveal>
            ))}
          </div>
          {f.note && <p className="sx-note" style={{ marginTop: '1.5rem' }}>{f.note}</p>}
        </div>
      </section>

      <section className="sx-section sx-light-2" aria-label="Details">
        <div className="sx-wrap sx-split" style={{ alignItems: 'start' }}>
          <div>
            {f.sections.map((s) => (
              <Reveal key={s.heading} style={{ marginBottom: '2.25rem' }}>
                <h2 className="sx-h3">{s.heading}</h2>
                <p className="sx-lead" style={{ fontSize: '1.05rem' }}>{s.body}</p>
              </Reveal>
            ))}
          </div>
          <Reveal className="sx-aside" style={{ marginTop: 0 }}>
            <h2 className="sx-h3" style={{ fontSize: '1.15rem' }}>Who uses it</h2>
            <ul className="sx-ticks" style={{ marginTop: '1rem' }}>
              {LEVELS.filter((l) => (f.levels as readonly string[]).includes(l.key)).map((l) => <li key={l.key}><Check /><div><strong>{l.name}</strong><p>{l.audience}</p></div></li>)}
            </ul>
            {plans.length > 0 && (
              <>
                <h2 className="sx-h3" style={{ fontSize: '1.15rem', marginTop: '1.75rem' }}>Plans</h2>
                {plans.map((p) => <p key={p.name} style={{ color: 'var(--muted-dark)', margin: '0.5rem 0 0', fontSize: '0.95rem' }}>{p.name}: {p.text.charAt(0).toLowerCase() + p.text.slice(1)}.</p>)}
                <p style={{ margin: '0.75rem 0 0' }}><Link href="/pricing" className="sx-link">Compare plans <ArrowRight aria-hidden /></Link></p>
              </>
            )}
          </Reveal>
        </div>
      </section>

      <section className="sx-section sx-light" aria-labelledby="ffaq-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center"><h2 id="ffaq-title" className="sx-h2">{f.name}: questions</h2></Reveal>
          <div className="sx-faq">
            {f.faqs.map((q) => <details key={q.q}><summary>{q.q}<Plus aria-hidden /></summary><div><p>{q.a}</p></div></details>)}
          </div>
          <Reveal className="sx-head sx-center" style={{ marginTop: '4rem' }}><h2 className="sx-h3">Related features</h2></Reveal>
          <div className="sx-feat-grid" style={{ marginTop: '1.5rem' }}>
            {f.related.map((r, i) => {
              const x = FEATURE_BY_SLUG[r];
              return (
                <Reveal key={r} i={i}>
                  <Link href={`/features/${r}`} className="sx-feat" style={{ height: '100%', minHeight: '12rem' }}>
                    <span className="sx-ico" data-accent={x.accent}><Icon name={x.icon} /></span>
                    <h3>{x.name}</h3>
                    <p>{x.short}</p>
                    <span className="sx-link">Learn more <ArrowRight aria-hidden /></span>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>
      <div className="sx-light"><Cta title={<>Start with {f.name.toLowerCase()}</>} /></div>
    </>
  );
}
