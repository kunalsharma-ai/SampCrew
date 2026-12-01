import { z } from 'zod';
import { embedUrl, isDirectMediaUrl, LEARNING_FILE_GROUP_KEYS, QUESTION_TYPES, type QuestionType, type QuizQuestion } from './learning';

/**
 * The simple Learning studio (December 2026 redesign): what an admin pastes or uploads is recognised (a YouTube link,
 * a PDF, a questionnaire in Word or Excel), questionnaires become editable questions, every enrolment gets one
 * plain-language stage, and the Learning and certificate settings. Pure rules shared by the API and the web app.
 */

// Links --------------------------------------------------------------------------------------------------------

export type LinkKind = 'video' | 'audio' | 'document' | 'presentation' | 'image' | 'external';
export interface DetectedLink {
  kind: LinkKind;
  /** youtube and vimeo play in their own players (tracked through their player API); file plays in the browser. */
  provider: 'youtube' | 'vimeo' | 'file' | 'web';
  /** Whether SampCrew can see how much of it was watched or listened to. */
  trackable: boolean;
  /** A name for "Source / platform", from the address. */
  sourceName: string;
  embed: string | null;
}

/** Works out what a pasted https link is, so the course builder can add the right kind of item. */
export function detectLink(url: string): DetectedLink | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const embed = embedUrl(u.toString());
  if (embed) {
    const youtube = embed.includes('youtube');
    return { kind: 'video', provider: youtube ? 'youtube' : 'vimeo', trackable: true, sourceName: youtube ? 'YouTube' : 'Vimeo', embed };
  }
  const path = u.pathname.toLowerCase();
  const site = host.split('.').slice(-2, -1)[0] ?? host;
  const name = site.charAt(0).toUpperCase() + site.slice(1);
  if (isDirectMediaUrl(u.toString())) {
    const audio = /\.(mp3|m4a|wav|ogg|oga|aac)$/.test(path);
    return { kind: audio ? 'audio' : 'video', provider: 'file', trackable: true, sourceName: name, embed: null };
  }
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(path)) return { kind: 'image', provider: 'file', trackable: false, sourceName: name, embed: null };
  if (/\.(pptx?|key|odp)$/.test(path)) return { kind: 'presentation', provider: 'file', trackable: false, sourceName: name, embed: null };
  if (/\.(pdf|docx?|xlsx?|csv|txt|zip|odt|ods)$/.test(path) || host === 'docs.google.com') return { kind: 'document', provider: 'file', trackable: false, sourceName: host === 'docs.google.com' ? 'Google Docs' : name, embed: null };
  // Other video sites (Loom, Wistia, Dailymotion, an LMS...) open in a new tab and the learner confirms they watched.
  const videoSite = /(loom\.com|wistia\.(com|net)|dailymotion\.com|vimeo\.com|ted\.com|youtube\.com|twitch\.tv|facebook\.com|instagram\.com|linkedin\.com\/learning|udemy\.com|coursera\.org)/.test(host + u.pathname);
  return { kind: videoSite ? 'video' : 'external', provider: 'web', trackable: false, sourceName: name, embed: null };
}

// Watching ------------------------------------------------------------------------------------------------------

/**
 * Advances how far a learner has really watched: playback moving forward in small steps counts; a jump ahead (a
 * skip) does not. `furthest` is the furthest second reached by watching, `last` the previous position.
 */
export function advanceWatch(state: { furthest: number; last: number }, current: number): { furthest: number; last: number; watched: number; skipped: boolean } {
  const step = current - state.last;
  if (step > 0 && step < 2.5) return { furthest: Math.max(state.furthest, current), last: current, watched: step, skipped: false };
  return { furthest: state.furthest, last: current, watched: 0, skipped: step >= 2.5 && current > state.furthest + 1 };
}

/** Which required chapters a learner has reached by watching (a chapter counts once its start is passed and it ran to the next). */
export function chaptersWatched(chapters: { at: number; required: boolean }[], furthestSeconds: number, duration: number): number[] {
  return chapters
    .map((c, i) => ({ i, end: chapters[i + 1]?.at ?? duration }))
    .filter((x) => furthestSeconds >= Math.max(0, x.end - 2))
    .map((x) => x.i);
}

/** "12:05" or "1:02:03" for a number of seconds; and back. */
export function formatTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}
export function parseTimestamp(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(t)) return null;
  return t.split(':').map(Number).reduce((n, x) => n * 60 + x, 0);
}

