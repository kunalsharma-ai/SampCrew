'use client';
import type { LearnerQuestion, QuizAnswers } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, Input, Table, TBody, TD, TH, THead, TR, Textarea, cn } from '@crew/ui';
import { CheckCircle2, ChevronLeft, ChevronRight, Clock, Flag, ListChecks, Lock, MinusCircle, RotateCcw, Save, Send, Trophy, X, XCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { saveAnswersAction, startAttemptAction, submitAttemptAction } from '../../actions';
import { Confetti, dateLabel, ProgressRing } from '../../labels';
import type { AttemptResult, AttemptStart, PlayerBlock, PlayerView } from '../../types';

const TYPE_HINT: Record<string, string> = {
  single: 'Choose one answer', scenario: 'Read the situation, then choose one answer', true_false: 'True or false', multiple: 'Choose all that apply', exact: 'Type the answer',
  short: 'Write a short answer', long: 'Write your answer in full', practical: 'Describe what you did or would do', matching: 'Match each item',
};

const answered = (v: string | string[] | undefined) => (Array.isArray(v) ? v.some(Boolean) : !!String(v ?? '').trim());

function QuestionInput({ q, value, onChange }: { q: LearnerQuestion; value: string | string[] | undefined; onChange: (v: string | string[]) => void }) {
  const list = Array.isArray(value) ? value : [];
  const name = `q-${q.id}`;
  const choice = (id: string, text: string, multi: boolean, n: number) => {
    const on = list.includes(id);
    return (
      <label key={id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border-2 p-3 text-sm transition-all motion-reduce:transition-none',
        on ? 'border-accent bg-accent/10 shadow-sm' : 'border-border hover:border-accent/50 hover:bg-bg-subtle')}>
        <input type={multi ? 'checkbox' : 'radio'} name={name} className="sr-only" checked={on}
          onChange={() => onChange(multi ? (on ? list.filter((x) => x !== id) : [...list, id]) : [id])} />
        <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center text-xs font-semibold', multi ? 'rounded-md' : 'rounded-full', on ? 'bg-accent text-accent-fg' : 'bg-bg-subtle text-fg-muted')}>
          {on ? <CheckCircle2 className="size-4" /> : String.fromCharCode(65 + n)}
        </span>
        <span className="flex-1">{text}</span>
      </label>
    );
  };
  return (
    <div className="grid gap-3" data-testid={`question-${q.id}`}>
      {q.scenario && <p className="whitespace-pre-line rounded-xl border-l-4 border-accent bg-bg-subtle p-4 text-sm">{q.scenario}</p>}
      {(q.type === 'single' || q.type === 'scenario' || q.type === 'true_false') && <div className="grid gap-2" role="radiogroup" aria-label={q.text}>{q.options.map((o, i) => choice(o.id, o.text, false, i))}</div>}
      {q.type === 'multiple' && <div className="grid gap-2" role="group" aria-label={q.text}>{q.options.map((o, i) => choice(o.id, o.text, true, i))}</div>}
      {q.type === 'exact' && <Input aria-label={q.text} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} maxLength={200} placeholder="Your answer" />}
      {q.type === 'short' && <Textarea aria-label={q.text} rows={3} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} maxLength={2000} placeholder="Your answer" />}
      {(q.type === 'long' || q.type === 'practical') && (
        <div className="grid gap-1">
          <Textarea aria-label={q.text} rows={9} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} maxLength={8000} placeholder="Your answer" />
          <span className="text-right text-[0.6875rem] text-fg-subtle">{(typeof value === 'string' ? value : '').length} / 8000</span>
        </div>
      )}
      {q.type === 'matching' && (
        <div className="grid gap-2">
          {q.left.map((l, i) => (
            <label key={l} className="grid items-center gap-2 rounded-xl border border-border p-3 text-sm sm:grid-cols-[1fr_auto_1fr]">
              <span className="font-medium">{l}</span>
              <ChevronRight className="hidden size-4 text-fg-subtle sm:block" aria-hidden />
              <select className="h-10 rounded-lg border border-border bg-bg px-2" aria-label={`Match for ${l}`} value={list[i] ?? ''}
                onChange={(e) => { const next = [...q.left.map((_, k) => list[k] ?? '')]; next[i] = e.target.value; onChange(next); }}>
                <option value="">Choose</option>
                {q.right.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

function Countdown({ deadline, onExpire }: { deadline: string; onExpire: () => void }) {
  const [left, setLeft] = useState(() => new Date(deadline).getTime() - Date.now());
  const fired = useRef(false);
  useEffect(() => {
    const t = setInterval(() => {
      const l = new Date(deadline).getTime() - Date.now();
      setLeft(l);
      if (l <= 0 && !fired.current) { fired.current = true; clearInterval(t); onExpire(); }
    }, 1000);
    return () => clearInterval(t);
  }, [deadline, onExpire]);
  const s = Math.max(0, Math.floor(left / 1000));
  const low = s < 60;
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold tabular-nums', low ? 'ln-pulse bg-danger/15 text-danger' : 'bg-bg-subtle')} role="timer" aria-live={low ? 'assertive' : 'off'} data-testid="quiz-timer">
      <Clock className="size-4" aria-hidden />{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  );
}

/** The quiz itself: one question at a time, a numbered map, saving as you go, a review step and a confirmation. */
function AttemptScreen({ enrolmentId, block, attempt, onDone, onCancel }: {
  enrolmentId: string; block: PlayerBlock; attempt: AttemptStart; onDone: (r: AttemptResult) => void; onCancel: () => void;
}) {
  const [answers, setAnswers] = useState<QuizAnswers>(attempt.answers ?? {});
  const [index, setIndex] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = useRef(false);
  const latest = useRef(answers);
  latest.current = answers;
  const s = block.settings ?? {};
  const qs = attempt.questions;
  const q = qs[index]!;
  const done = qs.filter((x) => answered(answers[x.id])).length;
  const missingRequired = qs.filter((x) => x.required && !answered(answers[x.id]));

  const save = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setSaved('saving');
    const r = await saveAnswersAction(enrolmentId, block.id, attempt.attemptId, latest.current);
    setSaved(r.ok ? 'saved' : 'unsaved');
  }, [enrolmentId, block.id, attempt.attemptId]);
  useEffect(() => {
    const t = setInterval(() => void save(), 12_000);
    return () => clearInterval(t);
  }, [save]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const set = (v: string | string[]) => { dirty.current = true; setSaved('unsaved'); setAnswers({ ...answers, [q.id]: v }); };
  const go = (i: number) => { setIndex(Math.max(0, Math.min(qs.length - 1, i))); setReviewing(false); void save(); };
  const submit = useCallback(() => {
    start(async () => {
      setError(null);
      const r = await submitAttemptAction(enrolmentId, block.id, attempt.attemptId, latest.current);
      if (!r.ok) { setError(r.message); setConfirm(false); return; }
      dirty.current = false;
      onDone(r.data!);
    });
  }, [enrolmentId, block.id, attempt.attemptId, onDone]);

  return (
    <div className="grid gap-4" data-testid="quiz-attempt">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg-elevated p-3">
        <div className="grid gap-0.5">
          <span className="text-sm font-semibold">{block.title}</span>
          <span className="text-xs text-fg-muted">Attempt {attempt.attemptNo}{s.maxAttempts ? ` of ${s.maxAttempts}` : ''} · pass mark {s.passPercent}%{s.negativeMarking ? ` · wrong answers lose ${Math.round(s.negativeMarking * 100)}% of their marks` : ''}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-muted" aria-live="polite" data-testid="save-state">{saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'All answers saved' : 'Not saved yet'}</span>
          <Button size="sm" variant="ghost" onClick={() => { dirty.current = true; void save(); }} disabled={saved === 'saved'} data-testid="save-answers"><Save className="size-4" aria-hidden />Save</Button>
          {attempt.deadlineAt && <Countdown deadline={attempt.deadlineAt} onExpire={submit} />}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <span className="h-2 flex-1 overflow-hidden rounded-full bg-bg-subtle"><span className="block h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.round((done / qs.length) * 100)}%` }} /></span>
        <span className="text-xs tabular-nums text-fg-muted">{done} of {qs.length} answered</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_14rem]">
        {reviewing ? (
          <div className="ln-slide grid content-start gap-3" data-testid="quiz-review-answers">
            <h3 className="text-base font-semibold">Check your answers</h3>
            <ol className="grid gap-2">
              {qs.map((x, i) => (
                <li key={x.id}>
                  <button type="button" onClick={() => go(i)} className="flex w-full items-start gap-3 rounded-xl border border-border p-3 text-left text-sm hover:bg-bg-subtle">
                    <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold', answered(answers[x.id]) ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning')}>{i + 1}</span>
                    <span className="flex-1">{x.text}</span>
                    {flags.has(x.id) && <Flag className="size-4 text-warning" aria-label="Marked to check" />}
                    <span className="text-xs text-fg-muted">{answered(answers[x.id]) ? 'Answered' : x.required ? 'Not answered' : 'Optional, not answered'}</span>
                  </button>
                </li>
              ))}
            </ol>
            {missingRequired.length > 0 && <Alert tone="warning">{missingRequired.length} required question{missingRequired.length === 1 ? ' is' : 's are'} not answered. Unanswered questions get no marks.</Alert>}
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => go(index)}><ChevronLeft className="size-4" aria-hidden />Back to the questions</Button>
              <Button onClick={() => setConfirm(true)} data-testid="submit-quiz"><Send className="size-4" aria-hidden />Submit answers</Button>
            </div>
          </div>
        ) : (
          <div key={q.id} className="ln-slide grid content-start gap-4 rounded-2xl border border-border bg-bg-elevated p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-xs font-medium text-accent">Question {index + 1} of {qs.length}</span>
              <span className="flex items-center gap-2 text-xs text-fg-muted">
                {q.marks} mark{q.marks === 1 ? '' : 's'}{q.required ? '' : ' · optional'}
                <button type="button" onClick={() => setFlags((f) => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}
                  className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5', flags.has(q.id) ? 'bg-warning/15 text-warning' : 'hover:bg-bg-subtle')} aria-pressed={flags.has(q.id)}>
                  <Flag className="size-3.5" aria-hidden />{flags.has(q.id) ? 'Marked' : 'Mark to check'}
                </button>
              </span>
            </div>
            <h3 className="text-lg font-semibold leading-snug" data-testid="question-text">{q.text}</h3>
            <p className="-mt-2 text-xs text-fg-subtle">{TYPE_HINT[q.type] ?? ''}</p>
            <QuestionInput q={q} value={answers[q.id]} onChange={set} />
            {error && <Alert tone="danger">{error}</Alert>}
            <div className="flex flex-wrap justify-between gap-2 pt-1">
              <Button variant="ghost" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft className="size-4" aria-hidden />Previous</Button>
              {index < qs.length - 1
                ? <Button onClick={() => go(index + 1)} data-testid="next-question">Next<ChevronRight className="size-4" aria-hidden /></Button>
                : <Button onClick={() => { void save(); setReviewing(true); }} data-testid="review-answers"><ListChecks className="size-4" aria-hidden />Review answers</Button>}
            </div>
          </div>
        )}
        <aside className="grid content-start gap-3 rounded-2xl border border-border p-3" aria-label="Questions">
          <p className="text-xs font-medium text-fg-muted">Questions</p>
          <ol className="grid grid-cols-5 gap-1.5">
            {qs.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => go(i)} aria-current={!reviewing && i === index ? 'step' : undefined} aria-label={`Question ${i + 1}${answered(answers[x.id]) ? ', answered' : ''}${flags.has(x.id) ? ', marked' : ''}`}
                  className={cn('relative grid aspect-square w-full place-items-center rounded-lg text-xs font-semibold transition-colors',
                    !reviewing && i === index ? 'bg-accent text-accent-fg ring-2 ring-accent/40' : answered(answers[x.id]) ? 'bg-success/15 text-success' : 'bg-bg-subtle text-fg-muted hover:bg-border')}>
                  {i + 1}
                  {flags.has(x.id) && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-warning" aria-hidden />}
                </button>
              </li>
            ))}
          </ol>
          <ul className="grid gap-1 text-[0.6875rem] text-fg-muted">
            <li className="flex items-center gap-1.5"><span className="size-2.5 rounded bg-success/40" aria-hidden />Answered</li>
            <li className="flex items-center gap-1.5"><span className="size-2.5 rounded bg-bg-subtle ring-1 ring-border" aria-hidden />Not answered</li>
            <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-warning" aria-hidden />Marked to check</li>
          </ul>
          <Button size="sm" variant="secondary" onClick={() => { void save(); setReviewing(true); }}><ListChecks className="size-4" aria-hidden />Review and submit</Button>
          <Button size="sm" variant="ghost" onClick={() => { void save(); onCancel(); }}>Save and leave</Button>
        </aside>
      </div>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Submit your answers?" size="sm"
        description={missingRequired.length ? `${missingRequired.length} required question${missingRequired.length === 1 ? ' is' : 's are'} not answered and will get no marks.` : `You answered ${done} of ${qs.length} questions.`}
        footer={<>
          <Button variant="ghost" onClick={() => setConfirm(false)}>Keep working</Button>
          <Button loading={pending} onClick={submit} data-testid="confirm-submit">Yes, submit</Button>
        </>}>
        <p className="text-sm text-fg-muted">You cannot change your answers after submitting{s.maxAttempts ? `. This uses attempt ${attempt.attemptNo} of ${s.maxAttempts}` : ''}.</p>
      </Dialog>
    </div>
  );
}

