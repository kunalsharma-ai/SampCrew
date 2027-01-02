'use client';
import {
  SITE_PAGES,
  WEBSITE_ENQUIRY_STATUSES,
  WEBSITE_ENQUIRY_TOPIC_LABELS,
  WEBSITE_IMAGE_KEYS,
  websitePageLabel,
  type WebsiteEnquiry,
  type WebsitePageSeo,
  type WebsiteSettings,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, EmptyState, Field, Input, Select, Switch, Table, TBody, TD, TH, THead, TR, Textarea, cn, type Tone } from '@crew/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveWebsiteAction, updateWebsiteEnquiryAction } from '../console-actions';

type Section = keyof WebsiteSettings;
type EnquiryPage = { items: WebsiteEnquiry[]; total: number; page: number; pageSize: number; newCount: number };

const TABS = [
  ['pages', 'Page SEO'],
  ['site', 'Site defaults & images'],
  ['redirects', 'Redirects'],
  ['sitemap', 'Sitemap'],
  ['analytics', 'Analytics & verification'],
  ['contact', 'Contact & social'],
  ['enquiries', 'Enquiries'],
] as const;

const EMPTY_PAGE: WebsitePageSeo = { title: '', description: '', keywords: '', canonical: '', noindex: false, ogTitle: '', ogDescription: '', ogImage: '' };
const STATUS_TONE: Record<WebsiteEnquiry['status'], Tone> = { new: 'accent', contacted: 'info', qualified: 'success', closed: 'neutral', spam: 'danger' };
const STATUS_LABEL: Record<WebsiteEnquiry['status'], string> = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', closed: 'Closed', spam: 'Spam' };

/** Console > Website & SEO: every SEO setting of the public website, editable without a code change. */
export function WebsiteView({ settings, enquiries, filters, initialTab, canManage, canHandleEnquiries }: {
  settings: WebsiteSettings;
  enquiries: EnquiryPage;
  filters: { status: string; q: string };
  initialTab: string;
  canManage: boolean;
  canHandleEnquiries: boolean;
}) {
  const [tab, setTab] = useState<string>(TABS.some(([k]) => k === initialTab) ? initialTab : 'pages');
  const [s, setS] = useState(settings);
  const ro = !canManage;
  return (
    <div className="grid gap-5" data-testid="website-admin">
      <div role="tablist" aria-label="Website settings" className="flex flex-wrap gap-1.5">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} data-testid={`website-tab-${k}`} onClick={() => setTab(k)}
            className={cn('rounded-full border px-3 py-1 text-[12.5px]', tab === k ? 'border-accent bg-accent-subtle font-medium text-accent' : 'border-border text-fg-muted hover:bg-bg-subtle')}>
            {label}{k === 'enquiries' && enquiries.newCount > 0 && <span className="ml-1.5 tabular text-accent">{enquiries.newCount}</span>}
          </button>
        ))}
      </div>
      {ro && tab !== 'enquiries' && <Alert tone="info">Read only: your role cannot change website settings.</Alert>}
      {tab === 'pages' && <PagesTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'site' && <SiteTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'redirects' && <RedirectsTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'sitemap' && <SitemapTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'analytics' && <AnalyticsTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'contact' && <ContactTab s={s} setS={setS} original={settings} ro={ro} />}
      {tab === 'enquiries' && <EnquiriesTab data={enquiries} filters={filters} canHandle={canHandleEnquiries} />}
    </div>
  );
}

type TabProps = { s: WebsiteSettings; setS: React.Dispatch<React.SetStateAction<WebsiteSettings>>; original: WebsiteSettings; ro: boolean };

