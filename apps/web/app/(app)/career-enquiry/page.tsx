import { buttonClass, Card, CardBody, CardHeader, EmptyState, Select, Input } from '@crew/ui';
import {
  Ban, BriefcaseBusiness, CalendarCheck2, CalendarClock, CheckCircle2, Globe, Inbox, PauseCircle, Search, Sparkles, Star, UserRoundCheck, Video, Wifi, WifiOff,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import type { ReactNode } from 'react';
import { load } from '@/lib/api';
import { CARD_TONES, CareerHero, EmptyInbox, Tile3D } from './career-art';
import type { CareerContext, CareerDashboard } from './career-types';
import { ago, CandidateFace, CareerShell, KIND_BAR, StageBadge, when } from './career-ui';

export const metadata: Metadata = { title: 'Career Enquiry' };

const CARD_ICON: Record<string, ReactNode> = {
  total: <Inbox />, new: <Sparkles />, review: <Search />, shortlisted: <Star />, interview_scheduled: <CalendarClock />, interview_completed: <CalendarCheck2 />,
  selected: <UserRoundCheck />, rejected: <Ban />, on_hold: <PauseCircle />,
};
/** Where each card leads: the applications list with that stage. */
const CARD_STAGE: Record<string, string | undefined> = {
  new: 'new_application', review: 'under_review', shortlisted: 'shortlisted', interview_scheduled: 'interview_scheduled', interview_completed: 'interview_completed',
  selected: 'selected', rejected: 'rejected', on_hold: 'on_hold',
};

type Search = { from?: string; to?: string; position?: string; department?: string };

export default async function CareerDashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();
  const [ctx, d] = await Promise.all([load<CareerContext>('/career-enquiry/context'), load<CareerDashboard>(`/career-enquiry/dashboard${qs ? `?${qs}` : ''}`)]);
  const total = d.cards.find((c) => c.key === 'total')?.count ?? 0;
  const maxStage = Math.max(1, ...d.pipeline.map((s) => s.count));
  const maxWeek = Math.max(1, ...d.weeks.map((w) => w.received));
  const maxPos = Math.max(1, ...d.positions.map((p) => p.count));
  const listLink = (extra: Record<string, string>) => `/career-enquiry/applications?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>), ...extra })}`;
  const filtered = Boolean(qs);
  return (
    <CareerShell ctx={ctx} current="/career-enquiry" title="Career Enquiry" description="Applications, CVs and enquiries from your website’s careers page, in one place, from first contact to joining."
      actions={<Link href="/career-enquiry/applications" className={buttonClass('primary', 'sm')}><Inbox className="size-3.5" /> All applications</Link>}>
      <div className="grid gap-6">
        {/* Hero */}
        <section className="ce-rise relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-indigo-50 via-white to-amber-50 p-6 dark:from-indigo-950/60 dark:via-bg-elevated dark:to-amber-950/30" data-testid="career-hero">
          <div className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-indigo-400/20 blur-3xl" aria-hidden />
          <div className="pointer-events-none absolute -bottom-28 left-10 size-64 rounded-full bg-amber-300/20 blur-3xl" aria-hidden />
          <div className="relative grid items-center gap-6 md:grid-cols-[1fr_minmax(0,22rem)]">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-indigo-700 shadow-sm ring-1 ring-indigo-100 dark:bg-white/10 dark:text-indigo-200 dark:ring-white/10">
                <Globe className="size-3.5" /> {d.sync?.websiteName ?? 'Your website'} → SampCrew
              </p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
                {total.toLocaleString('en-IN')} application{total === 1 ? '' : 's'}{filtered ? ' match' : ' received'}
              </h2>
              <p className="mt-1 text-sm text-fg-muted">{d.thisWeek} arrived in the last 7 days · {d.movedToCrm} moved to Candidate CRM</p>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                {!d.sync ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><WifiOff className="size-3.5" /> Website not connected yet</span>
                ) : d.sync.lastError && d.sync.failed ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-1 font-medium text-rose-800 dark:bg-rose-500/15 dark:text-rose-200"><WifiOff className="size-3.5" /> {d.sync.failed} sync problem{d.sync.failed === 1 ? '' : 's'}</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
                    <span className="relative flex size-2"><span className="wm-ping absolute inline-flex size-full rounded-full bg-emerald-500" /><span className="relative inline-flex size-2 rounded-full bg-emerald-500" /></span>
                    <Wifi className="size-3.5" /> Connected{d.sync.lastReceivedAt ? ` · last application ${ago(d.sync.lastReceivedAt)}` : ' · waiting for the first application'}
                  </span>
                )}
                {ctx.canConfigure && <Link href="/settings/career-integration" className="font-medium text-accent hover:underline">Career Integration</Link>}
              </div>
            </div>
            <CareerHero className="mx-auto h-auto w-full max-w-sm" />
          </div>
        </section>

        {/* Filters */}
        <form className="grid gap-3 rounded-xl border border-border bg-bg-elevated p-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]" aria-label="Filter the dashboard">
          <label className="grid gap-1 text-xs text-fg-muted">From<Input type="date" name="from" defaultValue={sp.from ?? ''} /></label>
          <label className="grid gap-1 text-xs text-fg-muted">To<Input type="date" name="to" defaultValue={sp.to ?? ''} /></label>
          <label className="grid gap-1 text-xs text-fg-muted">Position
            <Select name="position" defaultValue={sp.position ?? ''}><option value="">All positions</option>{d.options.positions.map((p) => <option key={p}>{p}</option>)}</Select>
          </label>
          <label className="grid gap-1 text-xs text-fg-muted">Department
            <Select name="department" defaultValue={sp.department ?? ''}><option value="">All departments</option>{d.options.departments.map((p) => <option key={p}>{p}</option>)}</Select>
          </label>
          <div className="flex items-end gap-2">
            <button type="submit" className={buttonClass('secondary', 'md')}>Apply</button>
            {filtered && <Link href="/career-enquiry" className={buttonClass('ghost', 'md')}>Clear</Link>}
          </div>
        </form>

        {/* Summary cards */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" data-testid="career-cards">
          {d.cards.map((c, i) => (
            <Link key={c.key} href={CARD_STAGE[c.key] ? listLink({ stage: CARD_STAGE[c.key]! }) : listLink({})}
              className={`ce-card ce-rise group flex items-center gap-3 rounded-xl border border-border bg-bg-elevated p-4 ${c.key === 'total' ? 'ce-shine xl:col-span-1' : ''}`} style={{ animationDelay: `${i * 45}ms` }}>
              <Tile3D tone={CARD_TONES[c.key] ?? 'indigo'}>{CARD_ICON[c.key]}</Tile3D>
              <span className="min-w-0">
                <span className="block text-2xl font-semibold tabular-nums text-fg">{c.count.toLocaleString('en-IN')}</span>
                <span className="block truncate text-xs text-fg-muted group-hover:text-accent">{c.label}</span>
              </span>
            </Link>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
          <Card>
            <CardHeader title="Application pipeline" description="How many applications are at each stage." action={<Link href="/career-enquiry/applications?view=board" className="text-sm font-medium text-accent hover:underline">Open board</Link>} />
            <CardBody className="grid gap-2">
              {d.pipeline.map((s, i) => (
                <Link key={s.key} href={listLink({ stage: s.key })} className="grid grid-cols-[9.5rem_1fr_2.5rem] items-center gap-3 text-[0.8125rem] hover:text-accent">
                  <span className="truncate">{s.label}</span>
                  <span className="h-3 overflow-hidden rounded-full bg-bg-subtle">
                    <span className={`wm-grow-x block h-3 rounded-full bg-gradient-to-r ${KIND_BAR[s.kind] ?? KIND_BAR.open}`} style={{ width: `${Math.max(s.count ? 4 : 0, (s.count / maxStage) * 100)}%`, animationDelay: `${i * 40}ms` }} />
                  </span>
                  <span className="text-right tabular-nums">{s.count}</span>
                </Link>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Applications per week" description="Received in each of the last 8 weeks." />
            <CardBody>
              <div className="flex h-44 items-end gap-2" role="img" aria-label={`Applications per week: ${d.weeks.map((w) => w.received).join(', ')}`}>
                {d.weeks.map((w, i) => (
                  <div key={w.week} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[0.6875rem] tabular-nums text-fg-muted">{w.received || ''}</span>
                    <div className="flex h-32 w-full items-end justify-center">
                      <span className="wm-grow w-full max-w-7 rounded-t-md bg-gradient-to-t from-indigo-600 to-sky-400 shadow-[inset_0_1px_0_rgb(255_255_255/0.4)]" style={{ height: `${Math.max(w.received ? 6 : 2, (w.received / maxWeek) * 100)}%`, animationDelay: `${i * 50}ms` }} />
                    </div>
                    <span className="text-[0.6875rem] text-fg-subtle">{new Date(w.week).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>

        <Card>
          <CardHeader title="Recent applications" description="The latest from the website." action={<Link href={listLink({})} className="text-sm font-medium text-accent hover:underline">See all</Link>} />
          {d.recent.length === 0 ? (
            <div className="grid place-items-center gap-2 px-5 py-10 text-center">
              <EmptyInbox className="h-24 w-auto" />
              <p className="text-sm font-medium">No applications yet</p>
              <p className="max-w-md text-xs text-fg-muted">They appear here the moment someone applies on the website’s careers page{ctx.canConfigure ? ', once the website is connected in Career Integration' : ''}.</p>
            </div>
          ) : (
            <ul className="divide-y divide-border" data-testid="career-recent">
              {d.recent.map((r) => (
                <li key={r.id}>
                  <Link href={`/career-enquiry/applications/${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-bg-subtle">
                    <CandidateFace id={r.id} name={r.name} hasPhoto={r.hasPhoto} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{r.name} <span className="font-normal text-fg-subtle">· {r.code}</span></span>
                      <span className="block truncate text-xs text-fg-muted">{r.position ?? (r.kind === 'enquiry' ? 'Career enquiry' : 'Position not given')}{r.department ? ` · ${r.department}` : ''}{r.location ? ` · ${r.location}` : ''}</span>
                    </span>
                    <span className="hidden text-xs text-fg-subtle sm:block">{ago(r.submittedAt)}</span>
                    <StageBadge label={r.stageLabel} kind={r.stageKind} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader title="Upcoming interviews" description="Scheduled from Career Enquiry." action={<Link href="/career-enquiry/interviews" className="text-sm font-medium text-accent hover:underline">All</Link>} />
            {d.upcomingInterviews.length === 0 ? <EmptyState icon={<CalendarClock className="size-5" />} title="No interviews coming up" description="Schedule one from an application." /> : (
              <ul className="divide-y divide-border">
                {d.upcomingInterviews.map((i) => (
                  <li key={i.id} className="px-5 py-3 text-[0.8125rem]">
                    <Link href={`/career-enquiry/applications/${i.applicationId}?tab=interviews`} className="font-medium text-accent hover:underline">{i.name}</Link>
                    <span className="block text-xs text-fg-muted">{when(i.startsAt)} · {i.typeLabel}{i.interviewer ? ` · ${i.interviewer}` : ''}</span>
                    {i.meetingLink && <a href={i.meetingLink} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline"><Video className="size-3" /> Join link</a>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Follow-ups due" description="Overdue, today and tomorrow." />
            {d.followUps.length === 0 ? <EmptyState icon={<CheckCircle2 className="size-5" />} title="Nothing due" description="Follow-ups you set from a call appear here." /> : (
              <ul className="divide-y divide-border">
                {d.followUps.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[0.8125rem]">
                    <span className="min-w-0">
                      <Link href={`/career-enquiry/applications/${f.applicationId}?tab=follow-ups`} className="font-medium text-accent hover:underline">{f.name}</Link>
                      {f.note && <span className="block truncate text-xs text-fg-muted">{f.note}</span>}
                    </span>
                    <span className={`shrink-0 text-xs ${f.overdue ? 'font-medium text-danger' : 'text-fg-muted'}`}>{f.overdue ? 'Overdue · ' : ''}{when(f.dueAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Top positions" description="Where applications are going." />
            <CardBody className="grid gap-2">
              {d.positions.length === 0 && <p className="text-[0.8125rem] text-fg-muted">No applications yet.</p>}
              {d.positions.map((p) => (
                <Link key={p.position} href={listLink({ position: p.position })} className="grid grid-cols-[1fr_2rem] items-center gap-2 text-[0.8125rem] hover:text-accent">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 truncate"><BriefcaseBusiness className="size-3.5 shrink-0 text-amber-500" /> {p.position}</span>
                    <span className="mt-1 block h-1.5 rounded-full bg-bg-subtle"><span className="wm-grow-x block h-1.5 rounded-full bg-gradient-to-r from-amber-300 to-amber-500" style={{ width: `${(p.count / maxPos) * 100}%` }} /></span>
                  </span>
                  <span className="text-right tabular-nums">{p.count}</span>
                </Link>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </CareerShell>
  );
}