/** The result after submitting: score ring, counts, and the answers when the course shows them. */
function ResultPanel({ result, canRetry, onRetry, pending }: { result: AttemptResult; canRetry: boolean; onRetry: () => void; pending: boolean }) {
  if (result.held || result.pendingReview) {
    return (
      <div className="ln-pop grid justify-items-center gap-3 rounded-2xl border border-border bg-bg-elevated p-6 text-center" data-testid="quiz-result">
        <span className="grid size-14 place-items-center rounded-full bg-info/15 text-info"><Send className="size-6" aria-hidden /></span>
        <h3 className="text-lg font-semibold">Submitted</h3>
        <p className="max-w-md text-sm text-fg-muted">{result.held && !result.pendingReview ? 'HR will share your result soon. You will get a notification.' : 'A reviewer is marking your written answers. You will get a notification with your result.'}</p>
      </div>
    );
  }
  const passed = result.passed === true;
  return (
    <div className="ln-pop grid gap-4 rounded-2xl border border-border bg-bg-elevated p-6" data-testid="quiz-result">
      {passed && <Confetti />}
      <div className="flex flex-wrap items-center gap-5">
        <ProgressRing value={result.percent ?? 0} size={120} label="Your score">
          <span className="grid leading-tight"><span className="text-2xl font-semibold tabular-nums">{result.percent ?? 0}%</span><span className="text-[0.6875rem] text-fg-muted">pass {result.passPercent}%</span></span>
        </ProgressRing>
        <div className="grid gap-1">
          <p className={cn('inline-flex items-center gap-2 text-xl font-semibold', passed ? 'text-success' : 'text-danger')}>
            {passed ? <Trophy className="size-6" aria-hidden /> : <XCircle className="size-6" aria-hidden />}{passed ? 'You passed!' : 'Not passed this time'}
          </p>
          {result.earned !== null && <p className="text-sm text-fg-muted">{result.earned} of {result.total} marks{result.penalty ? ` (${result.penalty} taken off for wrong answers)` : ''}</p>}
          {result.late && <p className="text-xs text-warning">The time limit had passed, so only the answers saved before it count.</p>}
        </div>
      </div>
      {result.correct !== null && result.correct !== undefined && (
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-success/10 p-3"><dt className="text-xs text-fg-muted">Correct</dt><dd className="text-xl font-semibold text-success">{result.correct}</dd></div>
          <div className="rounded-xl bg-danger/10 p-3"><dt className="text-xs text-fg-muted">Incorrect</dt><dd className="text-xl font-semibold text-danger">{result.incorrect}</dd></div>
          <div className="rounded-xl bg-bg-subtle p-3"><dt className="text-xs text-fg-muted">Unanswered</dt><dd className="text-xl font-semibold">{result.unanswered}</dd></div>
        </dl>
      )}
      {result.questions && (
        <ul className="grid gap-2" data-testid="quiz-review">
          {result.questions.map((q, i) => (
            <li key={q.id} className="rounded-xl border border-border p-3 text-[0.8125rem]">
              <p className="flex items-start gap-2 font-medium">
                {q.correct ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Correct" /> : q.correct === false ? <X className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Not correct" /> : <MinusCircle className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-label="Marked by a reviewer" />}
                {i + 1}. {q.text}
              </p>
              {q.answer.length > 0 && <p className="mt-1 text-xs text-fg-muted">Correct answer: {q.answer.join(', ')} · {q.earned}/{q.marks}</p>}
              {q.explanation && <p className="mt-1 text-xs text-fg-muted">{q.explanation}</p>}
            </li>
          ))}
        </ul>
      )}
      {!passed && canRetry && <Button className="w-fit" loading={pending} onClick={onRetry} data-testid="retry-quiz"><RotateCcw className="size-4" aria-hidden />Try again</Button>}
    </div>
  );
}

