import { Compass, HeartHandshake, Lightbulb, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import { Cta, JsonLd, LogoMark, PageHero, Reveal } from '@/components/site/parts';
import { BRAND } from '@/lib/site/content';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'about' as const,
  title: 'About SampCrew by SAMPLEDGE: People, Simplified',
  description: 'SampCrew is HR management software built by SAMPLEDGE. Learn what we believe, what the SampCrew logo means and how we build software for HR teams and employees.',
  keywords: ['SampCrew', 'SAMPLEDGE', 'about SampCrew', 'HR software company'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

export default function AboutPage() {
  const values = [
    { icon: Lightbulb, title: 'Simple first', text: 'If an employee needs training to apply for leave, we have not finished the job.' },
    { icon: ShieldCheck, title: 'Trust by design', text: 'People data is protected at every level, and every change can be traced.' },
    { icon: HeartHandshake, title: 'Honest product', text: 'We show the real product and say clearly what depends on a plan or is still planned.' },
    { icon: Compass, title: 'Built with HR teams', text: 'SampCrew grows from the feedback of the HR teams and employees who use it every day.' },
  ];
  return (
    <>
      <JsonLd data={webPageLd({ path: '/about', name: SEO.title, description: SEO.description, type: 'AboutPage' })} />
      <PageHero crumbs={[{ name: 'About Us', path: '/about' }]} eyebrow="About us" title={<>{BRAND.tagline.replace('.', '')}, <span className="sx-grad">for real.</span></>} lead={`${BRAND.name} is built by ${BRAND.company} to give every company one clear place for its people: from the first application to the last payslip.`} />
      <section className="sx-section sx-light" aria-labelledby="logo-title" style={{ paddingTop: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap sx-split">
          <Reveal kind="left">
            <p className="sx-eyebrow">Our mark</p>
            <h2 id="logo-title" className="sx-h2">Three people, <span className="sx-grad">gathering.</span></h2>
            <p className="sx-lead">The SampCrew logo is three circles meeting around a bright core. It is how we see a company: leadership, HR and employees, each with their own space, all connected at the centre. It is also how SampCrew works: three client workspaces that meet at one sign-in.</p>
          </Reveal>
          <Reveal kind="right" style={{ display: 'grid', placeItems: 'center', padding: '2rem', borderRadius: 32, background: '#0c1230' }}>
            <LogoMark size={280} uid="about" />
          </Reveal>
        </div>
      </section>
      <section className="sx-section sx-light-2" aria-labelledby="values-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center"><p className="sx-eyebrow">What we believe</p><h2 id="values-title" className="sx-h2">How we build SampCrew</h2></Reveal>
          <div className="sx-bento">
            {values.map((v, i) => <Reveal key={v.title} className="sx-tile" i={i}><span className="sx-ico" data-accent={(['rose', 'pink', 'violet'] as const)[i % 3]}><v.icon aria-hidden /></span><h3>{v.title}</h3><p>{v.text}</p></Reveal>)}
          </div>
        </div>
      </section>
      <div className="sx-light-2"><Cta title="Let’s talk about your people" /></div>
    </>
  );
}