/** A card that saves one or more whole sections of the settings. */
function SaveCard({ title, description, sections, s, original, ro, testId, children }: { title: string; description?: React.ReactNode; sections: Section[]; s: WebsiteSettings; original: WebsiteSettings; ro: boolean; testId: string; children: React.ReactNode }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = sections.some((k) => JSON.stringify(s[k]) !== JSON.stringify(original[k]));
  return (
    <Card data-testid={testId}>
      <CardHeader title={title} description={description} action={ro ? undefined : (
        <Button size="sm" disabled={!dirty} loading={pending} data-testid={`${testId}-save`} onClick={() => start(async () => {
          const r = await saveWebsiteAction(Object.fromEntries(sections.map((k) => [k, s[k]])));
          const fields = r.ok ? '' : Object.entries(r.fieldErrors ?? {}).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('; ');
          setMsg(r.ok ? { tone: 'success', text: 'Saved. Live on the website within a minute.' } : { tone: 'danger', text: [r.message ?? 'Not saved', fields].filter(Boolean).join(' ') });
          if (r.ok) router.refresh();
        })}>Save</Button>
      )} />
      <CardBody className="grid gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {children}
      </CardBody>
    </Card>
  );
}

function Counter({ value, max }: { value: string; max: number }) {
  return <span className={cn('tabular', value.length > max ? 'text-danger' : 'text-fg-subtle')}>{value.length}/{max}</span>;
}

