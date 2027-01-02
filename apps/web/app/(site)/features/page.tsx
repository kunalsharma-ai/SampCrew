import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureRow } from '@/components/site/feature-row';
import { Cta, Icon, JsonLd, PageHero } from '@/components/site/parts';
import { SITE_FEATURES } from '@/lib/site/content';
import { absoluteUrl } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'features' as const,
  title: 'HRMS Features: Attendance, Leave, Payroll & More',
  description: 'Explore all 15 SampCrew HRMS features: employee management, attendance, leave, recruitment, payroll, performance, learning, engagement, analytics, documents, self-service and automation.',
  keywords: ['HRMS features', 'HR software features', 'attendance management software', 'leave management system', 'recruitment management software', 'HR automation software'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ ...SEO, image: 'attendance' });
}

export default function FeaturesPage() {
  return (
    <>
      <JsonLd data={[
        webPageLd({ path: '/features', name: SEO.title, description: SEO.description, type: 'CollectionPage' }),
        { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: SITE_FEATURES.map((f, i) => ({ '@type': 'ListItem', position: i + 1, name: f.name, url: absoluteUrl(`/features/${f.slug}`) })) },
      ]} />
      <PageHero crumbs={[{ name: 'Features', path: '/features' }]} eyebrow="Features" title={<>Every HR module, <span className="sx-grad">working as one.</span></>} lead="Fifteen modules built on one employee record. Each one shows which plans include it, so you always know what you get.">
        <nav aria-label="Jump to a feature" style={{ marginTop: '2rem' }}>
          <ul className="sx-pills sx-pills-dark">
            {SITE_FEATURES.map((f) => <li key={f.slug}><Link href={`#${f.slug}`} style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center' }}><Icon name={f.icon} className="size-3.5" />{f.name}</Link></li>)}
          </ul>
        </nav>
      </PageHero>
      <section className="sx-section sx-light" aria-label="All features" style={{ paddingTop: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap">
          <div className="sx-rows" style={{ marginTop: 0 }}>
            {SITE_FEATURES.map((f, i) => <FeatureRow key={f.slug} f={f} index={i} />)}
          </div>
        </div>
      </section>
      <div className="sx-light"><Cta title="Pick the modules you need" /></div>
    </>
  );
}