/** Chapters written one per line: "0:00 Introduction", "05:30 - Fire exits", "1:02:00 Summary (optional)". */
export function parseChapters(text: string): { at: number; title: string; required: boolean }[] {
  const out: { at: number; title: string; required: boolean }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d{1,3}(?::\d{1,2}){1,2})\s*[-–—:.)]?\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    const at = parseTimestamp(m[1]!);
    if (at === null) continue;
    const optional = /\((optional|skip)\)\s*$/i.test(m[2]!);
    out.push({ at, title: m[2]!.replace(/\((optional|skip)\)\s*$/i, '').trim().slice(0, 160) || `Chapter ${out.length + 1}`, required: !optional });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Questionnaire import ------------------------------------------------------------------------------------------

export interface QuestionImportResult {
  questions: QuizQuestion[];
  /** Things the admin should check: a question without a marked answer, an option list too short, and so on. */
  warnings: string[];
}

const QUESTION_START = /^\s*(?:q(?:uestion)?\s*\.?\s*(\d{1,3})\s*[:.)\-–]?|(\d{1,3})\s*[.)]|(\d{1,3})\s*[:\-–]\s)\s*(.*)$/i;
const OPTION_LINE = /^\s*(?:\(([a-hA-H])\)|([a-hA-H])\s*[.)\]:-]|\[([a-hA-H])\]|([•\-*○●◯□☐]))\s+(.+)$/;
const ANSWER_LINE = /^\s*(?:correct\s+answer|answer(?:\s*key)?|ans|key|solution)\s*[:\-–=]\s*(.+)$/i;
const MARKS_LINE = /^\s*(?:marks?|points?|score)\s*[:\-–=]\s*(\d+(?:\.\d+)?)\s*$/i;
const TYPE_LINE = /^\s*(?:type|question\s*type)\s*[:\-–=]\s*(.+)$/i;
const EXPLAIN_LINE = /^\s*(?:explanation|reason|why)\s*[:\-–=]\s*(.+)$/i;
const INLINE_MARKS = /\s*[([{]\s*(\d+(?:\.\d+)?)\s*(?:marks?|points?|pts?|m)\s*[)\]}]\s*$/i;
const CORRECT_FLAG = /\s*(?:\*+|\((?:correct|right|answer|✓)\)|\[(?:correct|x|✓)\]|✓|✔)\s*$/i;

/** Maps a written type ("MCQ", "descriptive", "true/false"...) to a question type. */
export function questionTypeFrom(text: string): QuestionType | null {
  const t = text.trim().toLowerCase().replace(/[^a-z/ ]+/g, ' ').replace(/\s+/g, ' ');
  if (!t) return null;
  if ((QUESTION_TYPES as readonly string[]).includes(t.replace(/ /g, '_'))) return t.replace(/ /g, '_') as QuestionType;
  if (/true ?\/? ?false|^tf$|^t f$|yes ?\/? ?no/.test(t)) return 'true_false';
  if (/multi(ple)? ?(select|answer|response)|checkbox|select all|msq/.test(t)) return 'multiple';
  if (/mcq|multiple ?choice|single ?(choice|answer)|objective|radio|close/.test(t)) return 'single';
  if (/scenario|case/.test(t)) return 'scenario';
  if (/match/.test(t)) return 'matching';
  if (/fill|exact|one ?word|blank/.test(t)) return 'exact';
  if (/practical|task|project|hands/.test(t)) return 'practical';
  if (/short/.test(t)) return 'short';
  if (/long|descriptive|essay|open|subjective|paragraph|explain/.test(t)) return 'long';
  return null;
}

interface Draft {
  text: string[];
  options: { text: string; correct: boolean }[];
  answer: string | null;
  marks: number | null;
  type: QuestionType | null;
  explanation: string;
}

const letterIndex = (s: string) => 'abcdefgh'.indexOf(s.toLowerCase());

