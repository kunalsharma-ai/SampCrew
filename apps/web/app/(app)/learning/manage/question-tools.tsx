'use client';
import { AI_QUESTION_KIND_LABEL, AI_QUESTION_KINDS, QUESTION_LABEL, type AiQuestionKind, type QuizQuestion } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, Field, Input, Select, Textarea, cn } from '@crew/ui';
import { ClipboardPaste, Download, FileUp, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { generateQuestionsAction, importQuestionsTextAction } from '../actions';
import type { QuestionImport } from '../types';

type Mode = 'paste' | 'file' | 'ai';

const EXAMPLE = `1. Where is the fire assembly point? (4 marks)
a) Car park *
b) Roof
c) Basement

2. Which are classes of fire?
A. Class A
B. Class B
C. Class Z
Answer: A, B

3. Lifts are safe to use in a fire. (True/False)
Answer: False

4. Explain how you would report a hazard. (10 marks)`;

function answerText(q: QuizQuestion): string {
  if (q.type === 'true_false') return q.correct[0] === 'true' ? 'True' : q.correct[0] === 'false' ? 'False' : '';
  if (q.type === 'exact') return q.accepted.join(', ');
  if (q.type === 'matching') return q.pairs.map((p) => `${p.left} → ${p.right}`).join('; ');
  if (q.options.length) return q.correct.map((c) => q.options.find((o) => o.id === c)?.text ?? c).join(', ');
  return q.explanation ? `Model answer: ${q.explanation}` : 'Marked by a reviewer';
}

/** The questions read, for the author to check: wording, options, answer and marks; remove any they do not want. */
function Preview({ result, onChange }: { result: QuestionImport; onChange: (r: QuestionImport) => void }) {
  const total = result.questions.reduce((n, q) => n + q.marks, 0);
  return (
    <div className="grid gap-3" data-testid="question-preview">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="success">{result.questions.length} question{result.questions.length === 1 ? '' : 's'}</Badge>
        <Badge>{total} marks</Badge>
        {result.source && <span className="text-xs text-fg-muted">from {result.source}</span>}
      </div>
      {result.warnings.length > 0 && <Alert tone="warning" title="Check these before adding">{<ul className="list-disc pl-5">{result.warnings.slice(0, 12).map((w) => <li key={w}>{w}</li>)}</ul>}</Alert>}
      <ol className="grid max-h-[50vh] gap-2 overflow-y-auto pr-1">
        {result.questions.map((q, i) => (
          <li key={q.id} className="ln-rise grid gap-1 rounded-xl border border-border p-3 text-[0.8125rem]" style={{ ['--i' as string]: Math.min(i, 12) }}>
            <div className="flex items-start gap-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/10 text-[0.6875rem] font-semibold text-accent">{i + 1}</span>
              <span className="flex-1 font-medium">{q.text}</span>
              <Badge>{QUESTION_LABEL[q.type]}</Badge>
              <Input aria-label={`Marks for question ${i + 1}`} type="number" min={0.5} max={100} step={0.5} value={q.marks} className="h-7 w-16 text-xs"
                onChange={(e) => onChange({ ...result, questions: result.questions.map((x) => (x.id === q.id ? { ...x, marks: Number(e.target.value) || 1 } : x)) })} />
              <button type="button" aria-label={`Remove question ${i + 1}`} className="rounded p-1 text-fg-muted hover:bg-bg-subtle hover:text-danger" onClick={() => onChange({ ...result, questions: result.questions.filter((x) => x.id !== q.id) })}><Trash2 className="size-4" /></button>
            </div>
            {q.options.length > 0 && <ul className="ml-8 grid gap-0.5 text-xs text-fg-muted">{q.options.map((o, k) => <li key={o.id} className={cn(q.correct.includes(o.id) && 'font-medium text-success')}>{String.fromCharCode(65 + k)}. {o.text}{q.correct.includes(o.id) ? ' ✓' : ''}</li>)}</ul>}
            <p className="ml-8 text-xs text-fg-subtle">Answer: {answerText(q) || <span className="text-warning">not given</span>}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Brings questions into a quiz: paste a questionnaire, upload Word, PDF, Excel or CSV, or (when switched on) let the
 * AI draft them from the course. Nothing is added until the author has looked at the list.
 */
export function QuestionTools({ open, onClose, onAdd, ai, defaultMarks, moduleId, courseTitle, material }: {
  open: boolean; onClose: () => void; onAdd: (qs: QuizQuestion[], replace: boolean) => void; ai: { available: boolean; reason: string | null };
  defaultMarks: number; moduleId: string | null; courseTitle: string; material: string;
}) {
  const [mode, setMode] = useState<Mode>('paste');
  const [text, setText] = useState('');
  const [marks, setMarks] = useState(defaultMarks);
  const [result, setResult] = useState<QuestionImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [counts, setCounts] = useState<Partial<Record<AiQuestionKind, number>>>({ single: 5, true_false: 2, short: 1 });
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [extra, setExtra] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const reset = () => { setResult(null); setError(null); };
  const close = () => { reset(); onClose(); };

  const readFile = (f: File) => start(async () => {
    reset();
    const form = new FormData();
    form.append('file', f);
    const res = await fetch(`/learning-questions-import?defaultMarks=${marks}`, { method: 'POST', body: form }).catch(() => null);
    const json = res ? ((await res.json().catch(() => null)) as { ok: boolean; data?: QuestionImport; message?: string } | null) : null;
    if (!json?.ok || !json.data) { setError(json?.message ?? 'The file could not be read. Try again.'); return; }
    if (!json.data.questions.length) { setError('No questions were found in this file. Check that each question starts with a number, or use the Excel template.'); return; }
    setResult(json.data);
  });

  return (
    <Dialog open={open} onClose={close} size="xl" title="Add questions" description="Paste or upload your questionnaire. The wording, options, order and marks are kept, and you check everything before it is added."
      footer={result ? (
        <>
          <Button variant="ghost" onClick={reset}>Start again</Button>
          <Button variant="secondary" onClick={() => { onAdd(result.questions, true); close(); }} disabled={!result.questions.length}>Replace the quiz’s questions</Button>
          <Button onClick={() => { onAdd(result.questions, false); close(); }} disabled={!result.questions.length} data-testid="add-imported">Add {result.questions.length} question{result.questions.length === 1 ? '' : 's'}</Button>
        </>
      ) : undefined}>
      {result ? <Preview result={result} onChange={setResult} /> : (
        <div className="grid gap-4">
          <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="How to add questions">
            {([['paste', ClipboardPaste, 'Paste text'], ['file', FileUp, 'Upload a file'], ['ai', Sparkles, 'Write with AI']] as const).map(([k, Icon, label]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); reset(); }} data-testid={`questions-${k}`}
                className={cn('grid justify-items-center gap-1 rounded-xl border-2 p-3 text-xs font-medium transition-colors', mode === k ? 'border-accent bg-accent/10 text-accent' : 'border-border text-fg-muted hover:border-accent/40')}>
                <Icon className="size-5" aria-hidden />{label}
              </button>
            ))}
          </div>
          <Field label="Marks for each question" hint="Used when the questionnaire does not say" className="max-w-56">
            {(p) => <Input {...p} type="number" min={0.5} max={100} step={0.5} value={marks} onChange={(e) => setMarks(Number(e.target.value) || 1)} />}
          </Field>
          {mode === 'paste' && (
            <div className="grid gap-2">
              <Field label="Questionnaire" hint="Number each question. Put options on their own lines (a, b, c or A, B, C). Mark the right answer with * or (correct), or add a line “Answer: B”. Add “(5 marks)” to set marks.">
                {(p) => <Textarea {...p} rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} className="font-mono text-xs" data-testid="questions-text" />}
              </Field>
              <Button className="w-fit" loading={pending} disabled={text.trim().length < 5} data-testid="read-questions" onClick={() => start(async () => {
                reset();
                const r = await importQuestionsTextAction(text, marks);
                if (!r.ok) { setError(r.message); return; }
                if (!r.data!.questions.length) { setError('No questions were found. Start each question with a number, like “1.”.'); return; }
                setResult(r.data!);
              })}><Wand2 className="size-4" aria-hidden />Read the questions</Button>
            </div>
          )}
          {mode === 'file' && (
            <div className="grid gap-3">
              <button type="button" onClick={() => file.current?.click()} disabled={pending}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readFile(f); }}
                className="grid justify-items-center gap-2 rounded-2xl border-2 border-dashed border-border p-8 text-center text-sm text-fg-muted transition-colors hover:border-accent hover:bg-accent/5">
                <FileUp className="size-8 text-accent" aria-hidden />
                <span className="font-medium text-fg">{pending ? 'Reading…' : 'Drop a file here or choose one'}</span>
                <span className="text-xs">Word (.docx), PDF, Excel (.xlsx), CSV or text, up to 10 MB</span>
              </button>
              <input ref={file} type="file" className="sr-only" aria-label="Questionnaire file" data-testid="questions-file" accept=".docx,.pdf,.xlsx,.csv,.txt"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readFile(f); }} />
              <a href="/learning-question-template" className="inline-flex w-fit items-center gap-1 text-xs text-accent underline"><Download className="size-3.5" aria-hidden />Download the Excel template (one example of each kind of question)</a>
            </div>
          )}
          {mode === 'ai' && (
            ai.available ? (
              <div className="grid gap-3">
                <p className="text-xs text-fg-muted">The AI writes questions only from this course’s text, objectives and readable PDF or Word documents, plus anything you paste below. It cannot watch videos: paste a transcript or summary for those. You review every question before it is added.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {AI_QUESTION_KINDS.map((k) => (
                    <label key={k} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-[0.8125rem]">
                      {AI_QUESTION_KIND_LABEL[k]}
                      <Input aria-label={`How many ${AI_QUESTION_KIND_LABEL[k]}`} type="number" min={0} max={30} value={counts[k] ?? 0} className="h-8 w-16"
                        onChange={(e) => setCounts({ ...counts, [k]: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} />
                    </label>
                  ))}
                </div>
                <Field label="Difficulty" className="max-w-56">{(p) => <Select {...p} value={difficulty} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></Select>}</Field>
                <Field label="Extra material" hint="Optional: a transcript, notes or key points">{(p) => <Textarea {...p} rows={5} value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={60000} />}</Field>
                <Button className="w-fit" loading={pending} data-testid="generate-questions" onClick={() => start(async () => {
                  reset();
                  const r = await generateQuestionsAction({ moduleId, title: courseTitle, material: [material, extra].filter(Boolean).join('\n\n').slice(0, 60000), counts, marksEach: marks, difficulty });
                  if (!r.ok) { setError(r.message); return; }
                  setResult(r.data!);
                })}><Sparkles className="size-4" aria-hidden />Write the questions</Button>
              </div>
            ) : <Alert tone="info" title="AI question writing is off">{ai.reason ?? 'The Super Workspace can switch it on in Learning settings.'} You can paste or upload your questions instead.</Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}
