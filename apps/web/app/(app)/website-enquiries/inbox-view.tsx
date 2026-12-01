'use client';
import { Alert, Button, buttonClass, Input, PageHeader } from '@crew/ui';
import {
  ArrowLeft, BriefcaseBusiness, CheckCircle2, CircleAlert, Download, ExternalLink, FileText, Globe, Inbox, Link2, Mail, MapPin, Phone, RefreshCw, Search, Sparkles,
  UserRoundPlus, UsersRound,
} from 'lucide-react';
import Link from '@/components/app-link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useRunner } from '../recruitment/use-runner';
import { EmptyInbox, Tile3D } from '../career-enquiry/career-art';
import { fetchNowAction, moveToCrmAction } from '../career-enquiry/career-actions';
import type { CareerContext, CareerList, CareerProfile, CareerRow } from '../career-enquiry/career-types';
import { ago, CandidateFace, day, StageBadge, telOf, when } from '../career-enquiry/career-ui';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'out', label: 'Not in CRM' },
  { key: 'in', label: 'In Candidate CRM' },
] as const;

/** One inbox for every application from the website: list, applicant with CV and details, Add to Candidate CRM. */
export function InboxView({ ctx, list, profile, show, q }: { ctx: CareerContext; list: CareerList; profile: CareerProfile | null; show: string; q: string }) {
  const router = useRouter();
  const path = usePathname();
  const { pending, notice, run } = useRunner();
  const [search, setSearch] = useState(q);
  const href = (next: { show?: string; q?: string; id?: string | null }) => {
    const p = new URLSearchParams();
    const s = next.show ?? show;
    const qq = next.q ?? q;
    if (s !== 'all') p.set('show', s);
    if (qq) p.set('q', qq);
    const id = next.id === undefined ? profile?.application.id ?? null : next.id;
    if (id) p.set('id', id);
    const str = p.toString();
    return `${path}${str ? `?${str}` : ''}`;
  };
  const integ = ctx.integration;
  const where = ctx.level === 'super' ? 'Super Workspace · every HR Workspace' : ctx.workspaces.map((w) => w.name).join(', ');
  const selected = profile?.application.id ?? null;

  return (
    <div className="grid gap-5">
      <PageHeader eyebrow={`Website Enquiries · ${where}`} title="Website Enquiries"
        description="Every job application and CV from your website, in one inbox. Open an applicant to see the CV and everything they wrote, then add them to Candidate CRM in one click."
        actions={
          <div className="flex flex-wrap gap-2">
            {ctx.canConfigure && (
              <Button size="sm" onClick={() => run(fetchNowAction)} loading={pending} disabled={!integ?.fetching} data-testid="we-fetch-now"
                title={integ?.fetching ? 'Read new applications from the website now' : 'Add the website read key in Career Integration first'}>
                <RefreshCw className="size-3.5" /> Fetch now
              </Button>
            )}
            <Link href="/career-enquiry" className={buttonClass('secondary', 'sm')}><BriefcaseBusiness className="size-3.5" /> Recruitment pipeline</Link>
          </div>
        } />

      <ConnectionBar ctx={ctx} />
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="we-counts">
        <Count tone="indigo" icon={<Inbox />} label="All applications" value={ctx.counts.total} href={href({ show: 'all', id: null })} />
        <Count tone="sky" icon={<Sparkles />} label="New applications" value={ctx.counts.unread} href={href({ show: 'new', id: null })} />
        <Count tone="amber" icon={<UsersRound />} label="Not in Candidate CRM" value={ctx.counts.notInCrm} href={href({ show: 'out', id: null })} />
        <Count tone="emerald" icon={<Globe />} label="Received today" value={ctx.counts.newToday} href={href({ show: 'all', id: null })} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)]">
        {/* The list */}
        <section className={`${selected ? 'hidden lg:flex' : 'flex'} min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-bg-elevated shadow-sm`} aria-label="Applications">
          <form className="grid gap-2 border-b border-border p-3" onSubmit={(e) => { e.preventDefault(); router.push(href({ q: search.trim(), id: null })); }}>
            <label className="relative">
              <span className="sr-only">Search applications</span>
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-fg-subtle" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, phone or position" className="pl-9" data-testid="we-search" />
            </label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <Link key={f.key} href={href({ show: f.key, id: null })} aria-current={show === f.key ? 'true' : undefined}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${show === f.key ? 'bg-accent text-accent-fg shadow-sm' : 'bg-bg-subtle text-fg-muted hover:text-fg'}`}>
                  {f.label}
                </Link>
              ))}
            </div>
          </form>
          <p className="px-4 pt-2 text-xs text-fg-subtle">{list.total.toLocaleString('en-IN')} application{list.total === 1 ? '' : 's'}{list.total > list.rows.length ? `, latest ${list.rows.length} shown` : ''}</p>
          {list.rows.length === 0 ? (
            <div className="grid place-items-center gap-2 px-6 py-12 text-center">
              <EmptyInbox className="h-24 w-auto" />
              <p className="text-sm font-medium">{ctx.counts.total ? 'Nothing matches' : 'No applications yet'}</p>
              <p className="max-w-xs text-xs text-fg-muted">{ctx.counts.total ? 'Clear the search or pick another filter.' : 'Applications appear here as soon as they arrive from your website.'}</p>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-border overflow-y-auto" data-testid="we-list">
              {list.rows.map((r) => <Row key={r.id} r={r} active={r.id === selected} href={href({ id: r.id })} />)}
            </ul>
          )}
        </section>

        {/* The applicant */}
        {profile ? (
          <Applicant p={profile} back={href({ id: null })} pending={pending} onAdd={() => run(() => moveToCrmAction(profile.application.id))} />
        ) : (
          <section className="hidden place-items-center rounded-2xl border border-dashed border-border bg-bg-subtle/50 p-10 text-center lg:grid" aria-label="Applicant">
            <div className="grid justify-items-center gap-2">
              <EmptyInbox className="h-28 w-auto" />
              <p className="text-sm font-medium">Choose an application</p>
              <p className="max-w-sm text-xs text-fg-muted">You will see the CV, every detail the candidate wrote on your website, and the button to add them to Candidate CRM.</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function Count({ tone, icon, label, value, href }: { tone: string; icon: React.ReactNode; label: string; value: number; href: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-2xl border border-border bg-bg-elevated p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <Tile3D tone={tone}>{icon}</Tile3D>
      <span className="min-w-0"><span className="block text-xl font-semibold tabular-nums text-fg">{value.toLocaleString('en-IN')}</span><span className="block truncate text-xs text-fg-muted">{label}</span></span>
    </Link>
  );
}

/** Where the applications come from, and what to do when they do not. */
function ConnectionBar({ ctx }: { ctx: CareerContext }) {
  const i = ctx.integration;
  const settings = ctx.canConfigure ? <Link href="/settings/career-integration" className="font-medium text-accent underline-offset-2 hover:underline">Career Integration</Link> : 'Career Integration (Super Workspace)';
  if (!i) {
    return <Alert tone="warning" title="Your website is not connected yet">{ctx.canConfigure ? <>Open {settings}, save your website address and paste the website read key. SampCrew then brings in every application your website has received.</> : 'Ask your Super Workspace to connect the company website in Career Integration.'}</Alert>;
  }
  const failed = i.lastFetch && !i.lastFetch.ok;
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-4 py-2.5 text-xs ${failed ? 'border-danger/40 bg-danger/5' : 'border-border bg-bg-subtle/60'}`} data-testid="we-connection">
      <span className="flex items-center gap-1.5 font-medium text-fg">
        <span className={`size-2 rounded-full ${failed ? 'bg-danger' : i.fetching || i.lastReceivedAt ? 'bg-success' : 'bg-warning'}`} aria-hidden />
        {i.websiteName}
      </span>
      <span className="text-fg-muted">{i.fetching ? `Fetched from the website ${i.lastFetchAt ? ago(i.lastFetchAt) : 'soon'} · every 5 minutes` : 'The website sends each new application as it arrives'}</span>
      {i.lastReceivedAt && <span className="text-fg-muted">Last application {ago(i.lastReceivedAt)}</span>}
      {failed && <span className="flex items-center gap-1 text-danger"><CircleAlert className="size-3.5" /> {i.lastFetch!.message}</span>}
      {!i.fetching && ctx.canConfigure && <span className="text-fg-muted">Add the website read key in {settings} to bring in older applications too.</span>}
    </div>
  );
}

