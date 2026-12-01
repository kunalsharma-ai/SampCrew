import {
  DIFFICULTY_LABEL, FORMAT_LABEL, LEARNER_STATUS_LABEL, LEARNING_STAGE_LABEL, MODULE_STATUS_LABEL, SUBMISSION_STATUS_LABEL, type LearnerStatus, type LearningDifficulty, type LearningStage,
  type ModuleFormat, type ModuleStatus, type SubmissionStatus,
} from '@crew/contracts';
import { Badge, type Tone } from '@crew/ui';
import { AlignLeft, Award, ClipboardCheck, FileText, Headphones, Image as ImageIcon, Link2, ListChecks, PlayCircle, Presentation, type LucideIcon } from 'lucide-react';
import type { Creator } from './types';

export const minutesLabel = (m: number | null | undefined) => (!m ? null : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
export const formatLabel = (f: string) => FORMAT_LABEL[f as ModuleFormat] ?? f;
export const difficultyLabel = (d: string, custom?: string | null) => (d === 'custom' && custom ? custom : DIFFICULTY_LABEL[d as LearningDifficulty] ?? d);
export const creatorLabel = (c: Creator) => [c.name, c.designation, c.workspace].filter(Boolean).join(' · ');
export const dateLabel = (iso: string | null | undefined) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const scoreLabel = (s: number | null | undefined) => (s === null || s === undefined ? '' : `${s}%`);

const MODULE_TONE: Record<ModuleStatus, Tone> = { draft: 'neutral', scheduled: 'info', published: 'success', archived: 'warning' };
export function ModuleStatusBadge({ status, changes }: { status: ModuleStatus; changes?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={MODULE_TONE[status]} dot>{MODULE_STATUS_LABEL[status]}</Badge>
      {changes && <Badge tone="info">Unpublished changes</Badge>}
    </span>
  );
}

const LEARNER_TONE: Record<LearnerStatus, Tone> = { not_started: 'neutral', in_progress: 'info', completed: 'success', overdue: 'danger', cancelled: 'neutral' };
export function LearnerStatusBadge({ status }: { status: LearnerStatus }) {
  return <Badge tone={LEARNER_TONE[status]} dot>{LEARNER_STATUS_LABEL[status]}</Badge>;
}

const SUB_TONE: Record<SubmissionStatus, Tone> = { submitted: 'info', approved: 'success', rejected: 'danger', resubmit: 'warning' };
export function SubmissionBadge({ status }: { status: SubmissionStatus }) {
  return <Badge tone={SUB_TONE[status]} dot>{SUBMISSION_STATUS_LABEL[status]}</Badge>;
}

export function DueLabel({ dueOn, due }: { dueOn: string | null; due: { state: string; daysLeft: number | null } }) {
  if (!dueOn) return <span className="text-fg-subtle">No deadline</span>;
  if (due.state === 'overdue') return <span className="font-medium text-danger">Overdue since {dateLabel(dueOn)}</span>;
  if (due.state === 'due_soon') return <span className="font-medium text-warning">{due.daysLeft === 0 ? 'Due today' : `Due in ${due.daysLeft} day${due.daysLeft === 1 ? '' : 's'}`}</span>;
  if (due.state === 'none') return <span className="text-fg-muted">Was due {dateLabel(dueOn)}</span>;
  return <span className="text-fg-muted">Due {dateLabel(dueOn)}</span>;
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  return (
    <div className="flex items-center gap-2" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
      <span className="h-2 flex-1 overflow-hidden rounded-full bg-bg-subtle">
        <span className="block h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </span>
      <span className="w-10 text-right text-xs tabular-nums text-fg-muted">{value}%</span>
    </div>
  );
}

/** The cover of a module: its uploaded image, or a calm placeholder with the format. */
export function Cover({ fileId, title, className = '' }: { fileId: string | null; title: string; className?: string }) {
  if (fileId) return <img src={`/learning-files/${fileId}`} alt="" className={`aspect-[16/9] w-full rounded-lg object-cover ${className}`} />;
  // No picture: a colour from the title, so courses look different from each other.
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div aria-hidden className={`relative grid aspect-[16/9] w-full place-items-center overflow-hidden rounded-lg text-3xl font-semibold text-white ${className}`}
      style={{ background: `linear-gradient(135deg, hsl(${h} 70% 52%), hsl(${(h + 48) % 360} 72% 40%))` }}>
      <span className="absolute -right-6 -top-6 size-24 rounded-full bg-white/15" />
      <span className="absolute -bottom-8 -left-4 size-28 rounded-full bg-black/10" />
      <span className="relative drop-shadow-sm">{title.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}</span>
    </div>
  );
}

