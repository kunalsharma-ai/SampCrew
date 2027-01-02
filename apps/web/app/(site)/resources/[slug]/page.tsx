import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Cta, JsonLd, PageHero } from '@/components/site/parts';
import { ARTICLE_BY_SLUG, ARTICLES, FEATURE_BY_SLUG, SHOTS } from '@/lib/site/content';
import { articleLd, pageMetadata } from '@/lib/site/seo';
import { ARTICLE_SLUGS, type ArticleSlug } from '@/lib/site/routes';

export function generateStaticParams() {
  return ARTICLE_SLUGS.map((slug) => ({ slug }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = ARTICLE_BY_SLUG[(await params).slug as ArticleSlug];
  if (!a) return {};
  return pageMetadata({ key: `article:${a.slug}` as const, title: a.seoTitle ?? a.title, description: a.description, keywords: [a.primaryKeyword, ...a.keywords], type: 'article', publishedTime: a.published });
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const a = ARTICLE_BY_SLUG[(await params).slug as ArticleSlug];
  if (!a) notFound();
  const path = `/resources/${a.slug}`;
  const more = ARTICLES.filter((x) => x.slug !== a.slug).slice(0, 3);
  return (
    <>
      <JsonLd data={articleLd({ title: a.title, description: a.description, path, published: a.published, image: `${SHOTS.superHome.src}-1440.webp` })} />
      <PageHero crumbs={[{ name: 'Resources', path: '/resources' }, { name: a.title, path }]} eyebrow={a.category} title={a.title} lead={a.description}>
        <p style={{ color: 'var(--dim)', marginTop: '1.25rem', fontSize: '0.9rem' }}>By the SampCrew team · <time dateTime={a.published}>{new Date(a.published).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</time> · {a.readMinutes} min read</p>
      </PageHero>
      <section className="sx-section sx-light" style={{ paddingTop: 'clamp(3rem, 6vw, 4.5rem)' }}>
        <article className="sx-wrap sx-prose">
          {a.sections.map((s) => (
            <section key={s.heading}>
              <h2>{s.heading}</h2>
              {s.paragraphs.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
              {s.bullets && <ul>{s.bullets.map((b) => <li key={b}>{b}</li>)}</ul>}
            </section>
          ))}
          <aside className="sx-aside">
            <h2>Related SampCrew features</h2>
            <ul>{a.related.map((r) => <li key={r}><Link href={`/features/${r}`}>{FEATURE_BY_SLUG[r].name}</Link>: {FEATURE_BY_SLUG[r].short}</li>)}</ul>
          </aside>
          <h2>Keep reading</h2>
          <ul>{more.map((m) => <li key={m.slug}><Link href={`/resources/${m.slug}`}>{m.title}</Link></li>)}</ul>
          <p><Link href="/resources">All resources <ArrowRight aria-hidden style={{ display: 'inline', width: '1rem', verticalAlign: 'middle' }} /></Link></p>
        </article>
      </section>
      <div className="sx-light"><Cta /></div>
    </>
  );
}
