import { Injectable, Logger } from '@nestjs/common';
import {
  AI_QUESTION_KIND_LABEL, type CertificateSettings, certificateSettingsInput, type GenerateQuestionsInput, type LearningSettings, learningSettingsInput, MANUAL_QUESTION_TYPES,
  parseQuestionText, QUESTION_SHEET_COLUMNS, questionsFromAi, questionsFromSheet, type QuestionImportResult, type QuizAnswers,
} from '@crew/contracts';
import { strFromU8, unzipSync } from 'fflate';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { readXlsx, toXlsx } from '../../platform/export/tabular';
import { Errors } from '../../platform/http/errors';
import { StorageService } from '../../platform/storage/storage.service';
import { AiGatewayService } from '../ai/ai-gateway.service';
import type { UploadedFile } from '../documents/documents.service';
import { learningAccess } from './learning-access';
import { type Doc, parseBlocks, versionOf } from './learning-common';
import { loadLearningSettings } from './learning-links';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const QUESTION_FILE_TYPES = [WORD, XLSX, 'application/pdf', 'text/plain', 'text/csv', 'application/vnd.ms-excel'];
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

/**
 * The text of a Word document, one paragraph per line. Word's automatic numbering is not in the text, so numbered
 * paragraphs get their number back ("1. ") and the level below gets letters ("a) "), the way the author sees them.
 */
export function docxText(buf: Buffer): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buf), { filter: (f) => f.name === 'word/document.xml' });
  } catch {
    throw Errors.badRequest('unreadable_file', 'This Word file could not be opened. Save it again as .docx and retry.');
  }
  const xml = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : '';
  if (!xml) throw Errors.badRequest('unreadable_file', 'This Word file has no text.');
  const counters = new Map<string, number[]>();
  const lines: string[] = [];
  for (const p of xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []) {
    const text = unesc((p.match(/<w:t\b[^>]*>[\s\S]*?<\/w:t>|<w:tab\/>|<w:br\/>/g) ?? []).map((t) => (t === '<w:tab/>' ? ' ' : t === '<w:br/>' ? '\n' : t.replace(/<[^>]+>/g, ''))).join('')).trim();
    if (!text) continue;
    const num = /<w:numPr>[\s\S]*?<w:ilvl w:val="(\d+)"\/>[\s\S]*?<w:numId w:val="(\d+)"\/>/.exec(p) ?? /<w:numPr>[\s\S]*?<w:numId w:val="(\d+)"\/>/.exec(p);
    if (num && num.length === 3) {
      const level = Number(num[1]);
      const list = counters.get(num[2]!) ?? [];
      list[level] = (list[level] ?? 0) + 1;
      list.length = level + 1;
      counters.set(num[2]!, list);
      const n = list[level]!;
      lines.push(level === 0 ? `${n}. ${text}` : `${'abcdefghijkl'[(n - 1) % 12]}) ${text}`);
    } else lines.push(text);
  }
  return lines.join('\n');
}

/** The text of a PDF, line by line (scanned PDFs have no text: the admin is told to paste it instead). */
export async function pdfText(buf: Buffer): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join('\n') : text;
  } catch {
    throw Errors.badRequest('unreadable_file', 'This PDF could not be read. If it is a scan, copy the questions and paste them instead.');
  }
}

/**
 * The Learning studio: company Learning settings and certificate design, reading questionnaires (pasted, Word, PDF,
 * Excel, CSV) into editable questions, and the optional SampCrew AI helpers (writing questions from the course
 * material, suggesting marks for written answers). Nothing here saves questions: the admin reviews them in the
 * course builder and saves the course.
 */
