'use client';
import { CAREER_CALL_OUTCOMES, CAREER_INTERVIEW_TYPES } from '@crew/contracts';
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, Checkbox, Dialog, EmptyState, Field, Input, Select, Textarea } from '@crew/ui';
import {
  ArrowRightLeft, BadgeCheck, Briefcase, CalendarClock, CalendarPlus, CheckCircle2, Download, ExternalLink, FileText, Globe, History, Lock, Mail, MapPin, MessageSquareText,
  Phone, PhoneCall, Send, StickyNote, UserCog, Video, XCircle,
} from 'lucide-react';
import Link from '@/components/app-link';
import { useState } from 'react';
import { localInput, NoticeBar, toIso } from '../../../recruitment/crm/crm-ui';
import { useRunner } from '../../../recruitment/use-runner';
import {
  assignAction, callAction, completeFollowUpAction, emailAction, followUpAction, interviewAction, moveToCrmAction, noteAction, statusAction, updateInterviewAction,
} from '../../career-actions';
import { Tile3D } from '../../career-art';
import type { CareerContext, CareerProfile } from '../../career-types';
import { ago, CandidateFace, StageBadge, telOf, when } from '../../career-ui';

type DialogState =
  | { kind: 'call' } | { kind: 'email' } | { kind: 'status'; stage: string } | { kind: 'assign' } | { kind: 'interview' } | { kind: 'followUp' } | { kind: 'crm' }
  | { kind: 'reschedule'; id: string } | { kind: 'cancel'; id: string } | { kind: 'complete'; id: string }
  | null;

const TABS: [string, string][] = [['overview', 'Profile'], ['activity', 'Calls & email'], ['notes', 'Notes'], ['interviews', 'Interviews'], ['follow-ups', 'Follow-ups'], ['history', 'History']];
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const inHours = (h: number) => localInput(new Date(Date.now() + h * 3600000));
const OUTCOME_TONE: Record<string, 'success' | 'danger' | 'warning' | 'info' | 'neutral'> = {
  connected: 'success', interested: 'success', interview_discussion: 'info', call_back: 'warning', no_answer: 'neutral', busy: 'neutral', not_interested: 'danger', wrong_number: 'danger',
};
const HISTORY: Record<string, string> = {
  received: 'Application received from the website', resubmitted: 'Applied again on the website', status_changed: 'Status changed', assigned_hr: 'HR assigned', assigned_recruiter: 'Recruiter assigned',
  workspace_changed: 'Handed to another HR Workspace', note_added: 'Internal note added', comment_added: 'Recruitment comment added', call_logged: 'Call logged', email_sent: 'Email sent',
  follow_up_scheduled: 'Follow-up scheduled', follow_up_completed: 'Follow-up done', interview_scheduled: 'Interview scheduled', interview_rescheduled: 'Interview rescheduled',
  interview_cancelled: 'Interview cancelled', interview_completed: 'Interview completed', moved_to_crm: 'Moved to Candidate CRM', cv_stored: 'CV saved', document_stored: 'Document saved',
  photo_stored: 'Photo saved', website_synced: 'Status sent to the website', sync_failed: 'Website sync failed',
};