function PagesTab({ s, setS, original, ro }: TabProps) {
  const [key, setKey] = useState<string>(SITE_PAGES[0].key);
  const page = SITE_PAGES.find((p) => p.key === key)!;
  const v: WebsitePageSeo = { ...EMPTY_PAGE, ...s.seo.pages[key] };
  const set = (patch: Partial<WebsitePageSeo>) => setS((x) => {
    const next = { ...EMPTY_PAGE, ...x.seo.pages[key], ...patch };
    const pages = { ...x.seo.pages };
    // An all-empty entry is dropped, so the page goes back to its built-in text.
    if (JSON.stringify(next) === JSON.stringify(EMPTY_PAGE)) delete pages[key]; else pages[key] = next;
    return { ...x, seo: { ...x.seo, pages } };
  });
  const changed = Object.keys(s.seo.pages);
  return (
    <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
      <Card>
        <CardHeader title="Pages" description={`${SITE_PAGES.length} pages. A dot marks a page with its own settings.`} />
        <CardBody className="max-h-[32rem] overflow-y-auto p-2">
          <ul className="grid gap-0.5" data-testid="website-page-list">
            {SITE_PAGES.map((p) => (
              <li key={p.key}>
                <button type="button" onClick={() => setKey(p.key)} aria-current={p.key === key}
                  className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px]', p.key === key ? 'bg-accent-subtle font-medium text-accent' : 'text-fg hover:bg-bg-subtle')}>
                  <span className="min-w-0 truncate">{websitePageLabel(p.key)}</span>
                  {changed.includes(p.key) && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label="Has its own settings" />}
                </button>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <SaveCard title={websitePageLabel(key)} description={<>Address <code className="text-fg">{page.path}</code>. Leave a field empty to keep the page's own text.</>} sections={['seo']} s={s} original={original} ro={ro} testId="website-page-seo">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" hint={<>Shown in search results and the browser tab, 50 to 60 characters works best. <Counter value={v.title} max={70} /></>} className="sm:col-span-2">{(p) => <Input {...p} value={v.title} maxLength={70} disabled={ro} data-testid="seo-title" onChange={(e) => set({ title: e.target.value })} />}</Field>
          <Field label="Meta description" hint={<>One or two sentences that make someone want to click, 140 to 160 characters. <Counter value={v.description} max={180} /></>} className="sm:col-span-2">{(p) => <Textarea {...p} rows={3} value={v.description} maxLength={180} disabled={ro} data-testid="seo-description" onChange={(e) => set({ description: e.target.value })} />}</Field>
          <Field label="Focus keywords" hint="Comma separated. Used for your own keyword plan and the page's keywords tag; write them naturally into the text, never stuff them." className="sm:col-span-2">{(p) => <Input {...p} value={v.keywords} maxLength={400} disabled={ro} onChange={(e) => set({ keywords: e.target.value })} />}</Field>
          <Field label="Canonical address" hint="Only when another address holds the main copy of this page. Full https address.">{(p) => <Input {...p} type="url" value={v.canonical} disabled={ro} placeholder="https://" onChange={(e) => set({ canonical: e.target.value })} />}</Field>
          <div className="flex items-end pb-2"><Switch label="Hide from search engines (noindex)" checked={v.noindex} disabled={ro} testId="seo-noindex" onChange={(noindex) => set({ noindex })} /></div>
          <Field label="Social title" hint="For LinkedIn, X, WhatsApp and Facebook previews. Empty uses the title.">{(p) => <Input {...p} value={v.ogTitle} maxLength={90} disabled={ro} onChange={(e) => set({ ogTitle: e.target.value })} />}</Field>
          <Field label="Social image" hint="Full https address of a 1200 × 630 image. Empty uses the page's screenshot.">{(p) => <Input {...p} type="url" value={v.ogImage} disabled={ro} placeholder="https://" onChange={(e) => set({ ogImage: e.target.value })} />}</Field>
          <Field label="Social description" className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} value={v.ogDescription} maxLength={200} disabled={ro} onChange={(e) => set({ ogDescription: e.target.value })} />}</Field>
        </div>
        <SearchPreview title={v.title} description={v.description} path={page.path} />
      </SaveCard>
    </div>
  );
}

/** A rough picture of the search result, so the length of the title and description can be judged. */
function SearchPreview({ title, description, path }: { title: string; description: string; path: string }) {
  return (
    <div className="rounded-lg border border-border bg-bg-subtle/40 p-3 text-[13px]" aria-label="Search result preview">
      <p className="text-[11px] uppercase tracking-wide text-fg-subtle">Search result preview</p>
      <p className="mt-1 text-fg-muted">sampcrew › {path.replace(/^\//, '') || 'home'}</p>
      <p className="truncate text-[15px] font-medium text-info">{title || 'The page’s built-in title'}</p>
      <p className="line-clamp-2 text-fg-muted">{description || 'The page’s built-in description.'}</p>
    </div>
  );
}

function SiteTab({ s, setS, original, ro }: TabProps) {
  const seo = (patch: Partial<WebsiteSettings['seo']>) => setS((x) => ({ ...x, seo: { ...x.seo, ...patch } }));
  const alt = (k: string, text: string) => setS((x) => {
    const imageAlts = { ...x.seo.imageAlts };
    if (text.trim()) imageAlts[k] = text; else delete imageAlts[k];
    return { ...x, seo: { ...x.seo, imageAlts } };
  });
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <SaveCard title="Site defaults" description="Used where a page has no setting of its own." sections={['seo']} s={s} original={original} ro={ro} testId="website-site">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Site name">{(p) => <Input {...p} value={s.seo.siteName} maxLength={60} disabled={ro} onChange={(e) => seo({ siteName: e.target.value })} />}</Field>
          <Field label="Added after each title" hint="“Title · SampCrew”">{(p) => <Input {...p} value={s.seo.titleSuffix} maxLength={40} disabled={ro} onChange={(e) => seo({ titleSuffix: e.target.value })} />}</Field>
          <Field label="Default description" className="sm:col-span-2" hint={<Counter value={s.seo.defaultDescription} max={180} />}>{(p) => <Textarea {...p} rows={3} value={s.seo.defaultDescription} maxLength={180} disabled={ro} onChange={(e) => seo({ defaultDescription: e.target.value })} />}</Field>
          <Field label="Default social image" className="sm:col-span-2" hint="Full https address, 1200 × 630. Empty uses the product screenshot.">{(p) => <Input {...p} type="url" value={s.seo.defaultOgImage} disabled={ro} placeholder="https://" onChange={(e) => seo({ defaultOgImage: e.target.value })} />}</Field>
        </div>
      </SaveCard>
      <SaveCard title="Image alt text" description="Describes each product screenshot for screen readers and image search. Empty keeps the built-in text." sections={['seo']} s={s} original={original} ro={ro} testId="website-alts">
        <div className="grid max-h-[30rem] gap-2 overflow-y-auto pr-1">
          {WEBSITE_IMAGE_KEYS.map((k) => (
            <Field key={k} label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}>{(p) => <Input {...p} value={s.seo.imageAlts[k] ?? ''} maxLength={200} disabled={ro} placeholder="Built-in description" onChange={(e) => alt(k, e.target.value)} />}</Field>
          ))}
        </div>
      </SaveCard>
    </div>
  );
}

function RedirectsTab({ s, setS, original, ro }: TabProps) {
  const rows = s.redirects;
  const set = (i: number, patch: Partial<WebsiteSettings['redirects'][number]>) => setS((x) => ({ ...x, redirects: x.redirects.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  return (
    <SaveCard title="Redirects" description="Send an old or changed address to its new page. Permanent (301) tells search engines to move the page’s ranking to the new address; temporary (302) does not. The home page and the sign-in page cannot be redirected." sections={['redirects']} s={s} original={original} ro={ro} testId="website-redirects">
      {rows.length === 0 && <p className="text-[13px] text-fg-muted">No redirects yet.</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_10rem_auto]">
          <Field label="From (path)">{(p) => <Input {...p} aria-label="From" value={r.from} disabled={ro} placeholder="/old-page" data-testid={`redirect-from-${i}`} onChange={(e) => set(i, { from: e.target.value })} />}</Field>
          <Field label="To (path or https address)">{(p) => <Input {...p} aria-label="To" value={r.to} disabled={ro} placeholder="/features" data-testid={`redirect-to-${i}`} onChange={(e) => set(i, { to: e.target.value })} />}</Field>
          <Field label="Type">{(p) => <Select {...p} aria-label="Type" value={r.permanent ? '301' : '302'} disabled={ro} onChange={(e) => set(i, { permanent: e.target.value === '301' })}><option value="301">Permanent (301)</option><option value="302">Temporary (302)</option></Select>}</Field>
          {!ro && <Button variant="ghost" size="sm" onClick={() => setS((x) => ({ ...x, redirects: x.redirects.filter((_, j) => j !== i) }))}>Remove</Button>}
        </div>
      ))}
      {!ro && rows.length < 300 && <div><Button variant="secondary" size="sm" data-testid="redirect-add" onClick={() => setS((x) => ({ ...x, redirects: [...x.redirects, { from: '', to: '', permanent: true }] }))}>Add redirect</Button></div>}
    </SaveCard>
  );
}

function SitemapTab({ s, setS, original, ro }: TabProps) {
  const excluded = new Set(s.sitemap.exclude);
  const toggle = (k: string, inSitemap: boolean) => setS((x) => ({ ...x, sitemap: { exclude: inSitemap ? x.sitemap.exclude.filter((e) => e !== k) : [...x.sitemap.exclude, k] } }));
  return (
    <SaveCard title="XML sitemap" description={<>The sitemap at <code className="text-fg">/sitemap.xml</code> updates itself as pages are added, and lists each page’s screenshots for image search. Untick a page to leave it out. Pages marked noindex are always left out.</>} sections={['sitemap']} s={s} original={original} ro={ro} testId="website-sitemap">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {SITE_PAGES.map((p) => (
          <label key={p.key} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={!excluded.has(p.key) && !s.seo.pages[p.key]?.noindex} disabled={ro || !!s.seo.pages[p.key]?.noindex} onChange={(e) => toggle(p.key, e.target.checked)} />
            <span className="min-w-0 truncate">{websitePageLabel(p.key)}</span>
            {s.seo.pages[p.key]?.noindex && <Badge tone="warning">noindex</Badge>}
          </label>
        ))}
      </div>
    </SaveCard>
  );
}

function AnalyticsTab({ s, setS, original, ro }: TabProps) {
  const set = (patch: Partial<WebsiteSettings['analytics']>) => setS((x) => ({ ...x, analytics: { ...x.analytics, ...patch } }));
  const a = s.analytics;
  return (
    <SaveCard title="Analytics & search console verification" description="Leave empty until you have the IDs. Tracking loads only on the public website, never inside workspaces. If you use Tag Manager, add GA4 inside Tag Manager instead of both here." sections={['analytics']} s={s} original={original} ro={ro} testId="website-analytics">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Google Analytics 4 measurement ID" hint="G-XXXXXXX">{(p) => <Input {...p} value={a.ga4Id} disabled={ro} placeholder="G-" data-testid="analytics-ga4" onChange={(e) => set({ ga4Id: e.target.value.trim() })} />}</Field>
        <Field label="Google Tag Manager container ID" hint="GTM-XXXXXX">{(p) => <Input {...p} value={a.gtmId} disabled={ro} placeholder="GTM-" onChange={(e) => set({ gtmId: e.target.value.trim() })} />}</Field>
        <Field label="Google Search Console verification" hint="Only the content value of the google-site-verification meta tag">{(p) => <Input {...p} value={a.googleVerification} disabled={ro} onChange={(e) => set({ googleVerification: e.target.value.trim() })} />}</Field>
        <Field label="Bing Webmaster Tools verification" hint="Only the content value of the msvalidate.01 meta tag">{(p) => <Input {...p} value={a.bingVerification} disabled={ro} onChange={(e) => set({ bingVerification: e.target.value.trim() })} />}</Field>
      </div>
      <p className="text-[12.5px] text-fg-muted">After verifying, submit <code className="text-fg">/sitemap.xml</code> in Search Console and Bing Webmaster Tools. The contact form sends a <code className="text-fg">generate_lead</code> event for conversion tracking.</p>
    </SaveCard>
  );
}

function ContactTab({ s, setS, original, ro }: TabProps) {
  const set = (patch: Partial<WebsiteSettings['contact']>) => setS((x) => ({ ...x, contact: { ...x.contact, ...patch } }));
  const c = s.contact;
  const url = (k: 'linkedin' | 'x' | 'youtube' | 'instagram' | 'facebook', label: string) => (
    <Field label={label}>{(p) => <Input {...p} type="url" value={c[k]} disabled={ro} placeholder="https://" onChange={(e) => set({ [k]: e.target.value.trim() })} />}</Field>
  );
  return (
    <SaveCard title="Contact details & social profiles" description="Shown on the Contact page and in the footer, and added to the Organization details search engines read. Only fill in real, current details; empty fields are hidden." sections={['contact']} s={s} original={original} ro={ro} testId="website-contact">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Email">{(p) => <Input {...p} type="email" value={c.email} disabled={ro} data-testid="contact-email" onChange={(e) => set({ email: e.target.value.trim() })} />}</Field>
        <Field label="Phone">{(p) => <Input {...p} value={c.phone} maxLength={40} disabled={ro} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        <Field label="Address" className="sm:col-span-2">{(p) => <Textarea {...p} rows={2} value={c.address} maxLength={300} disabled={ro} onChange={(e) => set({ address: e.target.value })} />}</Field>
        {url('linkedin', 'LinkedIn')}
        {url('x', 'X (Twitter)')}
        {url('youtube', 'YouTube')}
        {url('instagram', 'Instagram')}
        {url('facebook', 'Facebook')}
      </div>
    </SaveCard>
  );
}

function EnquiriesTab({ data, filters, canHandle }: { data: EnquiryPage; filters: { status: string; q: string }; canHandle: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const href = (patch: Record<string, string>) => {
    const q = new URLSearchParams({ tab: 'enquiries', ...Object.fromEntries(Object.entries({ ...filters, ...patch }).filter(([, v]) => v)) });
    return `${path}?${q}`;
  };
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Status" className="flex flex-wrap gap-1.5">
          {(['', ...WEBSITE_ENQUIRY_STATUSES] as const).map((st) => (
            <Link key={st || 'all'} role="tab" aria-selected={filters.status === st} href={href({ status: st, page: '' })}
              className={cn('rounded-full border px-3 py-1 text-[12.5px]', filters.status === st ? 'border-accent bg-accent-subtle font-medium text-accent' : 'border-border text-fg-muted hover:bg-bg-subtle')}>
              {st ? STATUS_LABEL[st] : 'All'}{st === 'new' && data.newCount > 0 && <span className="ml-1 tabular">{data.newCount}</span>}
            </Link>
          ))}
        </div>
        <form className="ml-auto flex gap-2" onSubmit={(e) => { e.preventDefault(); router.push(href({ q: String(new FormData(e.currentTarget).get('q') ?? ''), page: '' })); }}>
          <Input name="q" defaultValue={filters.q} placeholder="Search name, email or company" aria-label="Search enquiries" />
          <Button type="submit" variant="secondary">Search</Button>
        </form>
      </div>
      <Card>
        {data.items.length === 0 ? (
          <EmptyState title="No enquiries here" description="Enquiries sent from the website’s Contact page appear here, newest first." />
        ) : (
          <Table aria-label="Website enquiries">
            <THead><TR><TH>Received</TH><TH>From</TH><TH>About</TH><TH>Message</TH><TH>Status</TH></TR></THead>
            <TBody>
              {data.items.map((e) => <EnquiryRow key={e.id} e={e} canHandle={canHandle} />)}
            </TBody>
          </Table>
        )}
      </Card>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-[13px] text-fg-muted">
          {data.page > 1 && <Link href={href({ page: String(data.page - 1) })} className="hover:text-fg">Previous</Link>}
          <span>Page {data.page} of {pages}</span>
          {data.page < pages && <Link href={href({ page: String(data.page + 1) })} className="hover:text-fg">Next</Link>}
        </div>
      )}
    </div>
  );
}