@Injectable()
export class LearningStudioService {
  private readonly logger = new Logger('LearningStudio');

  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly ai: AiGatewayService,
  ) {}

  private async access(tx: TenantTx) {
    return learningAccess(tx, await this.authz.subject(tx));
  }

  // Settings ------------------------------------------------------------------------------------------------------

  /** Settings everyone who builds courses needs (defaults, allowed files, AI availability); the Super Workspace can change them. */
  settings() {
    return this.db.tenant(async (tx) => {
      const a = await this.access(tx);
      a.require('view');
      const { settings, certificate } = await loadLearningSettings(tx);
      const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1, brand_color: 1 } });
      const sig = await tx.collection('signature_settings').findOne({}, { projection: { logo_key: 1, brand_color: 1 } });
      const ai = await this.ai.availability(tx, 'learning_assist');
      return {
        settings, certificate, canEdit: a.isSuper,
        // What a certificate falls back to when nothing is set here.
        company: { name: (tenant?.name as string) ?? '', brandColor: (tenant?.brand_color as string | null) ?? (sig?.brand_color as string | null) ?? '#1F3A93', signatureLogo: !!sig?.logo_key },
        ai: { available: ai.available, reason: ai.reason, questions: settings.aiQuestions && ai.available, marking: settings.aiMarking && ai.available },
      };
    });
  }

  saveSettings(input: LearningSettings) {
    return this.db.tenant(async (tx) => {
      const a = await this.access(tx);
      if (!a.isSuper) throw Errors.forbiddenCode('learning_permission', 'Only the Super Workspace changes Learning settings.');
      const s = learningSettingsInput.parse(input);
      const before = await loadLearningSettings(tx);
      await tx.collection('learning_settings').upsert({}, { settings: s, certificate: before.certificate, updated_by_membership_id: a.subject.membershipId }, { $set: { settings: s, updated_by_membership_id: a.subject.membershipId } });
      // The AI switches of Learning are the "Learning assistant" AI feature of the workspace.
      const aiRow = await tx.collection('ai_settings').findOne({});
      const features = { ...((aiRow?.features as Doc | undefined) ?? {}), learning_assist: s.aiQuestions || s.aiMarking };
      await tx.collection('ai_settings').upsert({}, { features, prompt_log_days: (aiRow?.prompt_log_days as number | undefined) ?? 90, updated_by_membership_id: a.subject.membershipId }, { $set: { features } });
      await this.audit.record(tx, { action: 'learning.settings_changed', resourceType: 'learning_settings', changes: { before: before.settings, after: s } });
      return { settings: s };
    });
  }

  saveCertificate(input: CertificateSettings) {
    return this.db.tenant(async (tx) => {
      const a = await this.access(tx);
      if (!a.isSuper) throw Errors.forbiddenCode('learning_permission', 'Only the Super Workspace sets the certificate design.');
      const c = certificateSettingsInput.parse(input);
      for (const id of [c.logoFileId, c.signatureFileId].filter((x): x is string => !!x)) {
        if (!(await tx.collection('learning_files').exists({ id, purpose: 'branding' }))) throw Errors.badRequest('unknown_file', 'Upload the image again');
      }
      const before = await loadLearningSettings(tx);
      await tx.collection('learning_settings').upsert({}, { settings: before.settings, certificate: c, updated_by_membership_id: a.subject.membershipId }, { $set: { certificate: c, updated_by_membership_id: a.subject.membershipId } });
      await this.audit.record(tx, { action: 'learning.certificate_design_changed', resourceType: 'learning_settings', changes: { before: before.certificate, after: c } });
      return { certificate: c };
    });
  }

  // Questionnaires --------------------------------------------------------------------------------------------------

  private async needAuthor(tx: TenantTx) {
    const a = await this.access(tx);
    if (!(a.has('quiz') || a.has('assignment'))) throw Errors.forbiddenCode('learning_permission', 'Your Super Workspace has not let you create assessments.');
    return a;
  }

  importText(text: string, defaultMarks: number): Promise<QuestionImportResult> {
    return this.db.tenant(async (tx) => {
      await this.needAuthor(tx);
      return parseQuestionText(text, defaultMarks);
    });
  }

  /** Reads a questionnaire file into questions for review. The file itself is not kept. */
  async importFile(file: UploadedFile | undefined, defaultMarks: number): Promise<QuestionImportResult & { source: string }> {
    if (!file) throw Errors.badRequest('no_file', 'Choose a file');
    await this.db.tenant((tx) => this.needAuthor(tx));
    const name = file.originalname.toLowerCase();
    const type = name.endsWith('.csv') ? 'text/csv' : name.endsWith('.docx') ? WORD : name.endsWith('.xlsx') ? XLSX : name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.txt') ? 'text/plain' : file.mimetype;
    if (!QUESTION_FILE_TYPES.includes(type) || type === 'application/vnd.ms-excel') {
      throw Errors.badRequest('unsupported_type', name.endsWith('.doc') || name.endsWith('.xls') ? 'Save the file in the newer format (.docx or .xlsx) and upload it again' : 'Upload a Word (.docx), PDF, Excel (.xlsx), CSV or text file');
    }
    if (file.size > 10 * 1024 * 1024) throw Errors.badRequest('file_too_large', 'Questionnaire files can be up to 10 MB');
    const head = file.buffer.subarray(0, 8);
    const zip = head[0] === 0x50 && head[1] === 0x4b;
    if ((type === WORD || type === XLSX) && !zip) throw Errors.badRequest('content_mismatch', 'The file content does not match its type');
    if (type === 'application/pdf' && head.subarray(0, 4).toString('ascii') !== '%PDF') throw Errors.badRequest('content_mismatch', 'The file content does not match its type');
    let result: QuestionImportResult;
    if (type === XLSX) {
      let rows: string[][];
      try {
        rows = readXlsx(file.buffer, 1000);
      } catch {
        throw Errors.badRequest('unreadable_file', 'This Excel file could not be opened.');
      }
      result = questionsFromSheet(rows, defaultMarks);
    } else if (type === 'text/csv') {
      result = questionsFromSheet(parseCsv(file.buffer.toString('utf8')), defaultMarks);
    } else {
      const text = type === WORD ? docxText(file.buffer) : type === 'application/pdf' ? await pdfText(file.buffer) : file.buffer.toString('utf8');
      if (!text.trim()) throw Errors.badRequest('no_text', 'No text was found in this file. If it is a scan, copy the questions and paste them instead.');
      result = parseQuestionText(text, defaultMarks);
    }
    await this.db.tenant((tx) => this.audit.record(tx, { action: 'learning.questions_imported', resourceType: 'course', metadata: { file: file.originalname.slice(0, 120), questions: result.questions.length } }));
    return { ...result, source: file.originalname };
  }

  /** The Excel template for questionnaires, with an example of every kind of question. */
  template(): Buffer {
    return toXlsx('Questions', [
      [...QUESTION_SHEET_COLUMNS],
      ['Where is the fire assembly point?', 'Multiple choice', 'Car park', 'Roof', 'Basement', '', '', '', 'A', 10, 'Always the car park'],
      ['Which are classes of fire?', 'Multiple select', 'Class A', 'Class B', 'Class Z', '', '', '', 'A, B', 10, ''],
      ['Lifts are safe to use in a fire.', 'True/False', '', '', '', '', '', '', 'False', 10, 'Use the stairs'],
      ['What is the emergency number?', 'Fill in the blank', '', '', '', '', '', '', '112', 10, ''],
      ['Describe the evacuation plan for your floor.', 'Descriptive', '', '', '', '', '', '', 'Leave by the nearest stairs and meet at the car park', 20, ''],
      ['Find one hazard at your desk and explain how you fixed it.', 'Practical', '', '', '', '', '', '', '', 20, ''],
    ]);
  }

  // AI ------------------------------------------------------------------------------------------------------------

  /** Writes questions from the course material with the SampCrew AI, for the admin to review, edit and save. */
  async generate(input: GenerateQuestionsInput): Promise<QuestionImportResult & { interactionId: string }> {
    const material = await this.db.tenant(async (tx) => {
      const a = await this.needAuthor(tx);
      const { settings } = await loadLearningSettings(tx);
      if (!settings.aiQuestions) throw Errors.conflict('ai_feature_off', 'AI question writing is switched off in Learning settings. Paste or upload your questions instead.');
      const parts: string[] = [];
      if (input.moduleId) {
        const c = await tx.collection('courses').findOne({ id: input.moduleId });
        if (!c || !(a.isSuper || a.canOnModule('edit', c) || c.status === 'published')) throw Errors.notFound('Learning module');
        parts.push(`Course: ${c.title}`, c.description ? `Description: ${c.description}` : '', (c.objectives ?? []).length ? `Objectives:\n- ${(c.objectives as string[]).join('\n- ')}` : '');
        for (const b of parseBlocks(c.blocks)) {
          if (b.kind === 'text') parts.push(`${b.title}:\n${b.body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')}`);
          else if (b.kind === 'video' || b.kind === 'audio') parts.push(`${b.kind === 'video' ? 'Video' : 'Audio'}: ${b.title}. ${b.description}${b.chapters.length ? ` Chapters: ${b.chapters.map((x) => x.title).join('; ')}` : ''}`);
          else if (b.kind !== 'quiz' && b.kind !== 'assignment') parts.push(`${b.title}. ${b.description}`);
          // Uploaded PDF and Word documents give their text.
          if ((b.kind === 'document' || b.kind === 'presentation') && b.source.type === 'upload') {
            const f = await tx.collection('learning_files').findOne({ id: b.source.fileId });
            if (f && (f.type === 'application/pdf' || f.type === WORD) && f.size < 15 * 1024 * 1024) {
              try {
                const { stream } = await this.storage.open(f.storage_key);
                const chunks: Buffer[] = [];
                for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
                const buf = Buffer.concat(chunks);
                parts.push(`Document "${f.name}":\n${(f.type === WORD ? docxText(buf) : await pdfText(buf)).slice(0, 30_000)}`);
              } catch (err) {
                this.logger.warn(`Could not read ${f.name} for AI questions: ${(err as Error).message}`);
              }
            }
          }
        }
      }
      if (input.title) parts.push(`Title: ${input.title}`);
      if (input.objectives.length) parts.push(`Learning objectives:\n- ${input.objectives.join('\n- ')}`);
      if (input.material) parts.push(`Material:\n${input.material}`);
      const text = parts.filter(Boolean).join('\n\n').slice(0, 80_000);
      if (text.replace(/\s+/g, '').length < 40) throw Errors.badRequest('no_material', 'Add some learning material first: paste text, add objectives or upload a PDF or Word document. (SampCrew cannot watch a video; describe it or paste its transcript.)');
      return text;
    });
    const asked = Object.entries(input.counts).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${n} × ${AI_QUESTION_KIND_LABEL[k as keyof typeof AI_QUESTION_KIND_LABEL]} (type "${k}")`);
    const r = await this.ai.complete({
      feature: 'learning_assist', promptVersion: 'learning-questions-v1', maxTokens: 8000, evidence: input.moduleId ? [{ kind: 'course', id: input.moduleId, title: input.title || 'Course' }] : [],
      subject: input.moduleId ? { type: 'course', id: input.moduleId } : undefined,
      system: [
        'You write workplace training assessments for an HR system. Write questions ONLY from the learning material given; never invent facts that are not in it.',
        'Answer with a JSON array and nothing else. Each item: {"type": one of single|multiple|true_false|short|long|practical|scenario, "question": string, "options": string[] (only for single, multiple, scenario; 3 to 5 options),',
        '"correct": for single/scenario the correct option text, for multiple an array of correct option texts, for true_false "true" or "false", for short/long/practical a short model answer,',
        '"explanation": one sentence on why, "scenario": a short situation (scenario only), "difficulty": easy|medium|hard}.',
        'Use clear, plain English. Do not number the questions.',
      ].join(' '),
      user: `Write these questions (${input.difficulty} difficulty): ${asked.join(', ')}.\n\n${material}`,
    });
    const out = questionsFromAi(r.text, input.marksEach);
    return { ...out, interactionId: r.interactionId };
  }

  /** Suggests marks for the written answers of an attempt with the SampCrew AI. A reviewer still gives the marks. */
  async suggestMarks(attemptId: string) {
    const ctx = await this.db.tenant(async (tx) => {
      const a = await this.access(tx);
      a.require('grade');
      const { settings } = await loadLearningSettings(tx);
      if (!settings.aiMarking) throw Errors.conflict('ai_feature_off', 'AI marking suggestions are switched off in Learning settings.');
      const t = await tx.collection('learning_quiz_attempts').findOne({ id: attemptId });
      const e = t && (await tx.collection('employees').findOne({ id: t.employee_id }));
      if (!t || !e || !a.covers('grade', e)) throw Errors.notFound('Attempt');
      const enr = (await tx.collection('course_assignments').findOne({ id: t.assignment_id }))!;
      const b = (await versionOf(tx, enr)).blocks.find((k) => k.id === t.block_id);
      if (b?.kind !== 'quiz') throw Errors.notFound('Quiz');
      const answers = (t.answers ?? {}) as QuizAnswers;
      const qs = b.questions.filter((q) => MANUAL_QUESTION_TYPES.includes(q.type) && typeof answers[q.id] === 'string' && (answers[q.id] as string).trim());
      if (!qs.length) throw Errors.badRequest('nothing_to_mark', 'There are no written answers to mark');
      return { qs, answers };
    });
    const r = await this.ai.complete({
      feature: 'learning_assist', promptVersion: 'learning-marking-v1', maxTokens: 3000, evidence: [], subject: { type: 'learning_quiz_attempt', id: attemptId },
      system: 'You help a trainer mark written answers fairly. For each question, compare the answer with the question and the model answer (if any) and suggest marks out of the maximum, with one short reason. Answer with a JSON array only: [{"questionId": string, "marks": number, "reason": string}]. A reviewer makes the final decision.',
      user: ctx.qs.map((q) => `Question ${q.id} (max ${q.marks} marks): ${q.text}\nModel answer / notes: ${q.explanation || 'none'}\nAnswer: ${String(ctx.answers[q.id]).slice(0, 6000)}`).join('\n\n'),
    });
    let raw: unknown = [];
    try {
      raw = JSON.parse(r.text.slice(r.text.indexOf('['), r.text.lastIndexOf(']') + 1));
    } catch {
      throw Errors.unavailable('ai_unreadable', 'The AI answer could not be read. Try again or mark by hand.');
    }
    const max = new Map(ctx.qs.map((q) => [q.id, q.marks]));
    const suggestions: Record<string, { marks: number; reason: string }> = {};
    for (const x of Array.isArray(raw) ? raw : []) {
      const id = String((x as Doc)?.questionId ?? '');
      if (!max.has(id)) continue;
      const m = Math.max(0, Math.min(max.get(id)!, Math.round(Number((x as Doc).marks ?? 0) * 2) / 2));
      suggestions[id] = { marks: Number.isFinite(m) ? m : 0, reason: String((x as Doc).reason ?? '').slice(0, 500) };
    }
    await this.db.tenant((tx) => tx.collection('learning_quiz_attempts').updateOne({ id: attemptId }, { $set: { ai_suggestions: suggestions } }));
    return { suggestions };
  }
}

/** A small CSV reader (quoted fields, commas and new lines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.slice(0, 1000);
}