const STAGE_TONE: Record<LearningStage, Tone> = {
  not_started: 'neutral', in_progress: 'info', learning_completed: 'info', assessment_pending: 'warning', submitted: 'info', passed: 'success', failed: 'danger',
  completed: 'success', overdue: 'danger', cancelled: 'neutral',
};
/** The plain stage of a course (Not started, In progress, Assignment pending, Submitted, Passed, Failed, Overdue...). */
export function StageBadge({ stage }: { stage: LearningStage }) {
  return <span data-testid="stage-badge" data-stage={stage} className="inline-flex"><Badge tone={STAGE_TONE[stage]} dot>{LEARNING_STAGE_LABEL[stage]}</Badge></span>;
}

export const KIND_ICON: Record<string, LucideIcon> = {
  video: PlayCircle, audio: Headphones, document: FileText, presentation: Presentation, image: ImageIcon, text: AlignLeft, external: Link2, quiz: ListChecks, assignment: ClipboardCheck, certificate: Award,
};
const KIND_WORD: Record<string, string> = { video: 'Video', audio: 'Audio', document: 'Document', presentation: 'Slides', image: 'Image', text: 'Reading', external: 'Link', quiz: 'Quiz', assignment: 'Assignment' };

/** Small icons for the kinds of content in a course. */
export function ContentKinds({ kinds, assessment }: { kinds: string[]; assessment?: boolean }) {
  const all = [...kinds, ...(assessment ? ['quiz'] : [])];
  if (!all.length) return null;
  return (
    <ul className="flex flex-wrap items-center gap-1" aria-label="Content">
      {all.map((k) => {
        const Icon = KIND_ICON[k] ?? FileText;
        return (
          <li key={k} className="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2 py-0.5 text-[0.6875rem] text-fg-muted">
            <Icon className="size-3" aria-hidden />{KIND_WORD[k] ?? k}
          </li>
        );
      })}
    </ul>
  );
}

/** A ring that fills to a percentage (animated once, unless motion is reduced). */
export function ProgressRing({ value, size = 112, stroke = 10, label, children }: { value: number; size?: number; stroke?: number; label: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const len = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${v}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-bg-subtle" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" className="ln-ring-fill stroke-accent"
          strokeDasharray={len} strokeDashoffset={len * (1 - v / 100)} style={{ ['--ln-len' as string]: len }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children ?? <span className="text-xl font-semibold tabular-nums">{v}%</span>}</div>
    </div>
  );
}

const CONFETTI = ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4', '#ef4444', '#a855f7'];
/** A short burst of confetti (decorative; hidden for reduced motion). */
export function Confetti({ pieces = 60 }: { pieces?: number }) {
  return (
    <div className="ln-confetti" aria-hidden data-testid="confetti">
      {Array.from({ length: pieces }, (_, i) => (
        <i key={i} style={{
          left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length],
          ['--ln-x' as string]: `${((i * 53) % 120) - 60}px`, ['--ln-r' as string]: `${360 + ((i * 97) % 540)}deg`,
          ['--ln-d' as string]: `${2.2 + ((i * 13) % 14) / 10}s`, ['--ln-delay' as string]: `${((i * 7) % 10) / 20}s`,
        }} />
      ))}
    </div>
  );
}
