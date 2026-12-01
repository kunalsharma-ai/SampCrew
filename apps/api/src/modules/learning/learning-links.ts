import {
  type BlockState, type CertificateSettings, certificateSettingsInput, type ContentBlock, DEFAULT_CERTIFICATE_SETTINGS, DEFAULT_LEARNING_SETTINGS, LEARNING_STAGE_LABEL,
  learningSettingsInput, type LearningSettings, learningStage, type LearningStage, taskStatusForStage,
} from '@crew/contracts';
import { randomBytes } from 'node:crypto';
import type { TenantTx } from '../../platform/database/mongo.service';
import { displayName } from '../employees/employee-view';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const todayIso = () => new Date().toISOString().slice(0, 10);
const plusDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The company's Learning settings and certificate design (defaults where nothing was saved). */
export async function loadLearningSettings(tx: TenantTx): Promise<{ settings: LearningSettings; certificate: CertificateSettings; saved: boolean }> {
  const row = await tx.collection('learning_settings').findOne({});
  const settings = learningSettingsInput.safeParse(row?.settings ?? {});
  const certificate = certificateSettingsInput.safeParse(row?.certificate ?? {});
  return { settings: settings.success ? settings.data : DEFAULT_LEARNING_SETTINGS, certificate: certificate.success ? certificate.data : DEFAULT_CERTIFICATE_SETTINGS, saved: !!row };
}

export const isAssessment = (b: ContentBlock) => b.kind === 'quiz' || b.kind === 'assignment';

/** Learning items that count toward "learning done": the required ones (all of them when none is marked required). */
export function contentItems(blocks: ContentBlock[]): ContentBlock[] {
  const content = blocks.filter((b) => !isAssessment(b));
  return content.some((b) => b.required) ? content.filter((b) => b.required) : content;
}

export function contentDone(blocks: ContentBlock[], state: Record<string, BlockState | undefined>): boolean {
  return contentItems(blocks).every((b) => state[b.id]?.done);
}

/**
 * The facts a stage is worked out from: whether the learning items are done, whether an assessment is waiting for
 * marks (or for HR to release the result), and whether the learner has used up their chances.
 */
export async function enrolmentFacts(tx: TenantTx, a: Doc, blocks: ContentBlock[], state: Record<string, BlockState | undefined>) {
  const attempts = await tx.collection('learning_quiz_attempts').find({ assignment_id: a.id, status: { $ne: 'in_progress' } }, { projection: { block_id: 1, status: 1, passed: 1, result_held: 1 } });
  const subs = await tx.collection('learning_submissions').find({ assignment_id: a.id }, { sort: { created_at: 1 }, projection: { block_id: 1, status: 1 } });
  const lastSub = new Map(subs.map((x) => [x.block_id as string, x.status as string]));
  const quizzes = blocks.filter((b) => b.kind === 'quiz');
  const submitted = attempts.some((t) => t.status === 'pending_review' || (t.status === 'graded' && t.result_held)) || [...lastSub.values()].some((s) => s === 'submitted');
  const failedOut = quizzes.some((q) => {
    if (q.kind !== 'quiz' || state[q.id]?.passed === true) return false;
    const used = attempts.filter((t) => t.block_id === q.id && !t.result_held && t.status === 'graded');
    if (!used.length || used.some((t) => t.passed)) return false;
    const all = attempts.filter((t) => t.block_id === q.id).length;
    const tries = (a.max_attempts as number | null | undefined) ?? q.settings.maxAttempts;
    return !q.settings.allowRetake || (tries > 0 && all >= tries);
  }) || [...lastSub.values()].some((s) => s === 'rejected');
  const failedLatest = quizzes.some((q) => {
    if (state[q.id]?.passed === true) return false;
    const graded = attempts.filter((t) => t.block_id === q.id && t.status === 'graded' && !t.result_held);
    return graded.length > 0 && !graded.some((t) => t.passed);
  });
  return { contentDone: contentDone(blocks, state), hasAssessment: blocks.some(isAssessment), submitted, failedOut, failedLatest };
}

export function stageOf(a: Doc, facts: Awaited<ReturnType<typeof enrolmentFacts>>): LearningStage {
  return learningStage({
    status: a.status, dueOn: a.due_on ?? null, today: todayIso(), progressPercent: a.progress_percent ?? 0, contentDone: facts.contentDone, hasAssessment: facts.hasAssessment,
    submitted: facts.submitted, passed: a.passed ?? null, failedOut: facts.failedOut, failedLatest: facts.failedLatest,
  });
}

/**
 * Keeps the learner's My Tasks entry and My Goals goal in step with one enrolment: made once (never twice, a unique
 * key on the enrolment), then title, due date, stage, status and progress follow the course. A cancelled enrolment
 * cancels both. People without a SampCrew login get the goal only (tasks need someone to see them).
 */