export function ProfileView({ ctx, p, tab }: { ctx: CareerContext; p: CareerProfile; tab: string }) {
  const { pending, notice, run } = useRunner();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState({ kind: 'internal' as 'internal' | 'comment', body: '' });
  const [current, setCurrent] = useState(TABS.some(([k]) => k === tab) ? tab : 'overview');
  const a = p.application;
  const id = a.id;
  const can = p.can;
  const f = (k: string) => form[k] ?? '';
  const setF = (k: string) => (e: { target: { value: string } }) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const open = (d: DialogState, initial: Record<string, string> = {}, initialFlags: Record<string, boolean> = {}) => { setForm(initial); setFlags(initialFlags); setDialog(d); };
  const close = () => setDialog(null);
  const done = () => close();
  const stageOf = (k: string) => ctx.stages.find((s) => s.key === k);
  const upcoming = p.interviews.filter((i) => i.status === 'scheduled');
  const openUps = p.followUps.filter((u) => u.status === 'pending' || u.status === 'rescheduled');
  const email = p.personal.find((x) => x.key === 'email')?.value ?? a.email;
  // The number with its country code, as SampCrew stored it (the profile shows what the candidate typed).
  const phone = a.phone ?? p.personal.find((x) => x.key === 'phone')?.value ?? null;
  const linkedin = p.personal.find((x) => x.key === 'linkedin')?.value;

  return (
    <div className="grid gap-6">
      <NoticeBar notice={notice} />

      {/* Header card */}
      <section className="ce-rise relative overflow-hidden rounded-2xl border border-border bg-gradient-to-r from-indigo-50 via-bg-elevated to-sky-50 p-5 dark:from-indigo-950/50 dark:to-sky-950/30" data-testid="career-profile-header">
        <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-indigo-400/20 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <CandidateFace id={id} name={a.name} hasPhoto={a.hasPhoto} size={64} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StageBadge label={a.stageLabel} kind={a.stageKind} />
                <Badge tone="neutral">{a.code}</Badge>
                {p.crm.inCrm && <Badge tone="success"><BadgeCheck className="size-3" /> In Candidate CRM{p.crm.candidateCode ? ` · ${p.crm.candidateCode}` : ''}</Badge>}
                {a.kind === 'enquiry' && <Badge tone="accent">Enquiry</Badge>}
              </div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-fg-muted">
                {a.position && <span className="inline-flex items-center gap-1"><Briefcase className="size-3.5" /> {a.position}{a.department ? ` · ${a.department}` : ''}</span>}
                {a.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {a.location}</span>}
                <span className="inline-flex items-center gap-1"><Globe className="size-3.5" /> Applied {ago(a.submittedAt)}</span>
                <span className="inline-flex items-center gap-1"><UserCog className="size-3.5" /> {a.recruiterName ?? a.hrName ?? 'Not assigned'} · {a.hrWorkspaceName}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {can.contact && phone && (
              <a href={telOf(phone)} onClick={() => open({ kind: 'call' }, { outcome: 'connected', calledAt: localInput(new Date()) })} className={buttonClass('primary', 'sm', 'bg-emerald-600 hover:bg-emerald-700')} data-testid="career-call">
                <Phone className="size-3.5" /> Call {phone}
              </a>
            )}
            {can.contact && <Button size="sm" variant="secondary" onClick={() => open({ kind: 'call' }, { outcome: 'connected', calledAt: localInput(new Date()) })}><PhoneCall className="size-3.5" /> Log a call</Button>}
            {can.contact && email && <Button size="sm" variant="secondary" onClick={() => open({ kind: 'email' }, { subject: `Your application${a.position ? ` for ${a.position}` : ''}` })}><Mail className="size-3.5" /> Email</Button>}
            {can.interviews && <Button size="sm" variant="secondary" onClick={() => open({ kind: 'interview' }, { type: 'video', startsAt: inHours(24), durationMinutes: '45' })}><CalendarPlus className="size-3.5" /> Schedule interview</Button>}
            {can.crm && !p.crm.inCrm && <Button size="sm" onClick={() => open({ kind: 'crm' })} data-testid="career-move-crm"><ArrowRightLeft className="size-3.5" /> Move to Candidate CRM</Button>}
            {p.crm.inCrm && <Link href={`/recruitment/crm/candidates/${a.candidateId}`} className={buttonClass('secondary', 'sm')}><ExternalLink className="size-3.5" /> Open in CRM</Link>}
          </div>
        </div>
        {can.manage && (
          <div className="relative mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
            <span className="text-xs font-medium text-fg-muted">Move to</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Change status">
              {ctx.stages.filter((s) => s.active).map((s) => (
                <button key={s.key} type="button" disabled={pending || s.key === a.stage} onClick={() => open({ kind: 'status', stage: s.key })}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${s.key === a.stage ? 'border-accent bg-accent text-accent-fg' : 'border-border bg-bg hover:border-accent hover:text-accent'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => open({ kind: 'assign' }, { hr: a.hrMembershipId ?? '', recruiter: a.recruiterMembershipId ?? '', workspace: a.hrWorkspaceId ?? '' })}><UserCog className="size-3.5" /> Assign</Button>
          </div>
        )}
      </section>

      <nav aria-label="Application sections" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex w-max min-w-full gap-1 rounded-xl border border-border bg-bg-elevated p-1">
          {TABS.map(([k, label]) => {
            const count = k === 'activity' ? p.calls.length + p.emails.length : k === 'notes' ? p.notes.length : k === 'interviews' ? upcoming.length : k === 'follow-ups' ? openUps.length : 0;
            return (
              <li key={k}>
                <button type="button" onClick={() => setCurrent(k)} aria-current={current === k ? 'page' : undefined}
                  className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium ${current === k ? 'bg-accent text-accent-fg' : 'text-fg-muted hover:bg-bg-subtle hover:text-fg'}`}>
                  {label}{count ? <span className={`rounded-full px-1.5 text-xs ${current === k ? 'bg-white/20' : 'bg-bg-subtle'}`}>{count}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {current === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
          <div className="grid content-start gap-6">
            <Card>
              <CardHeader title="Personal information" description="Exactly what the candidate entered on the website." />
              <CardBody>
                <dl className="grid gap-3 sm:grid-cols-2">
                  {p.personal.map((x) => (
                    <div key={x.key} className="min-w-0">
                      <dt className="text-xs text-fg-subtle">{x.label}</dt>
                      <dd className="break-words text-[0.8125rem] text-fg">
                        {x.key === 'email' && can.contact ? <a className="text-accent hover:underline" href={`mailto:${x.value}`}>{x.value}</a>
                          : x.key === 'phone' && can.contact ? <a className="text-accent hover:underline" href={telOf(phone ?? x.value)}>{x.value}</a>
                            : x.key === 'linkedin' || x.key === 'portfolio' ? <a className="text-accent hover:underline" href={/^https?:/.test(x.value) ? x.value : `https://${x.value}`} target="_blank" rel="noreferrer noopener">{x.value}</a>
                              : x.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Application information" description={a.websiteName ? `Sent by ${a.websiteName}${a.externalId ? ` (website ID ${a.externalId})` : ''}.` : 'From the website.'} />
              <CardBody>
                <dl className="grid gap-3">
                  <div><dt className="text-xs text-fg-subtle">Application ID</dt><dd className="text-[0.8125rem] font-medium">{a.code}</dd></div>
                  <div><dt className="text-xs text-fg-subtle">Submitted</dt><dd className="text-[0.8125rem]">{when(a.submittedAt)}</dd></div>
                  {p.applicationInfo.map((x) => (
                    <div key={x.key}><dt className="text-xs text-fg-subtle">{x.label}</dt><dd className="whitespace-pre-wrap text-[0.8125rem]">{x.value}</dd></div>
                  ))}
                  {p.extra.map((x) => (
                    <div key={x.key}><dt className="text-xs text-fg-subtle">{x.label}</dt><dd className="whitespace-pre-wrap text-[0.8125rem]">{x.value}</dd></div>
                  ))}
                  {a.websiteStage && <div><dt className="text-xs text-fg-subtle">Status on the website</dt><dd className="text-[0.8125rem]">{a.websiteStage}{a.websiteSyncedAt ? ` · sent ${ago(a.websiteSyncedAt)}` : ''}</dd></div>}
                </dl>
                {linkedin && <a href={/^https?:/.test(linkedin) ? linkedin : `https://${linkedin}`} target="_blank" rel="noreferrer noopener" className={buttonClass('secondary', 'sm', 'mt-4')}><ExternalLink className="size-3.5" /> LinkedIn profile</a>}
              </CardBody>
            </Card>
            {p.otherApplications.length > 0 && (
              <Card>
                <CardHeader title="Other applications by this candidate" />
                <ul className="divide-y divide-border">
                  {p.otherApplications.map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 px-5 py-3 text-[0.8125rem]">
                      <Link href={`/career-enquiry/applications/${o.id}`} className="font-medium text-accent hover:underline">{o.position ?? 'Career enquiry'} · {o.code}</Link>
                      <StageBadge label={o.stageLabel} kind={o.stageKind} />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
          <Card className="overflow-hidden">
            <CardHeader title="CV" description={p.cv ? `${p.cv.fileName} · ${size(p.cv.size)}` : undefined}
              action={p.cv ? (
                <span className="flex gap-2">
                  {p.cv.previewable && <a href={`/career-files/${id}/${p.cv.id}?inline=1`} target="_blank" rel="noopener" className={buttonClass('ghost', 'sm')}><ExternalLink className="size-3.5" /> Open</a>}
                  <a href={`/career-files/${id}/${p.cv.id}`} className={buttonClass('secondary', 'sm')} data-testid="career-cv-download"><Download className="size-3.5" /> Download</a>
                </span>
              ) : undefined} />
            {p.cv ? (
              p.cv.previewable ? (
                <iframe src={`/career-files/${id}/${p.cv.id}?inline=1`} title={`CV of ${a.name}`} className="h-[38rem] w-full border-0 bg-bg-subtle" data-testid="career-cv-preview" />
              ) : (
                <CardBody className="flex items-center gap-3 text-[0.8125rem]"><Tile3D tone="indigo"><FileText /></Tile3D> This file type cannot be shown in the browser. Download it to read it.</CardBody>
              )
            ) : (
              <EmptyState icon={<FileText className="size-5" />} title={!can.cv ? 'CV access not given' : p.cvState === 'pending' ? 'Fetching the CV from the website…' : p.cvState === 'failed' ? 'The CV could not be fetched' : 'No CV was attached'}
                description={!can.cv ? 'Your Super Workspace has not given your HR Workspace “Preview and download CVs”.' : p.cvState === 'failed' ? 'SampCrew tried several times. Retry from Settings > Career Integration > Sync log.' : undefined} />
            )}
            {p.documents.length > 0 && (
              <ul className="divide-y divide-border border-t border-border">
                {p.documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between px-5 py-2 text-[0.8125rem]">
                    <span className="flex items-center gap-2"><FileText className="size-4 text-fg-subtle" /> {d.fileName} <span className="text-xs text-fg-subtle">{size(d.size)}</span></span>
                    <a href={`/career-files/${id}/${d.id}`} className="text-accent hover:underline">Download</a>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {current === 'activity' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Call log" description="Every call with its outcome." action={can.contact ? <Button size="sm" variant="secondary" onClick={() => open({ kind: 'call' }, { outcome: 'connected', calledAt: localInput(new Date()) })}><PhoneCall className="size-3.5" /> Log a call</Button> : undefined} />
            {p.calls.length === 0 ? <EmptyState icon={<PhoneCall className="size-5" />} title="No calls yet" description="Use Call to ring the candidate from your phone or laptop, then log what happened." /> : (
              <ul className="divide-y divide-border" data-testid="career-calls">
                {p.calls.map((c) => (
                  <li key={c.id} className="px-5 py-3 text-[0.8125rem]">
                    <div className="flex items-center justify-between gap-2"><Badge tone={OUTCOME_TONE[c.outcome] ?? 'neutral'}>{c.outcomeLabel}</Badge><span className="text-xs text-fg-subtle">{when(c.at)}</span></div>
                    {c.notes && <p className="mt-1 whitespace-pre-wrap">{c.notes}</p>}
                    <p className="mt-1 text-xs text-fg-muted">{c.by ?? 'Someone'}{c.durationMinutes != null ? ` · ${c.durationMinutes} min` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Emails" description="Sent to the candidate from SampCrew." action={can.contact && email ? <Button size="sm" variant="secondary" onClick={() => open({ kind: 'email' }, { subject: `Your application${a.position ? ` for ${a.position}` : ''}` })}><Send className="size-3.5" /> New email</Button> : undefined} />
            {p.emails.length === 0 ? <EmptyState icon={<Mail className="size-5" />} title="No emails yet" /> : (
              <ul className="divide-y divide-border">
                {p.emails.map((e) => <li key={e.id} className="px-5 py-3 text-[0.8125rem]"><span className="font-medium">{e.subject}</span><span className="block text-xs text-fg-muted">{e.by ?? 'Someone'} · {when(e.at)}</span></li>)}
              </ul>
            )}
          </Card>
        </div>
      )}

      {current === 'notes' && (
        <Card>
          <CardHeader title="Notes and comments" description="Internal notes stay with the people who handle this application. Recruitment comments also go to the Candidate CRM." />
          {can.manage && (
            <CardBody className="grid gap-2 border-b border-border">
              <div className="flex gap-1.5" role="radiogroup" aria-label="Kind of note">
                {(['internal', 'comment'] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={note.kind === k} onClick={() => setNote((n) => ({ ...n, kind: k }))}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium ${note.kind === k ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted'}`}>
                    {k === 'internal' ? <><Lock className="size-3" /> Internal note</> : <><MessageSquareText className="size-3" /> Recruitment comment</>}
                  </button>
                ))}
              </div>
              <Textarea aria-label="Note" rows={3} value={note.body} onChange={(e) => setNote((n) => ({ ...n, body: e.target.value }))} placeholder={note.kind === 'internal' ? 'Only for the team' : 'How the candidate did, what to do next'} />
              <div><Button size="sm" disabled={!note.body.trim() || pending} onClick={() => run(() => noteAction(id, note.kind, note.body), () => setNote((n) => ({ ...n, body: '' })))}>Add</Button></div>
            </CardBody>
          )}
          {p.notes.length === 0 ? <EmptyState icon={<StickyNote className="size-5" />} title="No notes yet" /> : (
            <ul className="divide-y divide-border">
              {p.notes.map((n) => (
                <li key={n.id} className="px-5 py-3 text-[0.8125rem]">
                  <div className="flex items-center gap-2">{n.kind === 'internal' ? <Badge tone="neutral"><Lock className="size-3" /> Internal</Badge> : <Badge tone="accent">Comment</Badge>}{n.inCrm && <Badge tone="success">In CRM</Badge>}<span className="ml-auto text-xs text-fg-subtle">{n.by ?? 'Someone'} · {when(n.at)}</span></div>
                  <p className="mt-1 whitespace-pre-wrap">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {current === 'interviews' && (
        <Card>
          <CardHeader title="Interviews" description="Telephonic, video or in person. The interviewer and the assigned HR and recruiter are reminded an hour before." action={can.interviews ? <Button size="sm" onClick={() => open({ kind: 'interview' }, { type: 'video', startsAt: inHours(24), durationMinutes: '45' })}><CalendarPlus className="size-3.5" /> Schedule</Button> : undefined} />
          {p.interviews.length === 0 ? <EmptyState icon={<CalendarClock className="size-5" />} title="No interviews yet" /> : (
            <ul className="divide-y divide-border" data-testid="career-interviews">
              {p.interviews.map((i) => (
                <li key={i.id} className="flex flex-col gap-2 px-5 py-3 text-[0.8125rem] sm:flex-row sm:items-center">
                  <Tile3D tone={i.status === 'scheduled' ? 'teal' : i.status === 'completed' ? 'emerald' : 'slate'}>{i.type === 'video' ? <Video /> : i.type === 'telephonic' ? <Phone /> : <MapPin />}</Tile3D>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{i.typeLabel} · {when(i.startsAt)} <span className="font-normal text-fg-subtle">({i.durationMinutes} min)</span></span>
                    <span className="block text-xs text-fg-muted">
                      {i.interviewer ? `With ${i.interviewer}` : 'No interviewer chosen'}{i.location ? ` · ${i.location}` : ''}{i.rescheduled ? ` · rescheduled ${i.rescheduled}×` : ''}
                      {i.status === 'cancelled' && i.cancelReason ? ` · cancelled: ${i.cancelReason}` : ''}
                    </span>
                    {i.feedback && <span className="mt-1 block whitespace-pre-wrap text-xs">Feedback: {i.feedback}</span>}
                    {i.meetingLink && <a href={i.meetingLink} target="_blank" rel="noreferrer noopener" className="mt-1 inline-flex items-center gap-1 text-xs text-accent hover:underline"><Video className="size-3" /> {i.meetingLink}</a>}
                  </span>
                  <Badge tone={i.status === 'scheduled' ? 'info' : i.status === 'completed' ? 'success' : 'neutral'}>{i.status === 'scheduled' ? 'Scheduled' : i.status === 'completed' ? 'Completed' : 'Cancelled'}</Badge>
                  {can.interviews && i.status === 'scheduled' && (
                    <span className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'complete', id: i.id })}><CheckCircle2 className="size-3.5" /> Done</Button>
                      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'reschedule', id: i.id }, { startsAt: localInput(i.startsAt) })}><CalendarClock className="size-3.5" /> Reschedule</Button>
                      <Button size="sm" variant="ghost" onClick={() => open({ kind: 'cancel', id: i.id })}><XCircle className="size-3.5" /> Cancel</Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {current === 'follow-ups' && (
        <Card>
          <CardHeader title="Follow-ups" description="Reminders to call back or check in. They appear in the bell when due." action={can.contact ? <Button size="sm" onClick={() => open({ kind: 'followUp' }, { dueAt: inHours(24) })}><CalendarPlus className="size-3.5" /> Add follow-up</Button> : undefined} />
          {p.followUps.length === 0 ? <EmptyState icon={<CalendarClock className="size-5" />} title="No follow-ups" /> : (
            <ul className="divide-y divide-border">
              {p.followUps.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-5 py-3 text-[0.8125rem]">
                  <span className="min-w-0 flex-1">
                    <span className={`block font-medium ${u.overdue ? 'text-danger' : ''}`}>{u.overdue ? 'Overdue · ' : ''}{when(u.dueAt)}</span>
                    <span className="block text-xs text-fg-muted">{u.note ?? 'Follow up'} · {u.assignee ?? 'Unassigned'}</span>
                  </span>
                  {u.status === 'completed' ? <Badge tone="success">Done</Badge> : u.status === 'pending' || u.status === 'rescheduled' ? (
                    can.contact ? <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => completeFollowUpAction(id, u.id))}>Mark done</Button> : <Badge tone="warning">Open</Badge>
                  ) : <Badge tone="neutral">{u.status}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {current === 'history' && (
        <Card>
          <CardHeader title="History" description="Everything that happened to this application, newest first." />
          <ol className="relative grid gap-0 px-5 py-4" data-testid="career-history">
            {p.history.map((h) => (
              <li key={h.id} className="relative border-l-2 border-border pb-4 pl-5 last:pb-0">
                <span className="absolute -left-[7px] top-1 size-3 rounded-full border-2 border-bg bg-accent" aria-hidden />
                <p className="text-[0.8125rem] font-medium">{HISTORY[h.kind] ?? h.kind.replace(/_/g, ' ')}{h.from || h.to ? <span className="font-normal text-fg-muted">: {h.from ? `${h.from} → ` : ''}{h.to}</span> : null}</p>
                {h.comment && <p className="mt-0.5 whitespace-pre-wrap text-xs">“{h.comment}”</p>}
                {h.kind === 'call_logged' && typeof h.detail.outcomeLabel === 'string' && <p className="text-xs text-fg-muted">{h.detail.outcomeLabel}</p>}
                {h.kind === 'sync_failed' && typeof h.detail.error === 'string' && <p className="text-xs text-danger">{h.detail.error}</p>}
                <p className="text-xs text-fg-subtle"><History className="mr-1 inline size-3" />{h.by} · {when(h.at)}</p>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {/* Dialogs ------------------------------------------------------------------------------------------- */}
      <Dialog open={dialog?.kind === 'call'} onClose={close} title="Log a call" description={phone ? `With ${a.name} on ${phone}` : undefined}
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} data-testid="career-call-save" onClick={() => run(() => callAction(id, {
          outcome: f('outcome'), calledAt: toIso(f('calledAt')) ?? undefined, durationMinutes: f('duration') ? Number(f('duration')) : null, notes: f('notes') || null,
          nextFollowUpAt: toIso(f('next')), followUpNote: f('followUpNote') || null, stage: f('stage') || null,
        }), done)}>Save call</Button></>}>
        <div className="grid gap-3">
          <Field label="Outcome">
            {() => (<div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="radiogroup" aria-label="Outcome">
              {CAREER_CALL_OUTCOMES.map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={f('outcome') === k} onClick={() => setForm((x) => ({ ...x, outcome: k }))}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${f('outcome') === k ? 'border-accent bg-accent-subtle text-accent' : 'border-border hover:border-accent'}`}>{label}</button>
              ))}
            </div>)}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="When">{(p) => <Input {...p} type="datetime-local" value={f('calledAt')} onChange={setF('calledAt')} />}</Field>
            <Field label="Duration (minutes)">{(p) => <Input {...p} type="number" min={0} max={600} value={f('duration')} onChange={setF('duration')} />}</Field>
          </div>
          <Field label="Notes">{(p) => <Textarea {...p} rows={3} value={f('notes')} onChange={setF('notes')} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Next follow-up" hint="A reminder in the bell when it is due">{(p) => <Input {...p} type="datetime-local" value={f('next')} onChange={setF('next')} />}</Field>
            <Field label="Follow-up note">{(p) => <Input {...p} value={f('followUpNote')} onChange={setF('followUpNote')} placeholder="Call back after 6 pm" />}</Field>
          </div>
          {can.manage && (
            <Field label="Move to stage (optional)">
              {(p) => <Select {...p} value={f('stage')} onChange={setF('stage')}><option value="">Keep {a.stageLabel}</option>{ctx.stages.filter((s) => s.active && s.key !== a.stage).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>}
            </Field>
          )}
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'email'} onClose={close} title="Email the candidate" description={email ? `To ${email}` : undefined} size="lg"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} disabled={!f('subject').trim() || !f('body').trim()} onClick={() => run(() => emailAction(id, f('subject'), f('body')), done)}><Send className="size-3.5" /> Send</Button></>}>
        <div className="grid gap-3">
          <Field label="Subject">{(p) => <Input {...p} value={f('subject')} onChange={setF('subject')} />}</Field>
          <Field label="Message">{(p) => <Textarea {...p} rows={8} value={f('body')} onChange={setF('body')} placeholder={`Dear ${a.name.split(' ')[0] ?? ''},`} />}</Field>
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'status'} onClose={close} title={`Move to ${dialog?.kind === 'status' ? stageOf(dialog.stage)?.label ?? '' : ''}`} description="The history keeps who moved it and why. The website is told the new status."
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} data-testid="career-status-save" onClick={() => dialog?.kind === 'status' && run(() => statusAction(id, dialog.stage, f('comment')), done)}>Move</Button></>}>
        <Field label="Comment (optional)">{(p) => <Textarea {...p} rows={3} value={f('comment')} onChange={setF('comment')} />}</Field>
      </Dialog>

      <Dialog open={dialog?.kind === 'assign'} onClose={close} title="Assign"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} onClick={() => run(() => assignAction(id, {
          hrMembershipId: f('hr') || null, recruiterMembershipId: f('recruiter') || null, ...(can.assignWorkspace ? { hrWorkspaceId: f('workspace') || null } : {}),
        }), done)}>Save</Button></>}>
        <div className="grid gap-3">
          {can.assignWorkspace && (
            <Field label="HR Workspace" hint="Only this HR Workspace (and Super Workspace) will see the application">
              {(p) => <Select {...p} value={f('workspace')} onChange={setF('workspace')}><option value="">Company-wide HR team</option>{ctx.hrWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}
            </Field>
          )}
          <Field label="HR">{(p) => <Select {...p} value={f('hr')} onChange={setF('hr')}><option value="">Nobody</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
          <Field label="Recruiter">{(p) => <Select {...p} value={f('recruiter')} onChange={setF('recruiter')}><option value="">Nobody</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'interview'} onClose={close} title="Schedule an interview" size="lg"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} data-testid="career-interview-save" onClick={() => run(() => interviewAction(id, {
          type: f('type'), startsAt: toIso(f('startsAt')), durationMinutes: Number(f('durationMinutes') || 45), interviewerMembershipId: f('interviewer') || null,
          interviewerName: f('interviewerName') || null, meetingLink: f('meetingLink') || null, location: f('location') || null, notes: f('notes') || null, notifyCandidate: !!flags.notify,
        }), done)}>Schedule</Button></>}>
        <div className="grid gap-3">
          <Field label="Type">
            {() => (<div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Interview type">
              {CAREER_INTERVIEW_TYPES.map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={f('type') === k} onClick={() => setForm((x) => ({ ...x, type: k }))}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-medium ${f('type') === k ? 'border-accent bg-accent-subtle text-accent' : 'border-border hover:border-accent'}`}>
                  {k === 'video' ? <Video className="size-3.5" /> : k === 'telephonic' ? <Phone className="size-3.5" /> : <MapPin className="size-3.5" />} {label}
                </button>
              ))}
            </div>)}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date and time">{(p) => <Input {...p} type="datetime-local" value={f('startsAt')} onChange={setF('startsAt')} />}</Field>
            <Field label="Duration (minutes)">{(p) => <Input {...p} type="number" min={10} max={480} value={f('durationMinutes')} onChange={setF('durationMinutes')} />}</Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Interviewer">{(p) => <Select {...p} value={f('interviewer')} onChange={setF('interviewer')}><option value="">Someone outside SampCrew</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
            {!f('interviewer') && <Field label="Interviewer name">{(p) => <Input {...p} value={f('interviewerName')} onChange={setF('interviewerName')} />}</Field>}
          </div>
          {f('type') === 'video' && <Field label="Meeting link">{(p) => <Input {...p} type="url" value={f('meetingLink')} onChange={setF('meetingLink')} placeholder="https://meet.google.com/…" />}</Field>}
          {f('type') === 'in_person' && <Field label="Location">{(p) => <Input {...p} value={f('location')} onChange={setF('location')} />}</Field>}
          <Field label="Notes for the interviewer">{(p) => <Textarea {...p} rows={2} value={f('notes')} onChange={setF('notes')} />}</Field>
          {email && <Checkbox label={`Email the details to ${email}`} checked={!!flags.notify} onChange={(e) => setFlags((x) => ({ ...x, notify: e.target.checked }))} />}
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'reschedule'} onClose={close} title="Reschedule the interview"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} onClick={() => dialog?.kind === 'reschedule' && run(() => updateInterviewAction(id, dialog.id, { action: 'reschedule', startsAt: toIso(f('startsAt')), reason: f('reason') || null, notifyCandidate: !!flags.notify }), done)}>Reschedule</Button></>}>
        <div className="grid gap-3">
          <Field label="New date and time">{(p) => <Input {...p} type="datetime-local" value={f('startsAt')} onChange={setF('startsAt')} />}</Field>
          <Field label="Reason">{(p) => <Input {...p} value={f('reason')} onChange={setF('reason')} />}</Field>
          {email && <Checkbox label="Tell the candidate by email" checked={!!flags.notify} onChange={(e) => setFlags((x) => ({ ...x, notify: e.target.checked }))} />}
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'cancel'} onClose={close} title="Cancel the interview"
        footer={<><Button variant="ghost" onClick={close}>Keep it</Button><Button variant="danger" loading={pending} onClick={() => dialog?.kind === 'cancel' && run(() => updateInterviewAction(id, dialog.id, { action: 'cancel', reason: f('reason') || null, notifyCandidate: !!flags.notify }), done)}>Cancel interview</Button></>}>
        <div className="grid gap-3">
          <Field label="Reason">{(p) => <Input {...p} value={f('reason')} onChange={setF('reason')} />}</Field>
          {email && <Checkbox label="Tell the candidate by email" checked={!!flags.notify} onChange={(e) => setFlags((x) => ({ ...x, notify: e.target.checked }))} />}
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'complete'} onClose={close} title="Interview done"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} onClick={() => dialog?.kind === 'complete' && run(() => updateInterviewAction(id, dialog.id, { action: 'complete', feedback: f('feedback') || null }), done)}>Save</Button></>}>
        <Field label="Feedback">{(p) => <Textarea {...p} rows={4} value={f('feedback')} onChange={setF('feedback')} />}</Field>
      </Dialog>

      <Dialog open={dialog?.kind === 'followUp'} onClose={close} title="Add a follow-up"
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} onClick={() => run(() => followUpAction(id, { dueAt: toIso(f('dueAt')), note: f('note') || null, assignedMembershipId: f('who') || null }), done)}>Add</Button></>}>
        <div className="grid gap-3">
          <Field label="When">{(p) => <Input {...p} type="datetime-local" value={f('dueAt')} onChange={setF('dueAt')} />}</Field>
          <Field label="What to do">{(p) => <Input {...p} value={f('note')} onChange={setF('note')} />}</Field>
          <Field label="Who" hint="Leave empty for yourself">{(p) => <Select {...p} value={f('who')} onChange={setF('who')}><option value="">Me</option>{ctx.assignees.map((m) => <option key={m.membershipId} value={m.membershipId}>{m.name}</option>)}</Select>}</Field>
        </div>
      </Dialog>

      <Dialog open={dialog?.kind === 'crm'} onClose={close} title="Move to Candidate CRM" description="The candidate becomes part of your Candidate CRM. Nothing is copied twice."
        footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button loading={pending} data-testid="career-move-crm-confirm" onClick={() => run(() => moveToCrmAction(id), done)}><ArrowRightLeft className="size-3.5" /> Move</Button></>}>
        <ul className="grid gap-2 text-[0.8125rem]">
          <li className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-success" /> The same candidate record, with Application ID {a.code} kept on it.</li>
          <li className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-success" /> The CV, calls, follow-ups and history come along.</li>
          <li className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-success" /> Recruitment comments become CRM remarks; internal notes become private remarks.</li>
          <li className="flex gap-2"><CheckCircle2 className="size-4 shrink-0 text-success" /> If this person is already in the CRM, the application is linked to that record instead.</li>
        </ul>
      </Dialog>
    </div>
  );
}