function Row({ r, active, href }: { r: CareerRow; active: boolean; href: string }) {
  const fresh = r.stage === 'new_application';
  return (
    <li>
      <Link href={href} scroll={false} aria-current={active ? 'true' : undefined} data-testid="we-row" data-id={r.id}
        className={`flex gap-3 px-4 py-3 transition ${active ? 'bg-accent/10 shadow-[inset_3px_0_0_var(--color-accent)]' : 'hover:bg-bg-subtle'}`}>
        <CandidateFace id={r.id} name={r.name} hasPhoto={r.hasPhoto} size={40} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className={`truncate text-sm ${fresh ? 'font-semibold text-fg' : 'font-medium text-fg'}`}>{r.name}</span>
            {fresh && <span className="size-2 shrink-0 rounded-full bg-accent" aria-label="New" />}
            <span className="ml-auto shrink-0 text-[0.6875rem] text-fg-subtle" title={when(r.submittedAt)}>{ago(r.submittedAt)}</span>
          </span>
          <span className="block truncate text-xs text-fg-muted">{r.position ?? (r.kind === 'enquiry' ? 'Career enquiry' : 'Job application')}{r.location ? ` · ${r.location}` : ''}</span>
          <span className="mt-1 flex flex-wrap gap-1.5 text-[0.6875rem]">
            {r.cvState === 'stored' && <Chip tone="text-success bg-success/10"><FileText className="size-3" /> CV</Chip>}
            {r.cvState === 'pending' && <Chip tone="text-fg-muted bg-bg-subtle">CV on its way</Chip>}
            {r.inCrm ? <Chip tone="text-emerald-700 bg-emerald-500/10 dark:text-emerald-300"><CheckCircle2 className="size-3" /> In CRM</Chip> : <Chip tone="text-amber-700 bg-amber-500/10 dark:text-amber-300">Not in CRM</Chip>}
            {r.resubmissions > 0 && <Chip tone="text-fg-muted bg-bg-subtle">Applied {r.resubmissions + 1}×</Chip>}
          </span>
        </span>
      </Link>
    </li>
  );
}

