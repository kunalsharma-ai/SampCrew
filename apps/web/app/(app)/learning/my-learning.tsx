'use client';
import { Alert, Badge, Button, Card, EmptyState, Input, Select, Table, TBody, TD, TH, THead, TR, buttonClass, cn } from '@crew/ui';
import { ArrowRight, Award, BookOpen, CalendarClock, CheckCircle2, Clock, Download, GraduationCap, History, Lock, Search, ShieldCheck, Sparkles, Trophy, XCircle } from 'lucide-react';
import Link from '@/components/app-link';
import { useMemo, useState } from 'react';
import { KpiRow } from '@/components/neon';
import { SubNav } from '@/components/sub-nav';
import { useRunner } from '../recruitment/use-runner';
import { enrolModuleAction } from './actions';
import { ContentKinds, Cover, creatorLabel, dateLabel, difficultyLabel, DueLabel, minutesLabel, ProgressBar, ProgressRing, scoreLabel, StageBadge } from './labels';
import type { MyCertificate, MyItem, MyLearning, MyTab } from './types';

const OPEN_STAGES = ['not_started', 'in_progress', 'learning_completed', 'assessment_pending', 'submitted', 'failed', 'overdue'];
const isOpen = (i: MyItem) => i.status !== 'completed' && OPEN_STAGES.includes(i.stage);

/** What each view shows. */
const VIEW: Record<Exclude<MyTab, 'certificates' | 'history' | 'library'>, (i: MyItem) => boolean> = {
  all: () => true,
  assigned: (i) => isOpen(i) && i.progressPercent === 0 && i.stage !== 'submitted',
  in_progress: (i) => isOpen(i) && (i.progressPercent > 0 || ['learning_completed', 'assessment_pending', 'submitted', 'failed'].includes(i.stage)),
  completed: (i) => i.status === 'completed',
  pending: (i) => isOpen(i) && ['learning_completed', 'assessment_pending', 'submitted'].includes(i.stage),
  retry: (i) => i.stage === 'failed',
  upcoming: (i) => isOpen(i) && !!i.dueOn,
};

function action(i: MyItem): { label: string; primary: boolean } {
  if (i.status === 'completed') return { label: 'Review', primary: false };
  if (i.stage === 'assessment_pending' || i.stage === 'learning_completed') return { label: 'Take the assessment', primary: true };
  if (i.startsOn) return { label: 'View', primary: false };
  if (i.stage === 'failed') return { label: 'Reattempt', primary: true };
  if (i.stage === 'submitted') return { label: 'View', primary: false };
  return { label: i.progressPercent > 0 ? 'Continue' : 'Start', primary: true };
}

function ResultChip({ item }: { item: MyItem }) {
  if (item.stage === 'passed') return <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="size-3.5" aria-hidden />Passed{item.scorePercent !== null ? ` · ${scoreLabel(item.scorePercent)}` : ''}</span>;
  if (item.stage === 'failed') return <span className="inline-flex items-center gap-1 text-xs font-medium text-danger"><XCircle className="size-3.5" aria-hidden />Not passed{item.scorePercent !== null ? ` · ${scoreLabel(item.scorePercent)}` : ''}</span>;
  if (item.hasAssessment && item.passPercent !== null && item.status !== 'completed') return <span className="text-xs text-fg-muted">Pass mark {item.passPercent}%</span>;
  return null;
}

