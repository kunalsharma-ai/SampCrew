import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Cta, JsonLd, PageHero, Reveal } from '@/components/site/parts';
import { ARTICLES, CATEGORY_SLUG, RESOURCE_LINKS } from '@/lib/site/content';
import { absoluteUrl } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'resources' as const,
  title: 'HR Resources: Guides & Workforce Insights',
  description: 'Practical HR guides from the SampCrew team: choosing HRMS software, attendance and hybrid work, leave management, employee self-service and role-based access.',
  keywords: ['HR blog', 'HR insights', 'workforce management guides', 'employee management resources', 'HR best practices'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default async function ResourcesPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const { category } = await searchParams;
  const list = category ? ARTICLES.filter((a) => CATEGORY_SLUG[a.category] === category) : ARTICLES;
  const cats = Object.entries(CATEGORY_SLUG);
  return (
    <>
      <JsonLd data={[
        webPageLd({ path: '/resources', name: SEO.title, description: SEO.description, type: 'CollectionPage' }),
        { '@context': 'https://schema.org', '@type': 'Blog', name: 'SampCrew Resources', url: absoluteUrl('/resources'), blogPost: ARTICLES.map((a) => ({ '@type': 'BlogPosting', headline: a.title, url: absoluteUrl(`/resources/${a.slug}`), datePublished: a.published })) },
      ]} />
      <PageHero crumbs={[{ name: 'Resources', path: '/resources' }]} eyebrow="Resources" title={<>Guides for <span className="sx-grad">modern HR teams.</span></>} lead="Blogs and articles, HR insights, workforce management guides and employee management resources, written by the SampCrew team.">
        <nav aria-label="Categories" style={{ marginTop: '2rem' }}>
          <ul className="sx-pills sx-pills-dark">
            <li style={!category ? { background: '#fff', color: '#070b1a' } : undefined}><Link href="/resources">All articles</Link></li>
            {cats.map(([name, slug]) => <li key={slug} style={category === slug ? { background: '#fff', color: '#070b1a' } : undefined}><Link href={`/resources?category=${slug}`}>{name}</Link></li>)}
          </ul>
        </nav>
      </PageHero>
      <section className="sx-section sx-light" aria-label="Articles" style={{ paddingTop: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap">
          {list.length === 0 && <p>No articles in this category yet. <Link href="/resources" className="sx-link">See all articles</Link></p>}
          <div className="sx-cards" style={{ marginTop: 0 }}>
            {list.map((a, i) => (
              <Reveal key={a.slug} i={i % 3}>
                <Link href={`/resources/${a.slug}`} className="sx-card" style={{ height: '100%' }}>
                  <span className="sx-card-art" aria-hidden />
                  <small>{a.category}</small>
                  <h2 style={{ fontSize: '1.12rem', lineHeight: 1.3, margin: '0.5rem 0', fontWeight: 650 }}>{a.title}</h2>
                  <p>{a.description}</p>
                  <span className="sx-meta">{a.readMinutes} min read · {new Date(a.published).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                </Link>
              </Reveal>
            ))}
          </div>
          <div className="sx-aside">
            <h2>More help</h2>
            <ul className="sx-pills" style={{ marginTop: '1rem' }}>
              {RESOURCE_LINKS.filter((r) => !r.href.startsWith('/resources')).map((r) => <li key={r.href}><Link href={r.href}>{r.label}</Link></li>)}
            </ul>
            <p style={{ marginTop: '1rem' }}><Link href="/help-and-support" className="sx-link">Open Help &amp; Support <ArrowRight aria-hidden /></Link></p>
          </div>
        </div>
      </section>
      <div className="sx-light"><Cta /></div>
    </>
  );
}
