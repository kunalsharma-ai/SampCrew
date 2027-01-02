import { ArrowRight, Boxes, Database, Globe, KeyRound, Layers, MonitorSmartphone, Radio, SlidersHorizontal } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { BrowserBar, Check, Cta, Icon, JsonLd, PageHero, Reveal, ShotImg } from '@/components/site/parts';
import { LEVELS, SITE_FEATURES } from '@/lib/site/content';
import { siteUrl } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'platform' as const,
  title: 'Cloud HR Platform: Four Levels, One Sign-in',
  description: 'How the SampCrew cloud HR platform works: one employee record for every module, four levels of control from Console to Employee Workspace, one sign-in, web and phone.',
  keywords: ['cloud-based HR software', 'HR platform', 'workforce management software', 'multi-company HR software', 'HR software architecture'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ ...SEO, image: 'hrHome' });
}

const host = () => siteUrl().replace(/^https?:\/\//, '');

export default function PlatformPage() {
  const pillars = [
    { icon: Database, title: 'One employee record', text: 'Every module reads and writes the same employee, attendance and leave data. Nothing is copied between tools.' },
    { icon: Layers, title: 'Four levels of control', text: 'Console, Super Workspace, HR Workspace and Employee Workspace. Each level gives the one below only what it allows.' },
    { icon: KeyRound, title: 'One sign-in', text: 'Super, HR and Employee Workspaces share one sign-in page. The right workspace opens after sign-in.' },
    { icon: SlidersHorizontal, title: 'Configurable without code', text: 'Forms, fields, menus, approval chains, email templates and policies are set up inside the app.' },
    { icon: MonitorSmartphone, title: 'Web and phone', text: 'A responsive web app for every screen and an Android app for employees on the move.' },
    { icon: Radio, title: 'Live everywhere', text: 'A change made in one place reaches open screens and phones within moments.' },
    { icon: Globe, title: 'Multi-company, multi-country', text: 'Legal entities, locations, time zones and statutory settings per country in one organisation.' },
    { icon: Boxes, title: 'Modules that grow with you', text: 'Start with core HR and add recruitment, payroll, learning or analytics when you need them.' },
  ];
  return (
    <>
      <JsonLd data={webPageLd({ path: '/platform', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Platform', path: '/platform' }]} eyebrow="The platform" title={<>One platform for your <span className="sx-grad">entire workforce.</span></>} lead="SampCrew is a cloud HR platform built around one employee record, four levels of control and one sign-in. Here is how it fits together.">
        <div className="sx-actions sx-fade-up" style={{ '--d': '0.35s' } as CSSProperties}>
          <Link href="/features" className="sx-btn sx-btn-primary">See all features <ArrowRight aria-hidden /></Link>
          <Link href="/contact" className="sx-btn sx-btn-ghost">Get started</Link>
        </div>
      </PageHero>

      <section aria-label="SampCrew dashboards" style={{ paddingBottom: 'clamp(4rem, 8vw, 6rem)' }}>
        <div className="sx-wrap">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 330px), 1fr))', gap: '1.25rem' }}>
            {([['superHome', 'Super Workspace'], ['hrHome', 'HR Workspace'], ['employeeHome', 'Employee Workspace']] as const).map(([k, label], i) => (
              <Reveal key={k} kind="scale" i={i}>
                <figure className="sx-browser" style={{ margin: 0 }}>
                  <BrowserBar url={host()} />
                  <div className="sx-shot"><ShotImg k={k} priority={i === 0} sizes="(max-width: 1100px) 100vw, 400px" /></div>
                </figure>
                <p style={{ textAlign: 'center', marginTop: '0.9rem', fontWeight: 600 }}>{label}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="sx-section sx-light" aria-labelledby="pillars-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">How it is built</p>
            <h2 id="pillars-title" className="sx-h2">Eight ideas behind <span className="sx-grad">SampCrew.</span></h2>
          </Reveal>
          <div className="sx-bento">
            {pillars.map((p, i) => (
              <Reveal key={p.title} className="sx-tile" i={i % 4}>
                <span className="sx-ico" data-accent={(['rose', 'pink', 'violet'] as const)[i % 3]}><p.icon aria-hidden /></span>
                <h3>{p.title}</h3>
                <p>{p.text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="sx-section" aria-labelledby="levels-title">
        <div className="sx-wrap">
          <Reveal className="sx-head">
            <p className="sx-eyebrow">Workspace architecture</p>
            <h2 id="levels-title" className="sx-h2">Console → Super → HR → Employee</h2>
            <p className="sx-lead">Capabilities flow down. The Console enables them for a company, the Super Workspace delegates them to HR Workspaces, and HR serves employees. Every step is checked on the server.</p>
          </Reveal>
          <ol style={{ listStyle: 'none', padding: 0, margin: '3rem 0 0', display: 'grid', gap: '1rem' }}>
            {LEVELS.map((l, i) => (
              <Reveal as="li" key={l.key} i={i} className="sx-sec" style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '1.25rem', alignItems: 'start' }}>
                <span className="sx-ico" style={{ width: '3rem', height: '3rem', fontWeight: 700 }}>{i + 1}</span>
                <div>
                  <h3 className="sx-h3" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>{l.name}{'restricted' in l && l.restricted ? <span className="sx-badge sx-badge-lock">Separate address</span> : <span className="sx-badge">One sign-in</span>}</h3>
                  <p style={{ color: 'var(--muted)', margin: '0.4rem 0 0' }}>{l.summary}</p>
                  <ul className="sx-pills sx-pills-dark" style={{ marginTop: '1rem' }}>{l.powers.map((p) => <li key={p}>{p}</li>)}</ul>
                </div>
              </Reveal>
            ))}
          </ol>
          <p style={{ marginTop: '2rem' }}><Link href="/ecosystem" className="sx-link">Explore the ecosystem <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      <section className="sx-section sx-light-2" aria-labelledby="mobile-title">
        <div className="sx-wrap sx-split">
          <Reveal kind="left">
            <p className="sx-eyebrow">Web and phone</p>
            <h2 id="mobile-title" className="sx-h2">The workday in <span className="sx-grad">every pocket.</span></h2>
            <p className="sx-lead">Employees check in, apply for leave, follow requests, download payslips and approve their team’s requests from the phone, with offline punches that sync later.</p>
            <ul className="sx-ticks">
              {['Check-in with location and office network checks', 'Leave, requests and approvals', 'Payslips, documents and notifications', 'Live updates from the web'].map((t) => <li key={t}><Check /><div><strong>{t}</strong></div></li>)}
            </ul>
          </Reveal>
          <Reveal kind="right" style={{ display: 'grid', placeItems: 'center' }}>
            <div className="sx-phone" style={{ position: 'relative', right: 'auto', bottom: 'auto', width: 'min(300px, 70vw)', animation: 'none', transform: 'none', display: 'block' }}>
              <div className="sx-phone-screen"><ShotImg k="phoneHome" /></div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="sx-section sx-light" aria-labelledby="mods-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center"><p className="sx-eyebrow">Modules</p><h2 id="mods-title" className="sx-h2">Everything in one place</h2></Reveal>
          <div className="sx-feat-grid">
            {SITE_FEATURES.map((f, i) => (
              <Reveal key={f.slug} i={i % 3}>
                <Link href={`/features/${f.slug}`} className="sx-feat" style={{ height: '100%', minHeight: '11rem' }}>
                  <span className="sx-ico" data-accent={f.accent}><Icon name={f.icon} /></span>
                  <h3>{f.name}</h3><p>{f.short}</p>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <div className="sx-light"><Cta /></div>
    </>
  );
}
