'use client';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, EmptyState, Field, Input, Textarea } from '@crew/ui';
import { ClipboardCheck, Paperclip, Send, Sparkles } from 'lucide-react';
import Link from '@/components/app-link';
import { useState } from 'react';
import { useRunner } from '../../../recruitment/use-runner';
import { gradeAttemptAction, releaseResultsAction, reviewSubmissionAction, suggestMarksAction } from '../../actions';
import { dateLabel, SubmissionBadge } from '../../labels';
import type { HeldResult, PendingAttempt, ReviewSubmission } from '../../types';

function SubmissionCard({ s, reviewing }: { s: ReviewSubmission; reviewing: boolean }) {
  const { pending, notice, run } = useRunner();
  const [score, setScore] = useState(s.score === null ? '' : String(s.score));
  const [feedback, setFeedback] = useState('');
  const set = s.settings;
  const scored = set?.gradingMethod !== 'pass_fail';
  const decide = (decision: 'approved' | 'rejected' | 'resubmit') => run(() => reviewSubmissionAction(s.id, decision, decision === 'resubmit' || !scored || score === '' ? null : Number(score), feedback.trim()));
  return (
    <Card data-testid="submission-card">
      <CardHeader title={`${s.employeeName} · ${s.assignmentTitle}`} description={`${s.moduleTitle} · ${s.hrWorkspace}${s.department ? ` · ${s.department}` : ''} · submitted ${dateLabel(s.submittedAt)}`} action={<SubmissionBadge status={s.status} />} />
      <CardBody className="grid gap-3 text-[0.8125rem]">
        {set?.instructions && <details><summary className="cursor-pointer text-xs text-fg-muted">Instructions</summary><p className="mt-1 whitespace-pre-line text-fg-muted">{set.instructions}</p></details>}
        {s.text && <p className="whitespace-pre-line rounded-md bg-bg-subtle p-3">{s.text}</p>}
        {s.link && <a href={s.link} target="_blank" rel="noreferrer noopener" className="text-accent underline">{s.link}</a>}
        {s.fileIds.length > 0 && <div className="flex flex-wrap gap-2">{s.fileIds.map((f, i) => <a key={f} href={`/learning-files/${f}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent underline"><Paperclip className="size-3" aria-hidden />File {i + 1}</a>)}</div>}
        {!reviewing && (s.feedback || s.score !== null) && <p className="text-xs text-fg-muted">{s.score !== null ? `Score ${s.score}${set ? `/${set.maxScore}` : ''}. ` : ''}{s.feedback}{s.reviewer ? ` (${s.reviewer}, ${dateLabel(s.reviewedAt)})` : ''}</p>}
        <Link href={`/learning/manage/enrolments/${s.enrolmentId}`} className="w-fit text-xs text-accent underline">See their progress in the module</Link>
        {reviewing && s.status === 'submitted' && (
          <div className="grid gap-3 border-t border-border pt-3">
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              {scored && <Field label={`Score out of ${set?.maxScore ?? 100}`} hint={`Passing score ${set?.passScore ?? 0}`}>{(p) => <Input {...p} type="number" min={0} max={set?.maxScore ?? 1000} value={score} onChange={(e) => setScore(e.target.value)} data-testid="review-score" />}</Field>}
              <Field label="Feedback" hint="Required when you do not approve">{(p) => <Textarea {...p} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} data-testid="review-feedback" />}</Field>
            </div>
            {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={pending} onClick={() => decide('approved')} data-testid="review-approve">Approve</Button>
              <Button size="sm" variant="secondary" loading={pending} onClick={() => decide('resubmit')} data-testid="review-resubmit">Ask to resubmit</Button>
              <Button size="sm" variant="danger" loading={pending} onClick={() => decide('rejected')}>Not passed</Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export function SubmissionReviews({ items, reviewing }: { items: ReviewSubmission[]; reviewing: boolean }) {
  if (!items.length) return <EmptyState icon={<ClipboardCheck className="size-5" />} title={reviewing ? 'Nothing to review' : 'Nothing here'} description={reviewing ? 'Assignments people submit show here, oldest first.' : undefined} />;
  return <div className="grid gap-4">{items.map((s) => <SubmissionCard key={s.id} s={s} reviewing={reviewing} />)}</div>;
}

function AttemptCard({ a, ai }: { a: PendingAttempt; ai: boolean }) {
  const { pending, notice, run } = useRunner();
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [hints, setHints] = useState<Record<string, { marks: number; reason: string }>>({});
  const [asking, setAsking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const complete = a.questions.every((q) => marks[q.id] !== undefined && marks[q.id] !== '');
  const suggest = async () => {
    setAsking(true);
    setAiError(null);
    const r = await suggestMarksAction(a.id);
    setAsking(false);
    if (!r.ok || !r.data) return setAiError(r.message ?? 'The AI could not suggest marks. Mark by hand.');
    setHints(r.data.suggestions);
  };
  const useAll = () => setMarks({ ...marks, ...Object.fromEntries(Object.entries(hints).map(([k, v]) => [k, String(v.marks)])) });
  return (
    <Card data-testid="attempt-card">
      <CardHeader title={`${a.employeeName} · ${a.quizTitle}`} description={`${a.moduleTitle} · ${a.hrWorkspace} · attempt ${a.attemptNo} · submitted ${dateLabel(a.submittedAt)}`} action={<Badge tone="info">Waiting for marks</Badge>} />
      <CardBody className="grid gap-3 text-[0.8125rem]">
        {ai && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border p-2 text-xs text-fg-muted">
            <Sparkles className="size-4 text-accent" aria-hidden />
            <span className="flex-1">AI can suggest marks for these answers. You decide the final marks.</span>
            <Button size="sm" variant="secondary" loading={asking} onClick={suggest} data-testid="ai-suggest-marks">Suggest marks</Button>
            {Object.keys(hints).length > 0 && <Button size="sm" variant="ghost" onClick={useAll} data-testid="use-ai-marks">Use all suggestions</Button>}
          </div>
        )}
        {aiError && <Alert tone="warning">{aiError}</Alert>}
        {a.questions.map((q) => (
          <div key={q.id} className="grid gap-2 rounded-lg border border-border p-3">
            <p className="font-medium">{q.text}</p>
            <p className="whitespace-pre-line rounded-md bg-bg-subtle p-2">{q.answer || <span className="text-fg-subtle">No answer</span>}</p>
            {hints[q.id] && (
              <p className="ln-pop rounded-md bg-accent/10 p-2 text-xs" data-testid="ai-suggestion">
                <span className="font-semibold">AI suggests {hints[q.id]!.marks}/{q.marks}.</span> {hints[q.id]!.reason}
              </p>
            )}
            <Field label={`Marks (out of ${q.marks})`} className="max-w-40">{(p) => <Input {...p} type="number" min={0} max={q.marks} step={0.5} value={marks[q.id] ?? ''} onChange={(e) => setMarks({ ...marks, [q.id]: e.target.value })} />}</Field>
            <Field label="Remark for the learner" hint="Optional">{(p) => <Input {...p} maxLength={1000} value={remarks[q.id] ?? ''} onChange={(e) => setRemarks({ ...remarks, [q.id]: e.target.value })} data-testid="grade-remark" />}</Field>
          </div>
        ))}
        <Field label="Feedback" hint="Optional">{(p) => <Textarea {...p} rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} />}</Field>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <Button size="sm" className="w-fit" loading={pending} disabled={!complete} onClick={() => run(() => gradeAttemptAction(a.id, Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, Number(v)])), feedback.trim(), Object.fromEntries(Object.entries(remarks).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))))}>Save marks</Button>
      </CardBody>
    </Card>
  );
}

/** Results the course holds back until HR releases them: pick some or all and release. */
export function HeldResults({ items }: { items: HeldResult[] }) {
  const { pending, notice, run } = useRunner();
  const [picked, setPicked] = useState<string[]>([]);
  if (!items.length) return <EmptyState icon={<Send className="size-5" />} title="No results waiting" description="When a course says HR releases the results, marked attempts wait here until you release them." />;
  const all = picked.length === items.length;
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <Card data-testid="held-results">
      <CardHeader title="Results waiting to be released" description="Learners see their score and pass or fail only after you release it." action={
        <Button size="sm" loading={pending} disabled={!picked.length} onClick={() => run(async () => { const r = await releaseResultsAction(picked); if (r.ok) setPicked([]); return r; })} data-testid="release-results">
          Release {picked.length || ''} result{picked.length === 1 ? '' : 's'}
        </Button>
      } />
      <CardBody className="grid gap-2 text-[0.8125rem]">
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <Checkbox label="Select all" checked={all} onChange={() => setPicked(all ? [] : items.map((i) => i.id))} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left">
            <thead className="text-xs text-fg-muted"><tr><th className="w-8 p-2" /><th className="p-2">Employee</th><th className="p-2">Course</th><th className="p-2">Attempt</th><th className="p-2">Score</th><th className="p-2">Correct / wrong / blank</th><th className="p-2">Result</th></tr></thead>
            <tbody>
              {items.map((h) => (
                <tr key={h.id} className="border-t border-border" data-testid="held-result">
                  <td className="p-2"><input type="checkbox" aria-label={`Select ${h.employeeName}`} checked={picked.includes(h.id)} onChange={() => toggle(h.id)} /></td>
                  <td className="p-2 font-medium">{h.employeeName}{h.department ? <span className="block text-xs text-fg-muted">{h.department}</span> : null}</td>
                  <td className="p-2">{h.moduleTitle}<span className="block text-xs text-fg-muted">{h.quizTitle}</span></td>
                  <td className="p-2">{h.attemptNo} · {dateLabel(h.submittedAt)}</td>
                  <td className="p-2">{h.percent === null ? 'Not marked' : `${h.percent}%`}{h.earned !== null && h.total !== null ? <span className="block text-xs text-fg-muted">{h.earned}/{h.total}</span> : null}</td>
                  <td className="p-2">{h.correct ?? 0} / {h.incorrect ?? 0} / {h.unanswered ?? 0}</td>
                  <td className="p-2">{h.passed === null ? <Badge tone="neutral">Waiting</Badge> : h.passed ? <Badge tone="success">Passed</Badge> : <Badge tone="danger">Failed</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
}

export function AttemptReviews({ attempts, ai }: { attempts: PendingAttempt[]; ai: boolean }) {
  if (!attempts.length) return <EmptyState icon={<ClipboardCheck className="size-5" />} title="No written answers to mark" description="Short and long quiz answers wait here until someone marks them." />;
  return <div className="grid gap-4">{attempts.map((a) => <AttemptCard key={a.id} a={a} ai={ai} />)}</div>;
}