/** A quiz in the course: its rules and past attempts, then the attempt screen and the result. */
export function QuizRunner({ enrolmentId, block, open, locked, onView }: { enrolmentId: string; block: PlayerBlock; open: boolean; locked: boolean; onView: (v: PlayerView) => void }) {
  const [attempt, setAttempt] = useState<AttemptStart | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const s = block.settings ?? {};
  const attempts = block.attempts ?? [];
  const used = attempts.filter((a) => a.status !== 'in_progress').length;
  const waiting = attempts.some((a) => a.status === 'pending_review' || a.status === 'awaiting_result');
  const passed = block.state.passed === true;
  const left = s.maxAttempts ? Math.max(0, s.maxAttempts - used) : null;
  const canStart = open && !locked && !passed && !waiting && (left === null || left > 0) && (used === 0 || s.allowRetake !== false);
  const begin = () => start(async () => {
    setError(null);
    const r = await startAttemptAction(enrolmentId, block.id);
    if (!r.ok) { setError(r.message); return; }
    setResult(null);
    setAttempt(r.data!);
  });
  const onDone = useCallback((r: AttemptResult) => { setResult(r); setAttempt(null); onView(r.enrolment); }, [onView]);

  if (attempt) return <AttemptScreen enrolmentId={enrolmentId} block={block} attempt={attempt} onDone={onDone} onCancel={() => setAttempt(null)} />;
  return (
    <div className="grid gap-4">
      {result && <ResultPanel result={result} canRetry={canStart} onRetry={begin} pending={pending} />}
      <dl className="grid grid-cols-2 gap-2 text-[0.8125rem] sm:grid-cols-4">
        {[
          ['Questions', `${block.questionCount}${block.totalMarks ? ` · ${block.totalMarks} marks` : ''}`],
          ['Pass mark', s.passMarks != null ? `${s.passMarks}${block.totalMarks ? ` of ${block.totalMarks}` : ''} marks` : `${s.passPercent}%`],
          ['Attempts', `${used}${s.maxAttempts ? ` of ${s.maxAttempts}` : ' (no limit)'}`],
          ['Time limit', s.timeLimitMinutes ? `${s.timeLimitMinutes} min` : 'None'],
        ].map(([k, v]) => <div key={k} className="rounded-xl bg-bg-subtle p-3"><dt className="text-xs text-fg-subtle">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
      </dl>
      {!!s.negativeMarking && <p className="text-xs text-fg-muted">Wrong answers lose {Math.round(s.negativeMarking * 100)}% of the question’s marks. Leaving a question blank loses nothing.</p>}
      {s.resultRelease === 'manual' && <p className="text-xs text-fg-muted">HR shares the result after checking it.</p>}
      {attempts.length > 0 && !result && (
        <Table aria-label="Your attempts">
          <THead><TR><TH>Attempt</TH><TH>Result</TH><TH>Submitted</TH></TR></THead>
          <TBody>
            {attempts.map((a) => (
              <TR key={a.id}>
                <TD>#{a.attemptNo}</TD>
                <TD>{a.status === 'pending_review' ? <Badge tone="info">Waiting for marks</Badge> : a.status === 'awaiting_result' ? <Badge tone="info">Result coming from HR</Badge> : a.status === 'in_progress' ? <Badge>In progress</Badge>
                  : a.percent !== null ? <Badge tone={a.passed ? 'success' : 'danger'}>{a.percent}% · {a.passed ? 'Passed' : 'Not passed'}</Badge> : <Badge>Submitted</Badge>}</TD>
                <TD className="text-fg-muted">{dateLabel(a.submittedAt)}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {!result && attempts.filter((a) => a.feedback || a.remarks?.length || (a.earned != null && a.total)).slice(-3).reverse().map((a) => (
        <div key={a.id} className="grid gap-2 rounded-xl border border-border p-3 text-[0.8125rem]" data-testid="attempt-remarks">
          <p className="font-semibold">Attempt #{a.attemptNo}{a.earned != null && a.total ? ` · ${a.earned} of ${a.total} marks` : ''}</p>
          {a.feedback && <p className="whitespace-pre-line text-fg-muted">{a.feedback}</p>}
          {a.remarks?.map((r, i) => (
            <div key={i} className="rounded-lg bg-bg-subtle p-2">
              <p className="text-xs text-fg-subtle">{r.question}{r.earned != null ? ` · ${r.earned}/${r.marks}` : ''}</p>
              <p>{r.remark}</p>
            </div>
          ))}
        </div>
      ))}
      {error && <Alert tone="danger">{error}</Alert>}
      {locked ? (
        <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-bg-subtle p-4 text-sm" data-testid="assessment-locked">
          <Lock className="mt-0.5 size-5 shrink-0 text-fg-muted" aria-hidden />
          <span><span className="font-medium">Finish the learning first.</span> This quiz opens when every required learning item is done.</span>
        </div>
      ) : passed ? <Alert tone="success">You passed this quiz.</Alert>
        : waiting ? <Alert tone="info">Your answers are in. You will be told the result.</Alert>
        : !canStart && open ? <Alert tone="warning">No attempts left. Ask HR if you need another try.</Alert> : null}
      {canStart && !result && (
        <Button className="w-fit" size="lg" loading={pending} data-testid="start-quiz" onClick={begin}>
          {attempts.some((a) => a.status === 'in_progress') ? 'Continue the attempt' : used ? 'Try again' : 'Start the quiz'}<ChevronRight className="size-4" aria-hidden />
        </Button>
      )}
    </div>
  );
}
