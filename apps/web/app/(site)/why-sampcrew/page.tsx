import { CircleCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { Cta, Icon, JsonLd, PageHero, Reveal } from '@/components/site/parts';
import { COMPARISON, DIFFERENTIATORS, WHY_POINTS } from '@/lib/site/content';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'why' as const,
  title: 'Why SampCrew: A Workforce Ecosystem, Not Just HRMS',
  description: 'Why companies choose SampCrew: one sign-in for every workspace, four levels of control, features per team, multi-company support, verified attendance and security by design.',
  keywords: ['best HRMS software', 'workforce productivity software', 'employee engagement platform', 'HR software comparison', 'unified HR platform'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ ...SEO, image: 'superHome' });
}

export default function WhyPage() {
  return (
    <>
      <JsonLd data={webPageLd({ path: '/why-sampcrew', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Why SampCrew', path: '/why-sampcrew' }]} eyebrow="Why SampCrew" title={<>More than an HRMS. <span className="sx-grad">A workforce ecosystem.</span></>} lead="SampCrew connects every HR process, every level of your organisation and every screen, with control you can prove. Here is what makes it different." />
      <section className="sx-section sx-light" aria-labelledby="diff-title" style={{ paddingTop: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap">
          <Reveal className="sx-head"><p className="sx-eyebrow">Differentiators</p><h2 id="diff-title" className="sx-h2">Eight reasons teams choose SampCrew</h2></Reveal>
          <div className="sx-bento">
            {DIFFERENTIATORS.map((d, i) => (
              <Reveal key={d.title} className={`sx-tile${i === 0 || i === 5 ? ' sx-tile-wide' : ''}`} i={i % 4}>
                <span className="sx-ico" data-accent={(['rose', 'pink', 'violet'] as const)[i % 3]}><Icon name={d.icon} /></span>
                <h3>{d.title}</h3><p>{d.text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <section className="sx-section sx-light-2" aria-labelledby="cmp2-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center"><p className="sx-eyebrow">Visual comparison</p><h2 id="cmp2-title" className="sx-h2">The usual way vs SampCrew</h2><p className="sx-lead">We compare with how HR usually works (spreadsheets, emails and separate tools), not with named products.</p></Reveal>
          <Reveal className="sx-compare" kind="scale">
            <div className="sx-compare-row"><div>Topic</div><div>The usual way</div><div>With SampCrew</div></div>
            {COMPARISON.map((c) => <div className="sx-compare-row" key={c.topic}><div>{c.topic}</div><div>{c.usual}</div><div><CircleCheck aria-hidden />{c.sampcrew}</div></div>)}
          </Reveal>
        </div>
      </section>
      <section className="sx-section" aria-labelledby="cover-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center"><p className="sx-eyebrow">Coverage</p><h2 id="cover-title" className="sx-h2">Everything in one ecosystem</h2></Reveal>
          <Reveal><ul className="sx-pills sx-pills-dark" style={{ justifyContent: 'center' }}>{WHY_POINTS.map((w) => <li key={w}>{w}</li>)}</ul></Reveal>
          <Reveal className="sx-note" style={{ maxWidth: '46rem', margin: '2.5rem auto 0', textAlign: 'center' }}>We do not publish customer numbers or ratings we cannot show you. Ask us for a walkthrough of the real product instead.</Reveal>
        </div>
      </section>
      <Cta />
    </>
  );
}