/** Turns one drafted question into a question, or explains why it cannot. */
function finish(d: Draft, n: number, defaultMarks: number, warnings: string[]): QuizQuestion | null {
  let text = d.text.join(' ').replace(/\s+/g, ' ').trim();
  let marks = d.marks;
  const im = INLINE_MARKS.exec(text);
  if (im) {
    marks ??= Number(im[1]);
    text = text.slice(0, im.index).trim();
  }
  if (!text) return null;
  const base = { id: `q${n}`, text: text.slice(0, 2000), scenario: '', explanation: d.explanation.slice(0, 2000), marks: Math.min(100, Math.max(0.5, marks ?? defaultMarks)), difficulty: 'medium' as const, required: true, accepted: [] as string[], pairs: [] as { left: string; right: string }[] };
  const answerTokens = (d.answer ?? '').split(/[,;&/]|\band\b/i).map((x) => x.trim()).filter(Boolean);
  // True / false: two options True and False, an answer of true/false, or a "true/false" type.
  const tfOptions = d.options.length === 2 && d.options.every((o) => /^(true|false)$/i.test(o.text.trim()));
  const tfAnswer = /^(true|false|t|f)$/i.test((d.answer ?? '').trim());
  if (d.type === 'true_false' || tfOptions || (!d.options.length && tfAnswer)) {
    const flagged = d.options.find((o) => o.correct)?.text;
    const v = (flagged ?? d.answer ?? '').trim().toLowerCase();
    const correct = v.startsWith('t') ? 'true' : v.startsWith('f') ? 'false' : null;
    if (!correct) warnings.push(`Question ${n}: mark whether the statement is true or false`);
    return { ...base, type: 'true_false', options: [], correct: correct ? [correct] : [] };
  }
  if (d.options.length) {
    const options = d.options.slice(0, 12).map((o, i) => ({ id: 'abcdefghijkl'[i]!, text: o.text.trim().slice(0, 500) }));
    let correct = d.options.map((o, i) => (o.correct ? options[i]!.id : null)).filter((x): x is string => !!x);
    if (!correct.length && answerTokens.length) {
      correct = answerTokens.map((tok) => {
        const byLetter = /^\(?([a-l])\)?\.?$/i.exec(tok);
        if (byLetter && letterIndex(byLetter[1]!) >= 0 && letterIndex(byLetter[1]!) < options.length) return options[letterIndex(byLetter[1]!)]!.id;
        const byNumber = /^\d{1,2}$/.test(tok) ? Number(tok) - 1 : -1;
        if (byNumber >= 0 && byNumber < options.length) return options[byNumber]!.id;
        return options.find((o) => o.text.toLowerCase() === tok.toLowerCase())?.id ?? null;
      }).filter((x): x is string => !!x);
    }
    correct = [...new Set(correct)];
    const type: QuestionType = d.type === 'multiple' || correct.length > 1 ? 'multiple' : d.type === 'scenario' ? 'scenario' : 'single';
    if (options.length < 2) warnings.push(`Question ${n}: add at least two answer options`);
    if (!correct.length) warnings.push(`Question ${n}: mark the correct answer`);
    return { ...base, type, options, correct, scenario: type === 'scenario' ? text.slice(0, 4000) : '' };
  }
  // No options: a written answer. A one-word answer given makes it a typed exact answer, unless a type says otherwise.
  if (d.type === 'exact' || (!d.type && d.answer && d.answer.trim().split(/\s+/).length <= 3)) {
    return { ...base, type: 'exact', options: [], correct: [], accepted: answerTokens.length ? answerTokens.slice(0, 10).map((x) => x.slice(0, 200)) : [d.answer!.trim().slice(0, 200)] };
  }
  const type: QuestionType = d.type && ['short', 'long', 'practical'].includes(d.type) ? d.type : 'long';
  return { ...base, type, options: [], correct: [], explanation: [base.explanation, d.answer ? `Model answer: ${d.answer}` : ''].filter(Boolean).join('\n').slice(0, 2000) };
}

/**
 * Reads a questionnaire written in plain text (pasted, or taken from a Word, PDF or text file) into questions,
 * keeping each question's wording, its options in order, and its marks. Understands the usual layouts:
 *
 *   1. Where is the fire exit? (10 marks)        Q2) Explain the evacuation plan.  [5 marks]
 *   a) Car park *                                 Type: descriptive
 *   b) Roof                                       Answer: Leave by the stairs ...
 *   Answer: a
 *
 * Correct options can be marked with *, (correct) or ✓, or named on an "Answer:" line by letter, number or text.
 * Questions without options become written answers (descriptive, or short / practical when the type says so).
 */