function EnquiryRow({ e, canHandle }: { e: WebsiteEnquiry; canHandle: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const source = [e.utm.source, e.utm.medium, e.utm.campaign].filter(Boolean).join(' / ');
  return (
    <TR data-testid="website-enquiry-row">
      <TD className="whitespace-nowrap text-fg-muted">{new Date(e.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</TD>
      <TD>
        <p className="font-medium">{e.name}</p>
        <p className="text-fg-muted"><a href={`mailto:${e.email}`} className="hover:underline">{e.email}</a>{e.phone && <> · {e.phone}</>}</p>
        <p className="text-fg-muted">{e.company}{e.companySize && <> · {e.companySize} people</>}</p>
      </TD>
      <TD className="text-fg-muted">
        <p className="text-fg">{WEBSITE_ENQUIRY_TOPIC_LABELS[e.topic]}</p>
        {e.page && <p>From {e.page}</p>}
        {source && <p>Campaign: {source}</p>}
      </TD>
      <TD className="max-w-[22rem]"><p className="line-clamp-3 whitespace-pre-line text-fg-muted">{e.message || '—'}</p></TD>
      <TD>
        {canHandle ? (
          <Select aria-label={`Status of ${e.name}`} value={e.status} disabled={pending} data-testid="enquiry-status"
            onChange={(ev) => { const status = ev.target.value; start(async () => { const r = await updateWebsiteEnquiryAction(e.id, { status }); if (r.ok) { setErr(''); router.refresh(); } else setErr(r.message ?? 'Not saved'); }); }}>
            {WEBSITE_ENQUIRY_STATUSES.map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
          </Select>
        ) : <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>}
        {err && <p className="mt-1 text-[12px] text-danger">{err}</p>}
      </TD>
    </TR>
  );
}
