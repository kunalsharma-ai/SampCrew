import { ArrowRight, BadgeCheck, CircleCheck, Fingerprint, KeyRound, Lock, Mail, MapPin, Plus, ShieldCheck, Smartphone, Sparkles, User, Users, Building2 } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Counter, Ecosystem, Showcase } from '@/components/site/client';
import { BrowserBar, Check, Cta, Icon, JsonLd, Reveal, ShotImg } from '@/components/site/parts';
import { ARTICLES, BRAND, COMPARISON, DIFFERENTIATORS, FAQS, LEVELS, SHOWCASE, SITE_FEATURES, WHY_POINTS } from '@/lib/site/content';
import { siteUrl } from '@/lib/site/config';
import { faqLd, pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'home' as const,
  title: 'SampCrew | HR Management Software & Workforce Platform',
  description: 'SampCrew is cloud-based HRMS software for employee management, smart attendance, leave, recruitment, payroll, performance and learning, with one sign-in for every workspace.',
  keywords: ['HR management software', 'HRMS software', 'human resource management system', 'workforce management software', 'employee management software', 'cloud-based HR software', 'employee self service portal'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata(SEO);
}

const host = () => siteUrl().replace(/^https?:\/\//, '');

/**
 * The SampCrew website's home page (shown at "/" to visitors; members who are signed in get their workspace there).
 */
export default async function WebsiteHome() {
  const showcaseImages = SHOWCASE.map((s) => <ShotImg key={s.shot} k={s.shot} sizes="(max-width: 1100px) 100vw, 1080px" />);
  const homeFaqs = FAQS.slice(0, 6);
  return (
    <>
      <JsonLd data={[webPageLd({ path: '/', name: SEO.title, description: SEO.description }), faqLd(homeFaqs)]} />

      {/* ---- Hero ---- */}
      <section className="sx-hero" aria-labelledby="hero-title">
        <div className="sx-hero-bg" aria-hidden>
          <div className="sx-grid-bg" />
          <span className="sx-orb sx-orb-1" /><span className="sx-orb sx-orb-2" /><span className="sx-orb sx-orb-3" />
        </div>
        <div className="sx-wrap sx-hero-in">
          <div className="sx-hero-copy">
            <p className="sx-hero-pill sx-fade-up" style={{ '--d': '0s' } as CSSProperties}><b>New</b> One sign-in for every workspace</p>
            <h1 id="hero-title" className="sx-h1">
              <span className="sx-line"><span style={{ '--i': 0 } as CSSProperties}>HR management software</span></span>
              <span className="sx-line"><span style={{ '--i': 1 } as CSSProperties}>where every <span className="sx-grad-anim">workspace</span></span></span>
              <span className="sx-line"><span style={{ '--i': 2 } as CSSProperties}>comes together.</span></span>
            </h1>
            <p className="sx-hero-lead sx-fade-up" style={{ '--d': '0.55s' } as CSSProperties}>
              {BRAND.name} brings employee management, smart attendance, leave, recruitment, payroll, performance and learning into one
              workforce platform. Everyone signs in at one address, and SampCrew opens the workspace that is theirs.
            </p>
            <div className="sx-actions sx-fade-up" style={{ '--d': '0.7s' } as CSSProperties}>
              <Link href="/platform" className="sx-btn sx-btn-primary" data-testid="hero-explore">Explore the platform <ArrowRight aria-hidden /></Link>
              <Link href="/contact" className="sx-btn sx-btn-ghost">Get started</Link>
            </div>
            <div className="sx-hero-meta sx-fade-up" style={{ '--d': '0.85s' } as CSSProperties}>
              <span><KeyRound aria-hidden />One sign-in, right workspace</span>
              <span><Smartphone aria-hidden />Web and Android app</span>
              <span><ShieldCheck aria-hidden />Each company isolated</span>
            </div>
          </div>

          <div className="sx-stage">
            <div className="sx-stage-glow" aria-hidden />
            <div className="sx-stage-tilt">
              <div className="sx-stage-scroll" style={{ position: 'relative' }}>
                <figure className="sx-browser" style={{ margin: 0 }}>
                  <BrowserBar url={`${host()}`} />
                  <div className="sx-shot"><ShotImg k="superHome" priority sizes="(max-width: 1240px) 100vw, 1200px" /></div>
                  <figcaption className="sr-only">The SampCrew Super Workspace dashboard, from the demo workspace</figcaption>
                </figure>
                <div className="sx-phone" aria-hidden><div className="sx-phone-screen"><ShotImg k="phoneHome" /></div></div>
                <div className="sx-chip sx-chip-a" style={{ '--d': '1.3s' } as CSSProperties} aria-hidden>
                  <span className="sx-chip-ico"><MapPin /></span><span>Checked in at the office<small>Geofence and office network verified</small></span>
                </div>
                <div className="sx-chip sx-chip-b" style={{ '--d': '1.6s' } as CSSProperties} aria-hidden>
                  <span className="sx-chip-ico"><CircleCheck /></span><span>Leave approved<small>Manager, then HR</small></span>
                </div>
                <div className="sx-chip sx-chip-c" style={{ '--d': '1.9s' } as CSSProperties} aria-hidden>
                  <span className="sx-chip-ico"><Mail /></span><span>Offer letter sent<small>On your letterhead, as PDF</small></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Facts (true counts about the product, not customer statistics) ---- */}
      <section aria-label="SampCrew at a glance" style={{ paddingBottom: 'clamp(3rem, 6vw, 5rem)' }}>
        <div className="sx-wrap">
          <Reveal className="sx-facts">
            <div className="sx-fact"><b className="sx-grad"><Counter to={15} /></b><span>HR modules in one platform</span></div>
            <div className="sx-fact"><b className="sx-grad"><Counter to={4} /></b><span>levels of control, Console to Employee</span></div>
            <div className="sx-fact"><b className="sx-grad"><Counter to={1} /></b><span>sign-in address for every workspace</span></div>
            <div className="sx-fact"><b className="sx-grad"><Counter to={2} /></b><span>ways to work: web and phone</span></div>
          </Reveal>
        </div>
      </section>

      {/* ---- One sign-in ---- */}
      <section className="sx-section sx-dark-2" aria-labelledby="signin-title">
        <div className="sx-wrap sx-split">
          <Reveal kind="left">
            <p className="sx-eyebrow">Unified login</p>
            <h2 id="signin-title" className="sx-h2">One address. <span className="sx-grad">Every workspace.</span></h2>
            <p className="sx-lead">No separate link for admins, HR or employees. People sign in at one page with their work email, and SampCrew opens the workspace their company set up for them.</p>
            <ul className="sx-ticks">
              <li><CircleCheck /><div><strong>Decided on the server</strong><p>Your account, company and permissions choose the workspace after sign-in, never the address you typed.</p></div></li>
              <li><CircleCheck /><div><strong>Secure sign-in</strong><p>Optional two-step verification, single sign-on, remember me, lockout after failed attempts and expiring sessions.</p></div></li>
              <li><CircleCheck /><div><strong>Console stays separate</strong><p>The SampCrew team’s Console has its own restricted address. Client accounts can never open it.</p></div></li>
            </ul>
            <div className="sx-actions"><Link href="/login" className="sx-btn sx-btn-primary">Go to sign-in <ArrowRight aria-hidden /></Link><Link href="/resources/one-sign-in-every-workspace" className="sx-btn sx-btn-ghost">How it works</Link></div>
          </Reveal>
          <Reveal kind="right" className="sx-flow" i={1}>
            <div className="sx-flow-url"><Lock aria-hidden /><span>{host()}<em>/login</em></span></div>
            <div className="sx-flow-form" aria-hidden>
              <div className="sx-flow-field"><Mail /><span className="sx-typing">you@yourcompany.com</span></div>
              <div className="sx-flow-field"><Fingerprint /><span>••••••••••••</span></div>
              <div className="sx-flow-btn">Sign in</div>
            </div>
            <p className="sx-flow-check"><ShieldCheck aria-hidden />SampCrew checks your account</p>
            <div className="sx-flow-out">
              <div className="sx-flow-ws" style={{ '--i': 0 } as CSSProperties}><i><Building2 aria-hidden /></i><b>Super Workspace</b><span>Leadership</span></div>
              <div className="sx-flow-ws" style={{ '--i': 1 } as CSSProperties}><i><Users aria-hidden /></i><b>HR Workspace</b><span>HR teams</span></div>
              <div className="sx-flow-ws" style={{ '--i': 2 } as CSSProperties}><i><User aria-hidden /></i><b>Employee Workspace</b><span>Everyone</span></div>
            </div>
            <div className="sx-flow-console"><Lock aria-hidden />Console Admin: a separate, restricted address for the SampCrew team only</div>
          </Reveal>
        </div>
      </section>

      {/* ---- Why SampCrew ---- */}
      <section className="sx-section sx-light" aria-labelledby="why-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Why SampCrew</p>
            <h2 id="why-title" className="sx-h2">Not another HRMS. A complete <span className="sx-grad">workforce ecosystem.</span></h2>
            <p className="sx-lead">Everything your people processes need, connected by one employee record and controlled level by level.</p>
          </Reveal>
          <div className="sx-bento">
            {DIFFERENTIATORS.map((d, i) => (
              <Reveal key={d.title} className={`sx-tile${[0, 5, 6, 7].includes(i) ? ' sx-tile-wide' : ''}`} i={i % 4}>
                <span className="sx-ico" data-accent={(['rose', 'pink', 'violet'] as const)[i % 3]}><Icon name={d.icon} /></span>
                <h3>{d.title}</h3>
                <p>{d.text}</p>
              </Reveal>
            ))}
          </div>
          <Reveal>
            <ul className="sx-pills" aria-label="What SampCrew covers">
              {WHY_POINTS.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </Reveal>
        </div>
      </section>

      {/* ---- Ecosystem ---- */}
      <section className="sx-section" aria-labelledby="eco-title" id="ecosystem">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Our core ecosystem</p>
            <h2 id="eco-title" className="sx-h2">Three workspaces meet at <span className="sx-grad">one sign-in.</span></h2>
            <p className="sx-lead">Like the three circles of our logo, Super, HR and Employee Workspaces overlap around one core: the single sign-in. The Console Admin sits outside, separate and restricted.</p>
          </Reveal>
          <Reveal kind="scale">
            <Ecosystem levels={LEVELS} icons={{ lock: <Lock aria-hidden />, key: <KeyRound aria-hidden />, check: <BadgeCheck aria-hidden /> }} />
          </Reveal>
          <p className="sx-center" style={{ marginTop: '2rem' }}><Link href="/ecosystem" className="sx-link">Explore the workspaces <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      {/* ---- Dashboard showcase ---- */}
      <section className="sx-section sx-dark-2" aria-labelledby="show-title" style={{ overflow: 'hidden' }}>
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">The real product</p>
            <h2 id="show-title" className="sx-h2">See SampCrew, <span className="sx-grad">exactly as it is.</span></h2>
            <p className="sx-lead">These are real screens from the SampCrew demo workspace. No mock-ups, no stock dashboards.</p>
          </Reveal>
          <Reveal kind="scale">
            <Showcase tabs={SHOWCASE.map((s) => ({ label: s.label, line: s.line, url: `${host()}` }))} images={showcaseImages} />
          </Reveal>
          <p className="sx-center"><span className="sx-real"><Sparkles aria-hidden />Demo workspace with fictional people and companies</span></p>
        </div>
      </section>

      {/* ---- Features ---- */}
      <section className="sx-section sx-light-2" aria-labelledby="feat-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Feature showcase</p>
            <h2 id="feat-title" className="sx-h2">Fifteen modules. <span className="sx-grad">One employee record.</span></h2>
            <p className="sx-lead">Switch on what you need today and add more as you grow. Every module reads and writes the same data, so nothing is typed twice.</p>
          </Reveal>
          <div className="sx-feat-grid">
            {SITE_FEATURES.map((f, i) => (
              <Reveal key={f.slug} i={i % 3}>
                <Link href={`/features/${f.slug}`} className="sx-feat" style={{ height: '100%' }}>
                  <span className="sx-feat-n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="sx-ico" data-accent={f.accent}><Icon name={f.icon} /></span>
                  <h3>{f.name}</h3>
                  <p>{f.short}</p>
                  <span className="sx-link">Learn more <ArrowRight aria-hidden /></span>
                </Link>
              </Reveal>
            ))}
          </div>
          <p className="sx-center" style={{ marginTop: '2.5rem' }}><Link href="/features" className="sx-btn sx-btn-ghost">See every feature in detail <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      {/* ---- Spotlights with real screens ---- */}
      <section className="sx-section sx-light" aria-labelledby="spot-title" style={{ paddingTop: 0 }}>
        <div className="sx-wrap">
          <h2 id="spot-title" className="sr-only">Feature spotlights</h2>
          <div className="sx-rows" style={{ marginTop: 0 }}>
            {(['attendance-time-tracking', 'recruitment-onboarding', 'employee-self-service'] as const).map((slug) => {
              const f = SITE_FEATURES.find((x) => x.slug === slug)!;
              return (
                <article className="sx-row" key={slug}>
                  <Reveal kind="left">
                    <span className="sx-ico" data-accent={f.accent}><Icon name={f.icon} /></span>
                    <h3 className="sx-h2" style={{ fontSize: 'clamp(1.7rem, 3.2vw, 2.6rem)' }}>{f.headline}</h3>
                    <p className="sx-lead">{f.intro}</p>
                    <ul className="sx-caps">
                      {f.capabilities.slice(0, 4).map((c) => <li key={c.title}><Check /><div><b>{c.title}</b><span>{c.text}</span></div></li>)}
                    </ul>
                    <div className="sx-actions"><Link href={`/features/${f.slug}`} className="sx-btn sx-btn-primary">Explore {f.name} <ArrowRight aria-hidden /></Link></div>
                  </Reveal>
                  <Reveal kind="right" i={1}>
                    <figure className="sx-browser" style={{ margin: 0 }}>
                      <BrowserBar url={host()} />
                      <div className="sx-shot"><ShotImg k={f.shot} sizes="(max-width: 960px) 100vw, 620px" /></div>
                    </figure>
                  </Reveal>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* ---- Why choose: comparison ---- */}
      <section className="sx-section sx-light-2" aria-labelledby="cmp-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Why choose SampCrew</p>
            <h2 id="cmp-title" className="sx-h2">From scattered tools to <span className="sx-grad">one clear system.</span></h2>
            <p className="sx-lead">What changes when HR moves from spreadsheets, emails and separate apps to SampCrew.</p>
          </Reveal>
          <Reveal className="sx-compare" kind="scale">
            <div className="sx-compare-row"><div>Topic</div><div>The usual way</div><div>With SampCrew</div></div>
            {COMPARISON.map((c) => (
              <div className="sx-compare-row" key={c.topic}><div>{c.topic}</div><div>{c.usual}</div><div><CircleCheck aria-hidden />{c.sampcrew}</div></div>
            ))}
          </Reveal>
          <p className="sx-center" style={{ marginTop: '2rem' }}><Link href="/why-sampcrew" className="sx-link">Read why teams choose SampCrew <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      {/* ---- Security ---- */}
      <section className="sx-section" aria-labelledby="sec-title">
        <div className="sx-wrap">
          <Reveal className="sx-head">
            <p className="sx-eyebrow">Security and access</p>
            <h2 id="sec-title" className="sx-h2">Your people data, <span className="sx-grad">protected at every level.</span></h2>
            <p className="sx-lead">Permissions are checked on the server for every request. Hiding a button is never the security.</p>
          </Reveal>
          <div className="sx-sec-grid">
            {[
              ['Each company isolated', 'Every client company’s data is kept apart and every query is scoped to it.', ShieldCheck],
              ['Role-based access', 'Console, Super, HR and Employee levels, with features, pages, forms and fields per team.', Users],
              ['Safe sign-in', 'Optional two-step verification, single sign-on, lockout after failed attempts and expiring sessions.', Fingerprint],
              ['Tamper-evident audit trail', 'Every change is recorded with who made it and when, in a chain that shows any edit.', BadgeCheck],
              ['Protected deletes', 'Deleting anything asks for your password and permission from the level above.', Lock],
              ['Private by default', 'Workspaces, files and exports are never indexed by search engines.', KeyRound],
            ].map(([t, p, I], i) => {
              const Ico = I as typeof ShieldCheck;
              return <Reveal key={t as string} className="sx-sec" i={i % 3}><Ico aria-hidden /><h3>{t as string}</h3><p>{p as string}</p></Reveal>;
            })}
          </div>
          <p style={{ marginTop: '2rem' }}><Link href="/security" className="sx-link">How SampCrew keeps data safe <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      {/* ---- Resources ---- */}
      <section className="sx-section sx-light" aria-labelledby="res-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Resources</p>
            <h2 id="res-title" className="sx-h2">Guides for <span className="sx-grad">modern HR teams.</span></h2>
          </Reveal>
          <div className="sx-cards">
            {ARTICLES.slice(0, 3).map((a, i) => (
              <Reveal key={a.slug} i={i}>
                <Link href={`/resources/${a.slug}`} className="sx-card" style={{ height: '100%' }}>
                  <span className="sx-card-art" aria-hidden />
                  <small>{a.category}</small>
                  <h3>{a.title}</h3>
                  <p>{a.description}</p>
                  <span className="sx-meta">{a.readMinutes} min read</span>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---- FAQ ---- */}
      <section className="sx-section sx-light-2" aria-labelledby="faq-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">Questions</p>
            <h2 id="faq-title" className="sx-h2">Frequently asked questions</h2>
          </Reveal>
          <div className="sx-faq">
            {homeFaqs.map((f, i) => (
              <Reveal key={f.q} i={i % 3}>
                <details>
                  <summary>{f.q}<Plus aria-hidden /></summary>
                  <div><p>{f.a}</p></div>
                </details>
              </Reveal>
            ))}
          </div>
          <p className="sx-center" style={{ marginTop: '2rem' }}><Link href="/faq" className="sx-link">All questions <ArrowRight aria-hidden /></Link></p>
        </div>
      </section>

      <div className="sx-light-2" style={{ paddingTop: '1rem' }}>
        <Cta />
      </div>
    </>
  );
}