export function parseQuestionText(raw: string, defaultMarks = 1): QuestionImportResult {
  const warnings: string[] = [];
  const lines = raw.replace(/\r\n?/g, '\n').replace(/ /g, ' ').split('\n');
  const drafts: Draft[] = [];
  let d: Draft | null = null;
  const fresh = (text: string): Draft => ({ text: text ? [text] : [], options: [], answer: null, marks: null, type: null, explanation: '' });
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const q = QUESTION_START.exec(line);
    const opt = OPTION_LINE.exec(line);
    // "a) ..." could also be a question numbered by letter; options only count inside a question.
    if (q && !(d && opt && !q[1] && !q[2] && !q[3])) {
      if (d) drafts.push(d);
      d = fresh(q[4]!.trim());
      continue;
    }
    if (!d) {
      // Text before the first numbered question: a question when it ends with "?", otherwise a heading to skip.
      if (/\?\s*(\(\d+.*\))?$/.test(line)) d = fresh(line);
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = ANSWER_LINE.exec(line))) d.answer = m[1]!.trim();
    else if ((m = MARKS_LINE.exec(line))) d.marks = Number(m[1]);
    else if ((m = TYPE_LINE.exec(line))) d.type = questionTypeFrom(m[1]!);
    else if ((m = EXPLAIN_LINE.exec(line))) d.explanation = m[1]!.trim();
    else if (opt) {
      let text = opt[5]!.trim();
      const flagged = CORRECT_FLAG.test(text);
      text = text.replace(CORRECT_FLAG, '').trim();
      if (text) d.options.push({ text, correct: flagged });
    } else if (d.options.length === 0 && d.answer === null) d.text.push(line);
    else if (d.answer !== null) d.answer = `${d.answer} ${line}`;
  }
  if (d) drafts.push(d);
  const questions: QuizQuestion[] = [];
  for (const draft of drafts) {
    const q = finish(draft, questions.length + 1, defaultMarks, warnings);
    if (q) questions.push(q);
  }
  if (!questions.length) warnings.push('No questions were found. Number each question (1. 2. 3.) and put its options on their own lines (a) b) c)).');
  return { questions: questions.slice(0, 100), warnings };
}

/** The columns of the Excel questionnaire template, in order. */
export const QUESTION_SHEET_COLUMNS = ['Question', 'Type', 'Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Option F', 'Correct answer', 'Marks', 'Explanation'] as const;

/**
 * Reads questions from a spreadsheet (the first sheet). The first row names the columns: Question, Type, Option A-F
 * (or Options, separated by |), Correct answer (letters, numbers or the option text; several separated by commas),
 * Marks and Explanation. Column names are matched loosely; missing columns are fine.
 */
export function questionsFromSheet(rows: string[][], defaultMarks = 1): QuestionImportResult {
  const warnings: string[] = [];
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const col = (...names: RegExp[]) => header.findIndex((h) => names.some((n) => n.test(h)));
  const qi = col(/^(question|questions|question text|q)$/, /question/);
  if (qi < 0) return { questions: [], warnings: ['The first row must name the columns. Put the questions in a column called "Question" (download the template to see the layout).'] };
  const ti = col(/type/);
  const ai = col(/correct|answer|key/);
  const mi = col(/mark|point|score/);
  const ei = col(/explanation|reason|why/);
  const oi = header.map((h, i) => (/^option|^choice|^[a-h]$/.test(h) && !/correct/.test(h) ? i : -1)).filter((i) => i >= 0);
  const lines: string[] = [];
  let n = 0;
  for (const row of rows.slice(1)) {
    const text = (row[qi] ?? '').trim();
    if (!text) continue;
    n++;
    lines.push(`${n}. ${text}`);
    if (ti >= 0 && row[ti]?.trim()) lines.push(`Type: ${row[ti]!.trim()}`);
    const opts = oi.length === 1 && (row[oi[0]!] ?? '').includes('|') ? (row[oi[0]!] ?? '').split('|') : oi.map((i) => row[i] ?? '');
    opts.map((o) => o.trim()).filter(Boolean).forEach((o, k) => lines.push(`${'abcdefgh'[k]}) ${o}`));
    if (ai >= 0 && row[ai]?.trim()) lines.push(`Answer: ${row[ai]!.trim()}`);
    if (mi >= 0 && row[mi]?.trim() && !Number.isNaN(Number(row[mi]))) lines.push(`Marks: ${Number(row[mi])}`);
    if (ei >= 0 && row[ei]?.trim()) lines.push(`Explanation: ${row[ei]!.trim().replace(/\n/g, ' ')}`);
  }
  const r = parseQuestionText(lines.join('\n'), defaultMarks);
  return { questions: r.questions, warnings: [...warnings, ...r.warnings] };
}