function Chip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${tone}`}>{children}</span>;
}

function Applicant({ p, back, pending, onAdd }: { p: CareerProfile; back: string; pending: boolean; onAdd: () => void }) {
  const a = p.application;
  // Name, email and phone are already in the header.
  const details = [...p.personal.filter((x) => !['fullName', 'email', 'phone'].includes(x.key) || !p.can.contact && x.key !== 'fullName'), ...p.applicationInfo.filter((x) => x.key !== 'message')];
  const message = p.applicationInfo.find((x) => x.key === 'message')?.value ?? null;
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-bg-elevated shadow-sm" aria-label={`Application of ${a.name}`} data-testid="we-applicant">
      <div className="relative overflow-hidden bg-gradient-to-br from-indigo-500 via-violet-500 to-sky-500 px-5 pb-5 pt-4 text-white">
        <span className="pointer-events-none absolute -right-10 -top-12 size-44 rounded-full bg-white/10" aria-hidden />
        <span className="pointer-events-none absolute -bottom-16 right-24 size-32 rounded-full bg-white/10" aria-hidden />
        <Link href={back} className="relative mb-3 inline-flex items-center gap-1 text-xs text-white/85 hover:text-white lg:hidden"><ArrowLeft className="size-3.5" /> All applications</Link>
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="shrink-0 rounded-full ring-4 ring-white/30"><CandidateFace id={a.id} name={a.name} hasPhoto={a.hasPhoto} size={60} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-xl font-semibold">{a.name}</h2>
            <p className="text-sm text-white/85">{a.position ?? (a.kind === 'enquiry' ? 'Career enquiry' : 'Job application')}{a.department && a.department !== a.position ? ` · ${a.department}` : ''}</p>
            <p className="mt-0.5 text-xs text-white/75">{a.code} · received {day(a.submittedAt)}{a.websiteName ? ` from ${a.websiteName}` : ''}</p>
          </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.crm.inCrm ? (
              <Link href={`/recruitment/crm/candidates/${a.candidateId}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-sm font-semibold text-emerald-700 shadow-sm hover:bg-emerald-50" data-testid="we-open-crm">
                <CheckCircle2 className="size-4" /> In Candidate CRM <ExternalLink className="size-3.5" />
              </Link>
            ) : p.can.crm ? (
              <button type="button" onClick={onAdd} disabled={pending} data-testid="we-add-crm"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-indigo-700 shadow-md transition hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-60">
                <UserRoundPlus className="size-4" /> {pending ? 'Adding…' : 'Add to Candidate CRM'}
              </button>
            ) : (
              <span className="rounded-lg bg-white/15 px-3 py-2 text-xs">Your HR Workspace cannot add to Candidate CRM</span>
            )}
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap gap-2 text-xs">
          {a.email && p.can.contact && <a href={`mailto:${a.email}`} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 hover:bg-white/25"><Mail className="size-3.5" /> {a.email}</a>}
          {a.phone && p.can.contact && <a href={telOf(a.phone)} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 hover:bg-white/25"><Phone className="size-3.5" /> {a.phone}</a>}
          {a.location && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1"><MapPin className="size-3.5" /> {a.location}</span>}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-fg"><StageBadge label={a.stageLabel} kind={a.stageKind} /></span>
        </div>
      </div>

      {p.crm.inCrm && (
        <p className="flex items-center gap-2 border-b border-border bg-success/5 px-5 py-2 text-xs text-fg-muted">
          <CheckCircle2 className="size-3.5 text-success" /> Added to Candidate CRM{p.crm.movedBy ? ` by ${p.crm.movedBy}` : ''}{p.crm.movedAt ? `, ${day(p.crm.movedAt)}` : ''}{p.crm.candidateCode ? ` as ${p.crm.candidateCode}` : ''}. The CV, every detail and the message are on the candidate.
        </p>
      )}

      <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid content-start gap-5">
          <Block title="Details from the website">
            {details.length ? (
              <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2" data-testid="we-details">
                {details.map((d) => (
                  <div key={d.key} className="min-w-0">
                    <dt className="text-[0.6875rem] font-medium uppercase tracking-wide text-fg-subtle">{d.label}</dt>
                    <dd className="break-words text-sm text-fg">{/^https?:\/\//.test(d.value) ? <a href={d.value} target="_blank" rel="noreferrer noopener" className="break-all text-accent hover:underline"><Link2 className="mr-1 inline size-3.5 align-[-2px]" />{d.value.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}</a> : d.value}</dd>
                  </div>
                ))}
              </dl>
            ) : <p className="text-sm text-fg-muted">The website sent no other details.</p>}
          </Block>
          {p.extra.length > 0 && (
            <Block title="More answers">
              <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2" data-testid="we-extra">
                {p.extra.map((d) => (
                  <div key={d.key} className="min-w-0"><dt className="text-[0.6875rem] font-medium uppercase tracking-wide text-fg-subtle">{d.label}</dt><dd className="break-words text-sm text-fg">{d.value}</dd></div>
                ))}
              </dl>
            </Block>
          )}
          {message && (
            <Block title="Message from the candidate">
              <blockquote className="whitespace-pre-line rounded-xl border-l-4 border-accent bg-bg-subtle/70 px-4 py-3 text-sm leading-relaxed text-fg">{message}</blockquote>
            </Block>
          )}
          <Link href={`/career-enquiry/applications/${a.id}`} className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
            Calls, interviews, notes and status <ExternalLink className="size-3.5" />
          </Link>
        </div>

        <Block title="CV" action={p.cv ? <a href={`/career-files/${a.id}/${p.cv.id}`} className={buttonClass('secondary', 'sm')}><Download className="size-3.5" /> Download</a> : null}>
          {p.cv ? (
            p.cv.previewable ? (
              <iframe src={`/career-files/${a.id}/${p.cv.id}?inline=1`} title={`CV of ${a.name}`} className="h-[34rem] w-full rounded-xl border border-border bg-bg-subtle" data-testid="we-cv" />
            ) : (
              <a href={`/career-files/${a.id}/${p.cv.id}`} className="flex items-center gap-3 rounded-xl border border-border p-4 hover:bg-bg-subtle" data-testid="we-cv">
                <FileText className="size-8 text-accent" /><span className="min-w-0"><span className="block truncate text-sm font-medium">{p.cv.fileName}</span><span className="text-xs text-fg-muted">Word file · {Math.max(1, Math.round(p.cv.size / 1024))} KB · download to open</span></span>
              </a>
            )
          ) : (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-fg-muted">
              {p.cvState === 'pending' ? 'The CV is on its way from the website. It appears here within a minute.' : p.cvState === 'failed' ? 'The CV could not be fetched from the website. Super Workspace can retry it in Career Integration > Sync log.' : !p.can.cv && p.cvState === 'stored' ? 'Your HR Workspace cannot see CVs.' : 'This application came without a CV.'}
            </p>
          )}
          {p.documents.length > 0 && (
            <ul className="mt-3 grid gap-1.5">
              {p.documents.map((d) => <li key={d.id}><a href={`/career-files/${a.id}/${d.id}`} className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline"><FileText className="size-3.5" /> {d.fileName}</a></li>)}
            </ul>
          )}
        </Block>
      </div>
    </section>
  );
}

function Block({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-fg">{title}</h3>{action}</div>
      {children}
    </div>
  );
}