export async function syncLearningLinks(tx: TenantTx, a: Doc, course: Doc, stage: LearningStage) {
  const e = await tx.collection('employees').findOne({ id: a.employee_id }, { projection: { membership_id: 1, first_name: 1, last_name: 1, preferred_name: 1, status: 1 } });
  if (!e) return;
  const title = String(course.title ?? 'Learning');
  const link = `/learning/my/${a.id}`;
  const assignedOn = a.created_at ? new Date(a.created_at).toISOString().slice(0, 10) : todayIso();
  const by = (a.assigned_by_membership_id as string | null) ?? (course.created_by_membership_id as string | null) ?? (e.membership_id as string | null);
  const status = taskStatusForStage(stage);
  const description = [String(course.short_description || course.description || '').slice(0, 600), `Stage: ${LEARNING_STAGE_LABEL[stage]}.`].filter(Boolean).join('\n\n');
  if (e.membership_id && by) {
    const tasks = tx.collection('employee_tasks');
    const existing = await tasks.findOne({ course_assignment_id: a.id }, { projection: { status: 1, learning_stage: 1 } });
    const fields = {
      title: `Learning: ${title}`.slice(0, 200), description, priority: course.priority ?? 'normal', due_on: a.due_on ?? null, learning_stage: stage, link,
      ...(status === 'completed' ? { completed_at: a.completed_at ?? new Date() } : {}),
    };
    if (!existing) {
      await tasks.insert({
        ...fields, employee_id: a.employee_id, assignee_membership_id: e.membership_id, category: 'learning', kind: 'learning', status, course_assignment_id: a.id,
        assigned_by_membership_id: by, history: [{ at: new Date(), by, action: 'assigned', status, remarks: LEARNING_STAGE_LABEL[stage] }],
      });
    } else if (existing.learning_stage !== stage || existing.status !== status) {
      // Keep "new" until the learner opens it; after that the stage decides.
      const next = existing.status === 'new' && status === 'new' ? 'new' : existing.status === 'not_started' && status === 'new' ? 'not_started' : status;
      await tasks.updateOne({ id: existing.id }, { $set: { ...fields, status: next }, $push: { history: { at: new Date(), by, action: 'learning', status: next, remarks: LEARNING_STAGE_LABEL[stage] } } });
    } else {
      await tasks.updateOne({ id: existing.id }, { $set: { title: fields.title, due_on: fields.due_on, priority: fields.priority } });
    }
  }
  const goals = tx.collection('goals');
  const g = await goals.findOne({ course_assignment_id: a.id }, { projection: { status: 1, progress: 1, period_start: 1 } });
  const goalStatus = stage === 'cancelled' ? 'cancelled' : stage === 'passed' || stage === 'completed' ? 'completed' : 'active';
  const progress = goalStatus === 'completed' ? 100 : Math.max(0, Math.min(100, Number(a.progress_percent ?? 0)));
  const start = (g?.period_start as string | undefined) ?? assignedOn;
  const end = [a.due_on, a.completed_on].filter(Boolean).sort().at(-1) ?? plusDays(start, 30);
  const goalFields = {
    title: `Complete learning: ${title}`.slice(0, 200), description: `${LEARNING_STAGE_LABEL[stage]}${a.score_percent !== null && a.score_percent !== undefined ? ` · score ${Number(a.score_percent)}%` : ''}. Updated by Learning.`.slice(0, 2000),
    period_end: end < start ? start : end, progress, reported_progress: progress, status: goalStatus, confidence: stage === 'overdue' || stage === 'failed' ? 'off_track' : null,
  };
  if (!g) {
    await goals.insert({ ...goalFields, employee_id: a.employee_id, period_start: start, weight: 0, source: 'learning', course_assignment_id: a.id, created_by_membership_id: by ?? null });
  } else {
    await goals.updateOne({ id: g.id }, { $set: goalFields });
  }
  return { employeeName: displayName(e as never), membershipId: (e.membership_id as string | null) ?? null };
}

/** People to tell about a learner's progress: the course creator and whoever assigned it (not the learner). */
export async function courseWatchers(tx: TenantTx, a: Doc, course: Doc, learnerMembershipId: string | null): Promise<string[]> {
  const ids = [course.created_by_membership_id, a.assigned_by_membership_id].filter((x): x is string => !!x && x !== learnerMembershipId);
  return [...new Set(ids)];
}

/** A verification code: 16 letters and digits without look-alikes (no 0/O, 1/I/L). */
export function verifyCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join('');
}

/** The marks behind a passed course: the best passing attempt of its final (or only) quiz, e.g. 45 of 50. */
async function marksOf(tx: TenantTx, a: Doc): Promise<{ marks_earned: number | null; marks_total: number | null }> {
  const attempts = await tx.collection('learning_quiz_attempts').find({ assignment_id: a.id, status: 'graded', passed: true });
  const best = attempts.map((t) => (t.result ?? {}) as { earned?: number; total?: number }).filter((r) => typeof r.earned === 'number' && typeof r.total === 'number')
    .sort((x, y) => y.earned! / (y.total || 1) - x.earned! / (x.total || 1))[0];
  return { marks_earned: best?.earned ?? null, marks_total: best?.total ?? null };
}

/** Records the certificate of a passed enrolment once, with what it says frozen at the time it is issued. */
export async function issueCertificate(tx: TenantTx, a: Doc, course: Doc, title: string) {
  if (!a.certificate_no) return null;
  const table = tx.collection('learning_certificates');
  const existing = await table.findOne({ course_assignment_id: a.id });
  if (existing) return existing;
  const [e, tenant, { certificate }] = await Promise.all([
    tx.collection('employees').findOne({ id: a.employee_id }),
    tx.collection('tenants').findOne({}),
    loadLearningSettings(tx),
  ]);
  return table.insert({
    certificate_no: a.certificate_no, verify_code: verifyCode(), course_assignment_id: a.id, course_id: a.course_id, employee_id: a.employee_id,
    employee_name: e ? displayName(e as never) : '', course_title: title, category: String(course.category ?? ''), company_name: certificate.companyName || String(tenant?.name ?? ''),
    completed_on: a.completed_on ?? todayIso(), score_percent: a.score_percent ?? null, version: a.version ?? null, issued_at: new Date(),
    subject: String(course.topic ?? ''), ...(await marksOf(tx, a)),
  });
}
