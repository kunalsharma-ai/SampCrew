'use client';
import { BLOCK_LABEL } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, Field, Input, Textarea, buttonClass, cn } from '@crew/ui';
import { Award, CalendarClock, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Download, ExternalLink, FileText, Lightbulb, Lock, MessageSquareText, NotebookPen, Paperclip, ShieldCheck, Sparkles, Target, Trophy, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { RichTextView } from '@/components/rich-text';
import { progressAction, submitAssignmentAction } from '../../actions';
import { Confetti, creatorLabel, dateLabel, DueLabel, KIND_ICON, minutesLabel, ProgressRing, StageBadge, SubmissionBadge } from '../../labels';
import type { PlayerBlock, PlayerView } from '../../types';
import { UploadButton, type UploadedFile } from '../../upload';
import { QuizRunner } from './attempt';
import { ConfirmWatched, EmbedMedia, FileMedia, LinkMedia, type Report } from './media';

const fileUrl = (id: string) => `/learning-files/${id}`;
const OPEN_STATUSES = ['not_started', 'in_progress', 'overdue'];

function Content({ block, report, open }: { block: PlayerBlock; report: Report; open: boolean }) {
  const src = block.source?.type === 'upload' ? fileUrl(block.source.fileId) : block.source?.type === 'url' ? block.source.url : null;
  switch (block.kind) {
    case 'text':
      return (
        <div className="grid gap-3">
          <RichTextView html={block.body ?? ''} className="text-[0.9375rem] leading-relaxed" />
          {!!block.attachmentFileIds?.length && (
            <ul className="flex flex-wrap gap-2">{block.attachmentFileIds.map((f, i) => <li key={f}><a className={buttonClass('secondary', 'sm')} href={fileUrl(f)} target="_blank" rel="noreferrer"><Paperclip className="size-4" aria-hidden />Attachment {i + 1}</a></li>)}</ul>
          )}
        </div>
      );
    case 'video':
    case 'audio':
      if (block.embed) return <EmbedMedia block={block} report={report} open={open} />;
      if (block.tracking === 'confirm' && src) return <LinkMedia block={block} url={src} report={report} open={open} />;
      return src ? <FileMedia block={block} src={src} report={report} open={open} /> : null;
    case 'document':
    case 'presentation': {
      if (!src) return null;
      const pdf = block.source?.type === 'upload' ? true : /\.pdf($|\?)/i.test(src);
      return (
        <div className="grid gap-2">
          {block.source?.type === 'upload' && pdf && <iframe title={block.title} src={src} className="h-[70vh] w-full rounded-xl border border-border bg-white" />}
          <a href={src} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm', 'w-fit')} onClick={() => void report(block, { action: 'open', seconds: 0 })}>
            <FileText className="size-4" aria-hidden />Open {block.kind === 'presentation' ? 'the presentation' : 'the document'} in a new tab
          </a>
        </div>
      );
    }
    case 'image':
      return src ? <figure className="m-0 grid gap-2"><img src={src} alt={block.caption || block.title} className="max-h-[70vh] w-full rounded-xl object-contain" />{block.caption && <figcaption className="text-xs text-fg-muted">{block.caption}</figcaption>}</figure> : null;
    case 'external':
      return (
        <a href={block.url} target="_blank" rel="noreferrer noopener" className={buttonClass('primary', 'sm', 'w-fit')} onClick={() => void report(block, { action: 'open', seconds: 0 })}>
          <ExternalLink className="size-4" aria-hidden />Open the resource
        </a>
      );
    default:
      return null;
  }
}

function AssignmentPanel({ enrolmentId, block, open, locked, onView }: { enrolmentId: string; block: PlayerBlock; open: boolean; locked: boolean; onView: (v: PlayerView) => void }) {
  const s = block.settings ?? {};
  const types = s.submissionTypes ?? ['text'];
  const subs = block.submissions ?? [];
  const last = subs.at(-1);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const notYet = s.startOn && s.startOn > new Date().toISOString().slice(0, 10);
  const canSubmit = open && !locked && !notYet && (!last || last.status === 'resubmit');
  return (
    <div className="grid gap-4">
      <p className="whitespace-pre-line text-sm leading-relaxed">{s.instructions}</p>
      <dl className="grid grid-cols-2 gap-3 text-[0.8125rem] sm:grid-cols-4">
        {s.startOn && <div><dt className="text-xs text-fg-subtle">Opens</dt><dd className="font-medium">{dateLabel(s.startOn)}</dd></div>}
        {s.dueOn && <div><dt className="text-xs text-fg-subtle">Due</dt><dd className="font-medium">{dateLabel(s.dueOn)}</dd></div>}
        <div><dt className="text-xs text-fg-subtle">{s.gradingMethod === 'pass_fail' ? 'Grading' : 'Maximum score'}</dt><dd className="font-medium">{s.gradingMethod === 'pass_fail' ? 'Pass or fail' : s.maxScore}</dd></div>
        {s.gradingMethod !== 'pass_fail' && <div><dt className="text-xs text-fg-subtle">Passing score</dt><dd className="font-medium">{s.passScore}</dd></div>}
      </dl>
      {!!s.referenceFileIds?.length && (
        <div className="flex flex-wrap gap-2">{s.referenceFileIds.map((f, i) => <a key={f} className={buttonClass('secondary', 'sm')} href={fileUrl(f)} target="_blank" rel="noreferrer"><Paperclip className="size-4" aria-hidden />Reference material {i + 1}</a>)}</div>
      )}
      {subs.length > 0 && (
        <ol className="grid gap-2" aria-label="Your submissions">
          {subs.map((x, i) => (
            <li key={x.id} className="grid gap-1 rounded-lg border border-border p-3 text-[0.8125rem]" data-testid="my-submission">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Submission {i + 1}</span><SubmissionBadge status={x.status} /><span className="text-xs text-fg-subtle">{dateLabel(x.submittedAt)}</span>{x.score !== null && <Badge tone="neutral">Score {x.score}{s.maxScore ? `/${s.maxScore}` : ''}</Badge>}</div>
              {x.text && <p className="whitespace-pre-line text-fg-muted">{x.text}</p>}
              {x.link && <a className="text-accent underline" href={x.link} target="_blank" rel="noreferrer noopener">{x.link}</a>}
              {x.fileIds.map((f, k) => <a key={f} className="text-accent underline" href={fileUrl(f)} target="_blank" rel="noreferrer">File {k + 1}</a>)}
              {x.feedback && <p className="rounded-md bg-bg-subtle p-2"><span className="font-medium">Feedback{x.reviewer ? ` from ${x.reviewer}` : ''}:</span> {x.feedback}</p>}
            </li>
          ))}
        </ol>
      )}
      {locked && (
        <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-bg-subtle p-4 text-sm" data-testid="assessment-locked">
          <Lock className="mt-0.5 size-5 shrink-0 text-fg-muted" aria-hidden />
          <span><span className="font-medium">Finish the learning first.</span> This assignment opens when every required learning item is done.</span>
        </div>
      )}
      {notYet && <Alert tone="info">This assignment opens on {dateLabel(s.startOn)}.</Alert>}
      {canSubmit && (
        <div className="grid gap-3 rounded-lg border border-border p-4" data-testid="assignment-form">
          <h4 className="text-sm font-semibold">{last?.status === 'resubmit' ? 'Submit again' : 'Your submission'}</h4>
          {types.includes('text') && <Field label="Written response">{(p) => <Textarea {...p} rows={6} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} />}</Field>}
          {types.includes('link') && <Field label="Link" hint="An https:// link, for example to a shared document">{(p) => <Input {...p} type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />}</Field>}
          {types.includes('file') && (
            <div className="grid gap-2">
              <span className="text-[0.8125rem] font-medium">Files</span>
              <ul className="flex flex-wrap gap-2">{files.map((f) => <li key={f.id}><Badge>{f.name}<button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x.id !== f.id))}><X className="size-3" /></button></Badge></li>)}</ul>
              {files.length < 5 && <UploadButton purpose="submission" label="Attach a file" accept="application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,image/png,image/jpeg,image/webp,video/mp4" onUploaded={(f) => setFiles([...files, f])} testId="submission-file" />}
            </div>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <Button className="w-fit" loading={pending} data-testid="submit-assignment" disabled={!text.trim() && !link.trim() && !files.length} onClick={() => start(async () => {
            setError(null);
            const r = await submitAssignmentAction(enrolmentId, block.id, { text: text.trim(), link: link.trim() || null, fileIds: files.map((f) => f.id) });
            if (!r.ok) { setError(r.message); return; }
            setText(''); setLink(''); setFiles([]);
            onView(r.data!);
          })}>Submit for review</Button>
        </div>
      )}
    </div>
  );
}