export const importTextInput = z.object({
  text: z.string().trim().min(5, 'Paste the questionnaire').max(200_000),
  defaultMarks: z.number().min(0.5).max(100).default(1),
}).strict();

// AI questions --------------------------------------------------------------------------------------------------

export const AI_QUESTION_KINDS = ['single', 'multiple', 'true_false', 'short', 'long', 'practical', 'scenario'] as const;
export type AiQuestionKind = (typeof AI_QUESTION_KINDS)[number];
export const AI_QUESTION_KIND_LABEL: Record<AiQuestionKind, string> = {
  single: 'Multiple choice', multiple: 'Multiple select', true_false: 'True / false', short: 'Short answer', long: 'Descriptive', practical: 'Practical assignment', scenario: 'Scenario-based',
};

export const generateQuestionsInput = z.object({
  /** The course whose material (description, objectives, text items and readable uploaded documents) is used. */
  moduleId: z.uuid().nullable().default(null),
  /** Extra material pasted by the admin, and the learning objectives. */
  material: z.string().trim().max(60_000).default(''),
  objectives: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  title: z.string().trim().max(200).default(''),
  /** How many questions of each kind. */
  counts: z.partialRecord(z.enum(AI_QUESTION_KINDS), z.number().int().min(0).max(30)).refine((c) => Object.values(c).reduce((n, x) => n + (x ?? 0), 0) >= 1, 'Ask for at least one question')
    .refine((c) => Object.values(c).reduce((n, x) => n + (x ?? 0), 0) <= 50, 'Ask for at most 50 questions at a time'),
  marksEach: z.number().min(0.5).max(100).default(10),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
}).strict();
export type GenerateQuestionsInput = z.infer<typeof generateQuestionsInput>;

/**
 * Reads the questions a model wrote (a JSON array, possibly inside a ```json block) into checked questions. Anything
 * that does not fit is dropped with a warning, so the admin only ever reviews valid questions.
 */
export function questionsFromAi(text: string, marksEach: number): QuestionImportResult {
  const warnings: string[] = [];
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return { questions: [], warnings: ['The AI did not return questions. Try again, or add more learning material.'] };
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return { questions: [], warnings: ['The AI answer could not be read. Try again.'] };
  }
  if (!Array.isArray(raw)) return { questions: [], warnings: ['The AI did not return a list of questions.'] };
  const questions: QuizQuestion[] = [];
  for (const [i, item] of raw.slice(0, 60).entries()) {
    const x = (item ?? {}) as Record<string, unknown>;
    const type = questionTypeFrom(String(x.type ?? '')) ?? 'single';
    const opts = Array.isArray(x.options) ? x.options.map((o) => String(o ?? '').trim()).filter(Boolean).slice(0, 12) : [];
    const answers = (Array.isArray(x.correct) ? x.correct : x.correct !== undefined && x.correct !== null ? [x.correct] : []).map((c) => String(c));
    const n = questions.length + 1;
    const base = {
      id: `q${n}`, text: String(x.question ?? x.text ?? '').trim().slice(0, 2000), scenario: String(x.scenario ?? '').trim().slice(0, 4000), explanation: String(x.explanation ?? '').trim().slice(0, 2000),
      marks: marksEach, difficulty: (['easy', 'medium', 'hard'].includes(String(x.difficulty)) ? x.difficulty : 'medium') as 'easy' | 'medium' | 'hard', required: true, accepted: [] as string[], pairs: [] as { left: string; right: string }[],
    };
    if (!base.text) {
      warnings.push(`Item ${i + 1} had no question text and was left out`);
      continue;
    }
    if (type === 'true_false') {
      const v = (answers[0] ?? '').toLowerCase();
      questions.push({ ...base, type, options: [], correct: v.startsWith('t') ? ['true'] : v.startsWith('f') ? ['false'] : [] });
    } else if (type === 'single' || type === 'multiple' || type === 'scenario') {
      if (opts.length < 2) {
        warnings.push(`Item ${i + 1} had fewer than two options and was left out`);
        continue;
      }
      const options = opts.map((t, k) => ({ id: 'abcdefghijkl'[k]!, text: t.slice(0, 500) }));
      const correct = [...new Set(answers.map((a) => {
        if (/^\d+$/.test(a) && Number(a) < options.length) return options[Number(a)]!.id;
        if (/^[a-l]$/i.test(a)) return options[letterIndex(a)]?.id ?? null;
        return options.find((o) => o.text.toLowerCase() === a.toLowerCase())?.id ?? null;
      }).filter((v): v is string => !!v))];
      if (!correct.length) warnings.push(`Question ${n}: the AI did not mark a correct answer, choose one`);
      questions.push({ ...base, type: type === 'single' && correct.length > 1 ? 'multiple' : type, options, correct, scenario: type === 'scenario' ? base.scenario || base.text : '' });
    } else {
      const t: QuestionType = ['short', 'long', 'practical'].includes(type) ? type : 'long';
      questions.push({ ...base, type: t, options: [], correct: [], explanation: [base.explanation, answers[0] ? `Model answer: ${answers[0]}` : ''].filter(Boolean).join('\n').slice(0, 2000) });
    }
  }
  return { questions, warnings };
}

