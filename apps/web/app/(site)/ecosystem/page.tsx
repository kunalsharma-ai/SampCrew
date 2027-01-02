import { ArrowRight, BadgeCheck, KeyRound, Lock } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Ecosystem } from '@/components/site/client';
import { BrowserBar, Check, Cta, JsonLd, PageHero, Reveal, ShotImg } from '@/components/site/parts';
import { LEVELS, type ShotKey } from '@/lib/site/content';
import { siteUrl } from '@/lib/site/config';
import { pageMetadata, webPageLd } from '@/lib/site/seo';

const SEO = {
  key: 'ecosystem' as const,
  title: 'Workspaces: Super, HR & Employee Workspace',
  description: 'The SampCrew ecosystem: a restricted Console Admin for the SampCrew team, and Super, HR and Employee Workspaces for every client company, all opened from one sign-in.',
  keywords: ['HR workspaces', 'role-based access control HR software', 'employee workspace', 'HR admin portal', 'unified login HR software'],
};

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata({ ...SEO, image: 'superHome' });
}

const SHOT_FOR: Record<string, ShotKey> = { super: 'superHome', hr: 'hrHome', employee: 'employeeHome' };

export default function EcosystemPage() {
  const host = siteUrl().replace(/^https?:\/\//, '');
  return (
    <>
      <JsonLd data={webPageLd({ path: '/ecosystem', name: SEO.title, description: SEO.description })} />
      <PageHero crumbs={[{ name: 'Workspaces', path: '/ecosystem' }]} eyebrow="Workspaces" title={<>Four levels. <span className="sx-grad">Two addresses.</span> One sign-in.</>} lead="The SampCrew team runs the Console at its own restricted address. Every client company uses one sign-in page for the Super, HR and Employee Workspaces." />
      <section className="sx-section" aria-label="Interactive ecosystem" style={{ paddingTop: 0 }}>
        <div className="sx-wrap">
          <Ecosystem levels={LEVELS} icons={{ lock: <Lock aria-hidden />, key: <KeyRound aria-hidden />, check: <BadgeCheck aria-hidden /> }} />
        </div>
      </section>

      <section className="sx-section sx-light" aria-labelledby="two-title">
        <div className="sx-wrap">
          <Reveal className="sx-head sx-center">
            <p className="sx-eyebrow">The two addresses</p>
            <h2 id="two-title" className="sx-h2">Only two addresses in the whole platform</h2>
            <p className="sx-lead">No address names a workspace. Adding HR teams, managers or companies never adds a new sign-in link.</p>
          </Reveal>
          <div className="sx-split" style={{ marginTop: '3rem', alignItems: 'stretch' }}>
            <Reveal className="sx-tile" style={{ padding: '2rem' }}>
              <span className="sx-badge">Address 1 · for everyone in client companies</span>
              <h3 style={{ fontSize: '1.5rem', marginTop: '1rem' }}>The SampCrew application</h3>
              <p style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '0.95rem', margin: '0.75rem 0', color: '#14122b' }}>{host}/login</p>
              <p>Super Workspace, HR Workspace and Employee Workspace members all sign in here. After the password (and two-step code or single sign-on, if used) the SampCrew server reads the account and opens the right workspace.</p>
              <div className="sx-actions"><Link href="/login" className="sx-btn sx-btn-primary">Sign in <ArrowRight aria-hidden /></Link></div>
            </Reveal>
            <Reveal className="sx-tile" style={{ padding: '2rem' }} i={1}>
              <span className="sx-badge sx-badge-plan">Address 2 · SampCrew team only</span>
              <h3 style={{ fontSize: '1.5rem', marginTop: '1rem' }}>The Console Admin</h3>
              <p style={{ margin: '0.75rem 0' }}>A separate application with its own accounts, sign-in, permissions and network restrictions. It is where client companies are registered, plans and modules are set, and platform settings are kept.</p>
              <p>Client accounts cannot sign in to the Console, and Console features are never reachable through a client workspace.</p>
            </Reveal>
          </div>
        </div>
      </section>

      <section className="sx-section sx-light-2" aria-labelledby="ws-title">
        <div className="sx-wrap">
          <Reveal className="sx-head"><p className="sx-eyebrow">Inside each workspace</p><h2 id="ws-title" className="sx-h2">What each level sees</h2></Reveal>
          <div className="sx-rows">
            {LEVELS.filter((l) => l.key !== 'console').map((l, i) => (
              <article className="sx-row" key={l.key}>
                <Reveal kind={i % 2 ? 'right' : 'left'}>
                  <span className="sx-badge">{l.audience}</span>
                  <h3 className="sx-h2" style={{ fontSize: 'clamp(1.7rem, 3vw, 2.4rem)' }}>{l.name}</h3>
                  <p className="sx-lead">{l.summary}</p>
                  <ul className="sx-ticks">{l.powers.map((p) => <li key={p}><Check /><div><strong>{p}</strong></div></li>)}</ul>
                </Reveal>
                <Reveal kind={i % 2 ? 'left' : 'right'} i={1}>
                  <figure className="sx-browser" style={{ margin: 0 }}><BrowserBar url={host} /><div className="sx-shot"><ShotImg k={SHOT_FOR[l.key]!} sizes="(max-width: 960px) 100vw, 620px" /></div></figure>
                </Reveal>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="sx-section" aria-labelledby="perm-title">
        <div className="sx-wrap">
          <Reveal className="sx-head">
            <p className="sx-eyebrow">Permissions</p>
            <h2 id="perm-title" className="sx-h2">Delegation you can trust</h2>
            <p className="sx-lead">The Console decides which modules, features, forms and fields a company can use. The primary Super Workspace administrator receives exactly that and delegates it to other administrators, HR Workspaces and employees. Employees never reach HR or company administration.</p>
          </Reveal>
          <div className="sx-sec-grid">
            {[
              ['Module and feature switches', 'Per company in the Console, per HR Workspace and person in the Super Workspace.'],
              ['Page access', 'Untick a page and it disappears from menus, search, home and direct links.'],
              ['Forms and fields', 'Add, hide or require fields on each form without a developer.'],
              ['HR Workspace reach', 'Each HR Workspace manages only the employees it is given.'],
              ['Level-above deletes', 'Deletes need a password and permission from the level above.'],
              ['Checked on the server', 'Every request is checked against the person’s level and permissions.'],
            ].map(([t, d], i) => <Reveal key={t} className="sx-sec" i={i % 3}><BadgeCheck aria-hidden /><h3>{t}</h3><p>{d}</p></Reveal>)}
          </div>
        </div>
      </section>
      <Cta />
    </>
  );
}