/** One course: picture, stage, subject, what is in it, who made it, progress, deadline, result and certificate. */
function CourseCard({ item, n }: { item: MyItem; n: number }) {
  const a = action(item);
  return (
    <Card className="ln-rise ln-card flex flex-col overflow-hidden" style={{ ['--i' as string]: n }} data-testid="my-learning-item">
      <div className="ln-thumb relative overflow-hidden">
        <Cover fileId={item.coverFileId} title={item.title} className="rounded-none" />
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5"><StageBadge stage={item.stage} /></div>
        {item.certificate && (
          <span className={cn('absolute right-3 top-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium backdrop-blur', item.certificateNo ? 'bg-amber-400/90 text-amber-950' : 'bg-black/45 text-white')}>
            <Award className="size-3" aria-hidden />{item.certificateNo ? 'Certificate ready' : 'Certificate'}
          </span>
        )}
        {item.status !== 'completed' && item.progressPercent > 0 && (
          <span className="absolute inset-x-0 bottom-0 h-1 bg-black/20"><span className="block h-full bg-accent" style={{ width: `${item.progressPercent}%` }} /></span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2.5 p-4">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
          <span className="font-medium text-accent">{item.subject || item.category}</span>
          {item.priority === 'high' || item.priority === 'urgent' ? <Badge tone={item.priority === 'urgent' ? 'danger' : 'warning'}>{item.priority === 'urgent' ? 'Urgent' : 'Important'}</Badge> : null}
          {item.newerVersion && <Badge tone="info">Updated since you finished</Badge>}
          {!item.mandatory && <Badge tone="neutral">Optional</Badge>}
          {item.startsOn && <Badge tone="info">Starts {dateLabel(item.startsOn)}</Badge>}
        </div>
        <div>
          <h3 className="text-[0.9375rem] font-semibold leading-snug">{item.title}</h3>
          {item.shortDescription && <p className="mt-1 line-clamp-2 text-[0.8125rem] text-fg-muted">{item.shortDescription}</p>}
        </div>
        <ContentKinds kinds={item.contentKinds} assessment={item.hasAssessment} />
        <dl className="grid gap-1 text-xs text-fg-muted">
          <div><dt className="sr-only">Created by</dt><dd>{creatorLabel(item.creator)}</dd></div>
          <div className="flex flex-wrap gap-x-3">
            {minutesLabel(item.durationMinutes) && <span className="inline-flex items-center gap-1"><Clock className="size-3" aria-hidden />{minutesLabel(item.durationMinutes)}</span>}
            <span>{difficultyLabel(item.difficulty)}</span>
            {item.assignedBy && <span>{item.source === 'self_enrolled' ? 'You enrolled' : `Assigned by ${item.assignedBy}`}</span>}
          </div>
        </dl>
        <ProgressBar value={item.progressPercent} label={`${item.title} progress`} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {item.status === 'completed' ? <span className="text-fg-muted">Completed {dateLabel(item.completedOn)}</span> : <DueLabel dueOn={item.dueOn} due={item.due} />}
          <ResultChip item={item} />
        </div>
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          <Link href={`/learning/my/${item.id}`} className={buttonClass(a.primary ? 'primary' : 'secondary', 'sm')} data-testid="open-learning">{a.label}<ArrowRight className="size-3.5" aria-hidden /></Link>
          {item.certificateNo && <a href={`/learning-certificates/${item.id}`} className={buttonClass('ghost', 'sm')} data-testid="download-certificate"><Download className="size-4" aria-hidden />Certificate</a>}
        </div>
      </div>
    </Card>
  );
}

/** The greeting, overall progress and the course to carry on with. */
function Hero({ my, name }: { my: MyLearning; name: string }) {
  const s = my.summary;
  const rate = s.total ? Math.round((s.completed / s.total) * 100) : 0;
  const next = [...my.items].filter(isOpen).sort((a, b) => {
    const rank = (i: MyItem) => (i.stage === 'overdue' ? 0 : i.progressPercent > 0 ? 1 : 2);
    return rank(a) - rank(b) || String(b.lastActivityAt ?? '').localeCompare(String(a.lastActivityAt ?? '')) || String(a.dueOn ?? '9999').localeCompare(String(b.dueOn ?? '9999'));
  })[0];
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <section className="ln-rise grid gap-4 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-accent/15 via-bg-elevated to-bg-elevated p-5 sm:p-6 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,22rem)] lg:items-center" aria-label="Your learning at a glance">
      <ProgressRing value={rate} label="Courses completed">
        <span className="grid leading-tight"><span className="text-2xl font-semibold tabular-nums">{rate}%</span><span className="text-[0.6875rem] text-fg-muted">completed</span></span>
      </ProgressRing>
      <div className="grid gap-1.5">
        <p className="text-sm text-fg-muted">{hello}{name ? `, ${name.split(' ')[0]}` : ''}</p>
        <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
          {s.total === 0 ? 'Nothing assigned yet' : s.overdue ? `${s.overdue} course${s.overdue === 1 ? ' is' : 's are'} overdue` : s.pendingAssessments ? `${s.pendingAssessments} assessment${s.pendingAssessments === 1 ? '' : 's'} waiting for you` : rate === 100 ? 'All caught up. Well done!' : 'Keep going, you are doing well'}
        </h2>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-fg-muted">
          <span>{s.completed} of {s.total} completed</span>
          {s.averageScore !== null && <span>Average score {s.averageScore}%</span>}
          <span>{minutesLabel(s.timeSpentMinutes) ?? '0 min'} spent learning</span>
          {s.certificates > 0 && <span className="inline-flex items-center gap-1"><Trophy className="size-3.5 text-amber-500" aria-hidden />{s.certificates} certificate{s.certificates === 1 ? '' : 's'}</span>}
        </p>
      </div>
      {next ? (
        <Link href={`/learning/my/${next.id}`} className="ln-shine ln-card group grid gap-2 rounded-xl bg-accent p-4 text-accent-fg" data-testid="continue-learning">
          <span className="text-[0.6875rem] font-medium uppercase tracking-wide opacity-80">{next.progressPercent > 0 ? 'Continue where you left off' : 'Up next'}</span>
          <span className="line-clamp-2 font-semibold leading-snug">{next.title}</span>
          <span className="flex items-center gap-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/25"><span className="block h-full rounded-full bg-white" style={{ width: `${next.progressPercent}%` }} /></span>
            <span className="text-xs tabular-nums">{next.progressPercent}%</span>
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-medium">{action(next).label}<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden /></span>
        </Link>
      ) : (
        <div className="grid place-items-center gap-1 rounded-xl border border-dashed border-border p-4 text-center text-[0.8125rem] text-fg-muted">
          <Sparkles className="size-5 text-accent" aria-hidden />Nothing open right now.
          {my.available.length > 0 && <Link className="font-medium text-accent underline" href="/learning?tab=library">Find something to learn</Link>}
        </div>
      )}
    </section>
  );
}

function CertificateCard({ c, n }: { c: MyCertificate; n: number }) {
  return (
    <Card className="ln-rise ln-card relative overflow-hidden p-5" style={{ ['--i' as string]: n }} data-testid="my-certificate">
      <span aria-hidden className="absolute -right-8 -top-8 size-28 rounded-full bg-amber-400/20" />
      <div className="relative grid gap-3">
        <span className="grid size-11 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-sm"><Award className="size-5" aria-hidden /></span>
        <div>
          <h3 className="font-semibold leading-snug">{c.courseTitle}</h3>
          <p className="text-xs text-fg-muted">{c.category ? `${c.category} · ` : ''}{c.companyName}</p>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div><dt className="text-fg-subtle">Completed</dt><dd className="font-medium">{dateLabel(c.completedOn)}</dd></div>
          <div><dt className="text-fg-subtle">Score</dt><dd className="font-medium">{c.scorePercent !== null ? `${c.scorePercent}%` : 'Completed'}</dd></div>
          <div className="col-span-2"><dt className="text-fg-subtle">Certificate ID</dt><dd className="font-mono text-[0.6875rem]">{c.certificateNo}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <a href={`/learning-certificates/${c.enrolmentId}`} className={buttonClass('primary', 'sm')}><Download className="size-4" aria-hidden />Download PDF</a>
          <a href={`/certificates/${c.verifyCode}`} target="_blank" rel="noreferrer" className={buttonClass('ghost', 'sm')}><ShieldCheck className="size-4" aria-hidden />Verify</a>
        </div>
      </div>
    </Card>
  );
}

/** Courses with a deadline, soonest first, as a simple timeline. */
function Upcoming({ items }: { items: MyItem[] }) {
  const sorted = [...items].sort((a, b) => String(a.dueOn).localeCompare(String(b.dueOn)));
  return (
    <ol className="relative grid gap-3 border-l-2 border-border pl-5" aria-label="Upcoming deadlines">
      {sorted.map((i, n) => (
        <li key={i.id} className="ln-rise relative" style={{ ['--i' as string]: n }}>
          <span aria-hidden className={cn('absolute -left-[1.72rem] top-3 size-3 rounded-full ring-4 ring-bg', i.due.state === 'overdue' ? 'bg-danger' : i.due.state === 'due_soon' ? 'bg-warning ln-pulse' : 'bg-accent')} />
          <Link href={`/learning/my/${i.id}`} className="ln-card flex flex-wrap items-center gap-3 rounded-xl border border-border bg-bg-elevated p-3">
            <span className="grid w-14 shrink-0 place-items-center rounded-lg bg-bg-subtle py-1 text-center leading-tight">
              <span className="text-[0.625rem] uppercase text-fg-muted">{new Date(`${i.dueOn}T00:00:00`).toLocaleDateString('en-GB', { month: 'short' })}</span>
              <span className="text-lg font-semibold tabular-nums">{new Date(`${i.dueOn}T00:00:00`).getDate()}</span>
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-medium">{i.title}</span>
              <span className="text-xs"><DueLabel dueOn={i.dueOn} due={i.due} /></span>
            </span>
            <StageBadge stage={i.stage} />
            <span className="w-28"><ProgressBar value={i.progressPercent} label={`${i.title} progress`} /></span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function HistoryTable({ items }: { items: MyItem[] }) {
  const rows = [...items].sort((a, b) => String(b.completedOn ?? b.lastActivityAt ?? b.assignedOn).localeCompare(String(a.completedOn ?? a.lastActivityAt ?? a.assignedOn)));
  return (
    <Card className="overflow-x-auto">
      <Table aria-label="Learning history">
        <THead><TR><TH>Course</TH><TH>Assigned</TH><TH>Started</TH><TH>Completed</TH><TH>Stage</TH><TH>Score</TH><TH>Certificate</TH></TR></THead>
        <TBody>
          {rows.map((i) => (
            <TR key={i.id}>
              <TD><Link href={`/learning/my/${i.id}`} className="font-medium hover:underline">{i.title}</Link><span className="block text-xs text-fg-muted">{i.category}</span></TD>
              <TD className="whitespace-nowrap text-fg-muted">{dateLabel(i.assignedOn)}</TD>
              <TD className="whitespace-nowrap text-fg-muted">{dateLabel(i.startedAt) || '—'}</TD>
              <TD className="whitespace-nowrap text-fg-muted">{dateLabel(i.completedOn) || '—'}</TD>
              <TD><StageBadge stage={i.stage} /></TD>
              <TD className="tabular-nums">{i.scorePercent !== null ? `${i.scorePercent}%` : '—'}</TD>
              <TD>{i.certificateNo ? <a className="text-accent underline" href={`/learning-certificates/${i.id}`}>Download</a> : '—'}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

const EMPTY: Record<MyTab, { title: string; text?: string }> = {
  all: { title: 'No learning yet', text: 'When HR assigns a course to you, it shows here. You can also enrol in courses from the learning library.' },
  assigned: { title: 'Nothing new to start', text: 'New courses assigned to you show here until you open them.' },
  in_progress: { title: 'Nothing in progress' },
  completed: { title: 'Nothing completed yet', text: 'Finished courses and their scores show here.' },
  pending: { title: 'No assessments waiting', text: 'When you finish a course’s learning, its quiz or assignment shows here.' },
  retry: { title: 'Nothing to reattempt', text: 'If you score below a course’s pass mark, it shows here so you can try again.' },
  upcoming: { title: 'No deadlines coming up' },
  certificates: { title: 'No certificates yet', text: 'Pass a course that gives a certificate and it appears here, ready to download.' },
  history: { title: 'No history yet' },
  library: { title: 'Nothing to enrol in', text: 'Courses HR opens for everyone to join show here.' },
};

export function MyLearningView({ my, tab, learner, name }: { my: MyLearning; tab: MyTab; learner: boolean; name: string }) {
  const { pending, notice, run } = useRunner();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const s = my.summary;
  const needle = q.trim().toLowerCase();
  const match = (x: { title: string; shortDescription: string; category: string }) => (!needle || [x.title, x.shortDescription, x.category].some((v) => v.toLowerCase().includes(needle))) && (!category || x.category === category);
  const items = useMemo(() => (tab in VIEW ? my.items.filter(VIEW[tab as keyof typeof VIEW]) : my.items), [my.items, tab]).filter(match);
  const categories = [...new Set([...my.items, ...my.available].map((i) => i.category))].sort();
  const count = (t: keyof typeof VIEW) => my.items.filter(VIEW[t]).length;
  const tabs = [
    { href: '/learning', label: 'My learning', count: s.total },
    { href: '/learning?tab=assigned', label: 'Assigned', count: count('assigned') },
    { href: '/learning?tab=in_progress', label: 'In progress', count: count('in_progress') },
    { href: '/learning?tab=completed', label: 'Completed', count: s.completed },
    { href: '/learning?tab=pending', label: 'Pending assessments', count: count('pending'), alert: true },
    { href: '/learning?tab=retry', label: 'Failed / reattempt', count: count('retry'), alert: true },
    { href: '/learning?tab=upcoming', label: 'Upcoming', count: count('upcoming') },
    { href: '/learning?tab=certificates', label: 'Certificates', count: my.certificates.length },
    { href: '/learning?tab=history', label: 'History' },
    { href: '/learning?tab=library', label: 'Library', count: my.available.length },
  ];
  const empty = EMPTY[tab];
  const certs = my.certificates.filter((c) => !needle || c.courseTitle.toLowerCase().includes(needle));
  return (
    <div className="grid gap-5">
      {!learner && <Alert tone="warning">Your login is not linked to an employee record yet, so nothing can be assigned to you. Ask HR to link it.</Alert>}
      {tab === 'all' && <Hero my={my} name={name} />}
      <KpiRow tiles={[
        { key: 'assigned', label: 'Assigned', value: s.total, tone: 'violet', icon: 'graduation-cap', href: '/learning?tab=assigned' },
        { key: 'progress', label: 'In progress', value: s.inProgress, tone: 'blue', icon: 'clock', href: '/learning?tab=in_progress' },
        { key: 'done', label: 'Completed', value: s.completed, tone: 'green', icon: 'check', href: '/learning?tab=completed' },
        { key: 'pending', label: 'Assessments pending', value: s.pendingAssessments, tone: 'orange', icon: 'list-checks', href: '/learning?tab=pending', hint: s.overdue ? `${s.overdue} overdue` : undefined },
        { key: 'certificates', label: 'Certificates', value: s.certificates, tone: 'teal', icon: 'award', href: '/learning?tab=certificates', hint: s.averageScore !== null ? `Average score ${s.averageScore}%` : undefined },
      ]} />
      <SubNav label="My learning views" items={tabs} current={tab === 'all' ? '/learning' : `/learning?tab=${tab}`} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <span className="sr-only">Search learning</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search courses" className="max-w-72 pl-8" />
        </label>
        {tab !== 'certificates' && (
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="max-w-56">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c}>{c}</option>)}
          </Select>
        )}
      </div>
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      {tab === 'certificates' ? (
        certs.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{certs.map((c, n) => <CertificateCard key={c.id} c={c} n={n} />)}</div>
          : <EmptyState icon={<Award className="size-5" />} title={empty.title} description={empty.text} />
      ) : tab === 'history' ? (
        items.length ? <HistoryTable items={items} /> : <EmptyState icon={<History className="size-5" />} title={empty.title} />
      ) : tab === 'upcoming' ? (
        items.length ? <Upcoming items={items} /> : <EmptyState icon={<CalendarClock className="size-5" />} title={empty.title} />
      ) : tab === 'library' ? (
        my.available.filter(match).length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {my.available.filter(match).map((m, n) => (
              <Card key={m.id} className="ln-rise ln-card flex flex-col overflow-hidden" style={{ ['--i' as string]: n }} data-testid="library-item">
                <div className="ln-thumb overflow-hidden"><Cover fileId={m.coverFileId} title={m.title} className="rounded-none" /></div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex flex-wrap gap-1.5"><Badge>{m.category}</Badge><Badge tone="neutral">{difficultyLabel(m.difficulty)}</Badge></div>
                  <h3 className="text-[0.9375rem] font-semibold">{m.title}</h3>
                  {m.shortDescription && <p className="line-clamp-3 text-[0.8125rem] text-fg-muted">{m.shortDescription}</p>}
                  <p className="text-xs text-fg-muted">{creatorLabel(m.creator)}</p>
                  {minutesLabel(m.durationMinutes) && <p className="inline-flex items-center gap-1 text-xs text-fg-muted"><Clock className="size-3" aria-hidden />{minutesLabel(m.durationMinutes)}</p>}
                  {m.skills.length > 0 && <p className="text-xs text-fg-subtle">Skills: {m.skills.join(', ')}</p>}
                  <div className="mt-auto pt-2">
                    <Button size="sm" loading={pending} disabled={!learner} onClick={() => run(() => enrolModuleAction(m.id))}>Enrol</Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : <EmptyState icon={<BookOpen className="size-5" />} title={empty.title} description={empty.text} />
      ) : items.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{items.map((i, n) => <CourseCard key={i.id} item={i} n={n} />)}</div>
      ) : (
        <EmptyState icon={tab === 'pending' ? <Lock className="size-5" /> : <GraduationCap className="size-5" />} title={empty.title} description={empty.text}
          action={tab === 'all' && my.available.length ? <Link href="/learning?tab=library" className={buttonClass('secondary', 'sm')}>Open the learning library</Link> : undefined} />
      )}
    </div>
  );
}