export const aiMarkSuggestion = z.object({ questionId: z.string(), marks: z.number().min(0), reason: z.string() });
export type AiMarkSuggestion = z.infer<typeof aiMarkSuggestion>;

// Stages ---------------------------------------------------------------------------------------------------------

/** One plain stage for an enrolment, shown on cards, in My Tasks and in reports. */
export const LEARNING_STAGES = ['not_started', 'in_progress', 'learning_completed', 'assessment_pending', 'submitted', 'passed', 'failed', 'completed', 'overdue', 'cancelled'] as const;
export type LearningStage = (typeof LEARNING_STAGES)[number];
export const LEARNING_STAGE_LABEL: Record<LearningStage, string> = {
  not_started: 'Not started', in_progress: 'In progress', learning_completed: 'Learning completed', assessment_pending: 'Assignment pending', submitted: 'Submitted',
  passed: 'Passed', failed: 'Failed', completed: 'Completed', overdue: 'Overdue', cancelled: 'Cancelled',
};

/**
 * The stage of an enrolment from its record: overdue wins while it is open; a finished module is passed (or just
 * completed when it had nothing to pass); an assessment waiting for marks is submitted; a used-up assessment is failed.
 */
export function learningStage(e: {
  status: string; dueOn: string | null; today: string; progressPercent: number; contentDone: boolean; hasAssessment: boolean;
  submitted: boolean; passed: boolean | null; failedOut: boolean;
  /** The latest marked try failed (another try is still allowed): shown as failed until they try again. */
  failedLatest?: boolean;
}): LearningStage {
  if (e.status === 'cancelled') return 'cancelled';
  if (e.status === 'completed') return e.passed === false ? 'failed' : e.hasAssessment ? 'passed' : 'completed';
  if (e.failedOut) return 'failed';
  if (e.submitted) return 'submitted';
  if (e.failedLatest) return 'failed';
  if (e.dueOn && e.dueOn < e.today) return 'overdue';
  if (e.contentDone && e.hasAssessment) return 'assessment_pending';
  if (e.contentDone) return 'learning_completed';
  if (e.status === 'in_progress' || e.progressPercent > 0) return 'in_progress';
  return 'not_started';
}

/** The My Tasks status that follows each stage (tasks have their own, smaller set). */
export function taskStatusForStage(stage: LearningStage): 'new' | 'in_progress' | 'pending_review' | 'completed' | 'cancelled' | 'reopened' {
  switch (stage) {
    case 'not_started': case 'overdue': return 'new';
    case 'submitted': return 'pending_review';
    case 'passed': case 'completed': return 'completed';
    case 'cancelled': return 'cancelled';
    case 'failed': return 'reopened';
    default: return 'in_progress';
  }
}

// Settings -------------------------------------------------------------------------------------------------------