/** The top of the course: picture, stage, progress ring, deadline, who made it, objectives and the source. */
function CourseHeader({ view }: { view: PlayerView }) {
  const [more, setMore] = useState(false);
  return (
    <section className="ln-rise grid gap-4 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-accent/15 via-bg-elevated to-bg-elevated p-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center" aria-label="About this course">
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StageBadge stage={view.stage} />
          <span className="text-xs font-medium text-accent">{view.subject}</span>
          {view.priority === 'high' || view.priority === 'urgent' ? <Badge tone={view.priority === 'urgent' ? 'danger' : 'warning'}>{view.priority === 'urgent' ? 'Urgent' : 'Important'}</Badge> : null}
          {view.certificate && <Badge tone="warning"><Award className="size-3" aria-hidden />Certificate on passing</Badge>}
        </div>
        {view.description && <p className="line-clamp-3 text-sm text-fg-muted">{view.description}</p>}
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
          <span>{creatorLabel(view.creator)}</span>
          {view.assignedBy && <span>Assigned by {view.assignedBy}{view.assignedOn ? ` on ${dateLabel(view.assignedOn)}` : ''}</span>}
          {minutesLabel(view.durationMinutes) && <span>{minutesLabel(view.durationMinutes)}</span>}
          <span>Time spent {minutesLabel(view.timeSpentMinutes) ?? 'under a minute'}</span>
          <DueLabel dueOn={view.dueOn} due={view.due} />
        </p>
        {(view.objectives.length > 0 || view.sourceUrl) && (
          <div>
            <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-accent" aria-expanded={more} onClick={() => setMore(!more)}>
              <Target className="size-3.5" aria-hidden />What you will learn<ChevronDown className={cn('size-3.5 transition-transform motion-reduce:transition-none', more && 'rotate-180')} aria-hidden />
            </button>
            {more && (
              <div className="ln-slide mt-2 grid gap-2 text-[0.8125rem]">
                {view.objectives.length > 0 && <ul className="grid gap-1">{view.objectives.map((o) => <li key={o} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{o}</li>)}</ul>}
                {view.sourceUrl && <a href={view.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex w-fit items-center gap-1 text-xs text-fg-muted underline">Source: {view.sourceName || new URL(view.sourceUrl).hostname}<ExternalLink className="size-3" aria-hidden /></a>}
              </div>
            )}
          </div>
        )}
      </div>
      <ProgressRing value={view.progressPercent} size={104} label="Course progress">
        <span className="grid leading-tight"><span className="text-xl font-semibold tabular-nums" data-testid="course-progress">{view.progressPercent}%</span><span className="text-[0.625rem] text-fg-muted">{view.done.length} of {view.blocks.length} done</span></span>
      </ProgressRing>
    </section>
  );
}

/** Shown when the course is passed or completed: a celebration, the score and the certificate. */
function Finished({ view, celebrate }: { view: PlayerView; celebrate: boolean }) {
  const passed = view.stage === 'passed' || (view.status === 'completed' && view.passed !== false);
  return (
    <div className={cn('ln-pop relative grid gap-3 overflow-hidden rounded-2xl p-5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center', passed ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white' : 'border border-border bg-bg-elevated')} data-testid="course-finished">
      {celebrate && passed && <Confetti />}
      <span className={cn('grid size-14 place-items-center rounded-full', passed ? 'bg-white/20' : 'bg-bg-subtle')}>{view.certificateNo ? <Award className="size-7" aria-hidden /> : <CheckCircle2 className="size-7" aria-hidden />}</span>
      <div>
        <p className="text-lg font-semibold">{view.stage === 'failed' ? 'Course finished without a pass' : view.stage === 'passed' ? 'Congratulations, you passed!' : 'Course completed'}</p>
        <p className={cn('text-sm', passed ? 'opacity-90' : 'text-fg-muted')}>Completed {dateLabel(view.completedOn)}{view.scorePercent !== null ? ` with ${view.scorePercent}%` : ''}{view.certificateNo ? `. Certificate ${view.certificateNo}` : ''}</p>
      </div>
      {view.certificateNo && (
        <div className="flex flex-wrap gap-2">
          <a href={`/learning-certificates/${view.id}`} className={buttonClass('secondary', 'sm', passed ? 'bg-white text-emerald-700 hover:bg-white/90' : '')} data-testid="certificate-link"><Download className="size-4" aria-hidden />Download certificate</a>
          {view.certificateCode && <a href={`/certificates/${view.certificateCode}`} target="_blank" rel="noreferrer" className={buttonClass('ghost', 'sm', passed ? 'text-white hover:bg-white/15' : '')}><ShieldCheck className="size-4" aria-hidden />Verify</a>}
        </div>
      )}
    </div>
  );
}

/** Subject, key notes, instructions, comments and reference the course author added to a learning item. */
function ItemNotes({ block }: { block: PlayerBlock }) {
  const keynotes = (block.keynotes ?? '').split('\n').map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);
  if (!block.subject && !keynotes.length && !block.instructions && !block.comments && !block.reference) return null;
  return (
    <div className="ln-rise grid gap-3 rounded-xl border border-border bg-bg-subtle/60 p-4 text-[0.8125rem]" data-testid="item-notes">
      {block.subject && <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-accent"><Sparkles className="size-3.5" aria-hidden />{block.subject}</p>}
      {block.instructions && <p className="flex items-start gap-2"><NotebookPen className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden /><span className="whitespace-pre-line">{block.instructions}</span></p>}
      {keynotes.length > 0 && (
        <div>
          <p className="mb-1.5 inline-flex items-center gap-1.5 font-semibold"><Lightbulb className="size-4 text-amber-500" aria-hidden />Key notes</p>
          <ul className="grid gap-1.5">{keynotes.map((k, i) => <li key={i} className="ln-rise flex items-start gap-2" style={{ ['--i' as string]: i }}><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />{k}</li>)}</ul>
        </div>
      )}
      {block.comments && <p className="flex items-start gap-2 text-fg-muted"><MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="whitespace-pre-line">{block.comments}</span></p>}
      {block.reference && <p className="text-xs text-fg-subtle">Reference: {block.reference}</p>}
    </div>
  );
}

/**
 * The moment a learner passes: a short animated sequence (congratulations, their score, then their real certificate
 * sliding in) with buttons to open or download it. Reduced-motion users see it all at once.
 */
function Achievement({ view, onClose }: { view: PlayerView; onClose: () => void }) {
  const last = view.blocks.flatMap((b) => b.attempts ?? []).filter((t) => t.passed).sort((a, b) => (b.earned ?? 0) / (b.total || 1) - (a.earned ?? 0) / (a.total || 1))[0];
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="achievement-title" data-testid="achievement">
      <Confetti />
      <div className="ln-pop relative grid w-full max-w-3xl gap-5 overflow-hidden rounded-3xl bg-surface-raised p-6 text-center shadow-2xl sm:p-8">
        <span aria-hidden className="pointer-events-none absolute -left-16 -top-16 size-56 rounded-full bg-amber-300/25 blur-2xl" />
        <span aria-hidden className="pointer-events-none absolute -bottom-20 -right-10 size-64 rounded-full bg-accent/20 blur-2xl" />
        <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded-full p-2 text-fg-muted hover:bg-bg-subtle" aria-label="Close"><X className="size-5" /></button>
        <span className="ln-pop relative mx-auto grid size-20 place-items-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-lg ring-8 ring-amber-300/25"><Trophy className="size-10" aria-hidden /></span>
        <div className="ln-rise ln-step relative grid gap-1" style={{ ['--i' as string]: 2 }}>
          <h2 id="achievement-title" className="text-2xl font-bold sm:text-3xl">Congratulations!</h2>
          <p className="text-base text-fg-muted sm:text-lg">You have successfully completed your training.</p>
          <p className="text-sm font-medium text-accent">{view.title}</p>
        </div>
        <div className="ln-rise ln-step relative mx-auto flex flex-wrap items-center justify-center gap-3" style={{ ['--i' as string]: 4 }} data-testid="achievement-score">
          {last?.earned !== undefined && last?.earned !== null && last.total ? (
            <span className="rounded-2xl bg-success/10 px-4 py-2 text-success"><span className="text-2xl font-bold tabular-nums">{last.earned}</span><span className="text-sm"> / {last.total} marks</span></span>
          ) : null}
          {view.scorePercent !== null && <span className="rounded-2xl bg-accent/10 px-4 py-2 text-accent"><span className="text-2xl font-bold tabular-nums">{view.scorePercent}%</span><span className="text-sm"> score</span></span>}
        </div>
        {view.certificateNo && (
          <div className="ln-reveal relative mx-auto w-full max-w-xl" style={{ ['--i' as string]: 6 }}>
            <div className="overflow-hidden rounded-2xl border-4 border-amber-300/70 bg-white shadow-xl">
              <iframe title="Your certificate" src={`/learning-certificates/${view.id}?view=1#toolbar=0&navpanes=0&view=Fit`} className="aspect-[1.414] w-full" data-testid="achievement-certificate" />
            </div>
            <p className="mt-2 text-xs text-fg-muted">Certificate {view.certificateNo}</p>
          </div>
        )}
        <div className="ln-rise ln-step relative flex flex-wrap justify-center gap-2" style={{ ['--i' as string]: 8 }}>
          {view.certificateNo && <a href={`/learning-certificates/${view.id}`} className={buttonClass('primary')} data-testid="achievement-download"><Download className="size-4" aria-hidden />Download certificate</a>}
          {view.certificateNo && <Link href={`/learning/my/${view.id}/certificate`} className={buttonClass('secondary')}><Award className="size-4" aria-hidden />View certificate</Link>}
          <Button variant="ghost" onClick={onClose}>Back to the course</Button>
        </div>
      </div>
    </div>
  );
}

export function Player({ initial, startAt }: { initial: PlayerView; startAt?: string }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const firstOpen = Math.max(0, view.blocks.findIndex((b) => !b.state.done && !b.locked));
  const [index, setIndex] = useState(() => {
    const i = startAt ? view.blocks.findIndex((b) => b.id === startAt) : -1;
    return i >= 0 ? i : view.status === 'completed' ? 0 : firstOpen;
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [celebrate, setCelebrate] = useState(false);
  const [showAchievement, setShowAchievement] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const shownAt = useRef(Date.now());
  const open = OPEN_STATUSES.includes(view.status);
  const block = view.blocks[index];
  const wasCompleted = useRef(view.status === 'completed');
  const wasContentDone = useRef(view.contentDone);

  const onView = useCallback((v: PlayerView) => {
    setView(v);
    if (v.contentDone && !wasContentDone.current) {
      wasContentDone.current = true;
      if (v.blocks.some((b) => b.kind === 'quiz' || b.kind === 'assignment')) setUnlocked(true);
    }
    if (v.status === 'completed' && !wasCompleted.current) {
      wasCompleted.current = true;
      setCelebrate(true);
      if (v.stage === 'passed' || v.certificateNo) setShowAchievement(true);
      router.refresh();
    }
  }, [router]);

  const report: Report = useCallback(async (b, body) => {
    if (!open || b.kind === 'quiz' || b.kind === 'assignment') return null;
    const r = await progressAction(view.id, b.id, body);
    if (r.ok) onView(r.data!);
    return r.ok ? null : r.message;
  }, [open, view.id, onView]);

  // Opening an item is recorded (it completes items whose rule is "opening it counts").
  useEffect(() => {
    shownAt.current = Date.now();
    if (block && open && !block.state.done && block.kind !== 'quiz' && block.kind !== 'assignment' && !block.state.openedAt) void report(block, { action: 'open', seconds: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  if (!block) return <Alert tone="info">This course has no content yet.</Alert>;
  const manual = block.completion === 'manual' && !block.state.done && open && !view.classroom;
  const go = (i: number) => { setError(null); setIndex(i); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const nextAssessment = view.blocks.findIndex((b) => (b.kind === 'quiz' || b.kind === 'assignment') && !b.state.done);
  const Icon = KIND_ICON[block.kind] ?? FileText;
  const complete = () => start(async () => {
    const msg = await report(block, { action: 'complete', seconds: Math.min(600, Math.round((Date.now() - shownAt.current) / 1000)) });
    setError(msg);
    if (!msg && index < view.blocks.length - 1) go(index + 1);
  });

  return (
    <div className="grid gap-5">
      {showAchievement && <Achievement view={view} onClose={() => setShowAchievement(false)} />}
      <CourseHeader view={view} />
      {view.startsOn && <Alert tone="info"><CalendarClock className="mr-1 inline size-4" aria-hidden />This learning starts on {dateLabel(view.startsOn)}. You can look through it now and begin from that day.</Alert>}
      {(view.instructions || view.assignNote) && (
        <div className="ln-rise grid gap-2 rounded-2xl border border-accent/25 bg-accent/5 p-4 text-[0.8125rem]" data-testid="training-instructions">
          {view.instructions && <p className="whitespace-pre-line"><span className="font-semibold">How to take this training: </span>{view.instructions}</p>}
          {view.assignNote && <p className="whitespace-pre-line text-fg-muted"><span className="font-semibold text-fg">Note from HR: </span>{view.assignNote}</p>}
        </div>
      )}
      {(view.status === 'completed' || view.stage === 'passed') && <Finished view={view} celebrate={celebrate} />}
      {unlocked && view.status !== 'completed' && nextAssessment >= 0 && nextAssessment !== index && (
        <div className="ln-pop flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4" data-testid="assessment-unlocked">
          <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-fg"><CheckCircle2 className="size-5" aria-hidden /></span>
          <span className="flex-1 text-sm"><span className="font-semibold">Learning done!</span> The {view.blocks[nextAssessment]!.kind === 'quiz' ? 'quiz' : 'assignment'} is open now.</span>
          <Button size="sm" onClick={() => { setUnlocked(false); go(nextAssessment); }}>Go to it<ChevronRight className="size-4" aria-hidden /></Button>
        </div>
      )}
      {view.status === 'cancelled' && <Alert tone="warning">This learning was removed from your list. You can still look through it.</Alert>}
      {view.classroom && open && <Alert tone="info">This is classroom training. HR or your manager confirms your attendance.</Alert>}
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Course content" className="lg:sticky lg:top-4 lg:self-start">
          <ol className="grid gap-1 rounded-2xl border border-border bg-bg-elevated p-2">
            {view.blocks.map((b, i) => {
              const BIcon = KIND_ICON[b.kind] ?? FileText;
              return (
                <li key={b.id}>
                  <button type="button" onClick={() => go(i)} aria-current={i === index ? 'step' : undefined} data-testid={`step-${b.id}`}
                    className={cn('flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left text-[0.8125rem] transition-colors', i === index ? 'bg-accent text-accent-fg shadow-sm' : 'hover:bg-bg-subtle')}>
                    {b.state.done ? <CheckCircle2 className={cn('mt-0.5 size-4 shrink-0', i === index ? '' : 'text-success')} aria-label="Done" />
                      : b.locked ? <Lock className="mt-0.5 size-4 shrink-0 opacity-60" aria-label="Locked" />
                      : <Circle className="mt-0.5 size-4 shrink-0 opacity-60" aria-label="Not done" />}
                    <span className="grid min-w-0">
                      <span className="truncate font-medium">{b.title}</span>
                      <span className={cn('inline-flex items-center gap-1 text-xs', i === index ? 'opacity-80' : 'text-fg-subtle')}><BIcon className="size-3" aria-hidden />{BLOCK_LABEL[b.kind]}{b.required ? '' : ' · optional'}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="grid content-start gap-4">
          <Card key={block.id} className="ln-slide">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-5 py-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><Icon className="size-5" aria-hidden /></span>
                <div>
                  <h2 className="font-semibold leading-snug">{block.title}</h2>
                  <p className="text-xs text-fg-muted">Step {index + 1} of {view.blocks.length} · {BLOCK_LABEL[block.kind]}{block.durationMinutes ? ` · ${minutesLabel(block.durationMinutes)}` : ''}</p>
                </div>
              </div>
              {block.state.done ? <Badge tone="success" dot>Done</Badge> : block.locked ? <Badge><Lock className="size-3" aria-hidden />Locked</Badge> : null}
            </div>
            <CardBody className="grid gap-4">
              {block.description && <p className="whitespace-pre-line text-[0.8125rem] text-fg-muted">{block.description}</p>}
              <ItemNotes block={block} />
              {block.kind === 'quiz' ? <QuizRunner key={block.id} enrolmentId={view.id} block={block} open={open} locked={!!block.locked} onView={onView} />
                : block.kind === 'assignment' ? <AssignmentPanel key={block.id} enrolmentId={view.id} block={block} open={open} locked={!!block.locked} onView={onView} />
                : <Content key={block.id} block={block} report={report} open={open} />}
              {error && <Alert tone="danger">{error}</Alert>}
              {manual && (block.tracking === 'confirm' ? <ConfirmWatched pending={pending} onConfirm={complete} /> : (
                <Button className="w-fit" variant="secondary" loading={pending} data-testid="mark-complete" onClick={complete}>
                  <CheckCircle2 className="size-4" aria-hidden />Mark as complete
                </Button>
              ))}
              {!open && view.status !== 'completed' && view.status !== 'cancelled' && <p className="flex items-center gap-1 text-xs text-fg-subtle"><Lock className="size-3" aria-hidden />Read only</p>}
            </CardBody>
          </Card>
          <div className="flex justify-between gap-2">
            <Button variant="ghost" size="sm" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft className="size-4" aria-hidden />Previous</Button>
            <Button variant="secondary" size="sm" disabled={index >= view.blocks.length - 1} onClick={() => go(index + 1)} data-testid="next-step">Next<ChevronRight className="size-4" aria-hidden /></Button>
          </div>
        </div>
      </div>
    </div>
  );
}