/** Learning settings for the whole company (Super Workspace). Defaults apply to new courses; limits to every upload. */
export const learningSettingsInput = z.object({
  defaults: z.object({
    passPercent: z.number().int().min(0).max(100).default(70),
    maxAttempts: z.number().int().min(0).max(20).default(3),
    timeLimitMinutes: z.number().int().min(0).max(600).default(0),
    marksPerQuestion: z.number().min(0.5).max(100).default(10),
    certificate: z.boolean().default(true),
    gateAssessment: z.boolean().default(true),
    resultRelease: z.enum(['auto', 'manual']).default('auto'),
    dueDays: z.number().int().min(1).max(365).nullable().default(14),
  }).default({ passPercent: 70, maxAttempts: 3, timeLimitMinutes: 0, marksPerQuestion: 10, certificate: true, gateAssessment: true, resultRelease: 'auto', dueDays: 14 }),
  /** File groups people may upload as learning content. */
  fileGroups: z.array(z.enum(LEARNING_FILE_GROUP_KEYS as [string, ...string[]])).min(1, 'Allow at least one kind of file').default([...LEARNING_FILE_GROUP_KEYS]),
  /** Upload size limit in MB (at most 50). */
  maxUploadMb: z.number().int().min(1).max(50).default(50),
  /** Let admins ask the SampCrew AI to write questions, and to suggest marks for written answers. */
  aiQuestions: z.boolean().default(false),
  aiMarking: z.boolean().default(false),
  reminders: z.object({
    /** Days before the due date to remind; 0: no early reminder. */
    dueSoonDays: z.number().int().min(0).max(30).default(3),
    overdue: z.boolean().default(true),
    /** Remind people whose learning is done but whose assignment is not, after this many days; 0: off. */
    pendingAssessmentDays: z.number().int().min(0).max(30).default(2),
    /** Remind people who failed and can try again. */
    retake: z.boolean().default(true),
  }).default({ dueSoonDays: 3, overdue: true, pendingAssessmentDays: 2, retake: true }),
  /** Tell the course creator (and HR of the person's HR Workspace) about completions and submissions. */
  notifyCreator: z.boolean().default(true),
}).strict();
export type LearningSettings = z.infer<typeof learningSettingsInput>;
export const DEFAULT_LEARNING_SETTINGS: LearningSettings = learningSettingsInput.parse({});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1F3A93');

export const CERTIFICATE_LAYOUTS = ['classic', 'modern', 'elegant'] as const;
export type CertificateLayout = (typeof CERTIFICATE_LAYOUTS)[number];
export const CERTIFICATE_LAYOUT_LABEL: Record<CertificateLayout, string> = { classic: 'Classic (framed)', modern: 'Modern (side band)', elegant: 'Elegant (centred seal)' };

/** The company's certificate design. Empty company name: the workspace name. No logo: the email-signature logo. */
export const certificateSettingsInput = z.object({
  companyName: z.string().trim().max(120).default(''),
  title: z.string().trim().min(3).max(80).default('Certificate of Completion'),
  /** The line above the person's name, and the text after it ({course}, {score}, {date} are filled in). */
  presentedText: z.string().trim().max(120).default('This is proudly presented to'),
  bodyText: z.string().trim().max(400).default('for successfully completing {course} with a score of {score}.'),
  primaryColor: hex.nullable().default(null),
  accentColor: hex.default('#C9A227'),
  layout: z.enum(CERTIFICATE_LAYOUTS).default('classic'),
  signatoryName: z.string().trim().max(120).default(''),
  signatoryTitle: z.string().trim().max(120).default(''),
  /** Uploaded in Learning settings (learning_files, purpose branding). */
  logoFileId: z.uuid().nullable().default(null),
  signatureFileId: z.uuid().nullable().default(null),
  showScore: z.boolean().default(true),
}).strict();
export type CertificateSettings = z.infer<typeof certificateSettingsInput>;
export const DEFAULT_CERTIFICATE_SETTINGS: CertificateSettings = certificateSettingsInput.parse({});

/** Fills {course}, {score}, {marks}, {date}, {name}, {category} and {subject} in certificate text. */
export function certificateText(template: string, v: { course: string; score: number | null; date: string; name: string; category: string; marks?: string | null; subject?: string }): string {
  return template
    .replace(/\{marks\}/g, v.marks ?? (v.score === null ? '' : `${v.score}%`))
    .replace(/\{subject\}/g, v.subject || v.category)
    .replace(/\{course\}/g, v.course)
    .replace(/\{score\}/g, v.score === null ? 'distinction' : `${v.score}%`)
    .replace(/\{date\}/g, v.date)
    .replace(/\{name\}/g, v.name)
    .replace(/\{category\}/g, v.category)
    .replace(/ with a score of distinction/g, '');
}

/** A certificate as the public verification page shows it (no employee code or anything else private). */
export interface CertificateVerification {
  valid: boolean;
  revoked: boolean;
  certificateNo: string;
  employeeName: string;
  courseTitle: string;
  category: string;
  companyName: string;
  completedOn: string;
  scorePercent: number | null;
  issuedAt: string;
  revokedAt: string | null;
}
