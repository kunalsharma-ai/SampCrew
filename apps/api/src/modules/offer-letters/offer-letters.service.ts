import { Injectable } from '@nestjs/common';
import {
  DEFAULT_OFFER_TEMPLATE,
  detectOfferPlaceholders,
  missingOfferFields,
  type OfferClause,
  type OfferDesignPart,
  type OfferDesignUpdate,
  type OfferLetterSendView,
  type OfferSalaryLine,
  type OfferSendInput,
  type OfferTemplateImportResult,
  type OfferLetterInput,
  type offerLetterListQuery,
  type OfferLetterUpdate,
  type OfferLetterView,
  type OfferTemplateInput,
  type OfferTemplateUpdate,
  type OfferTemplateView,
  renderOfferLetter,
} from '@crew/contracts';
import type { z } from 'zod';
import { AuditService } from '../../platform/audit/audit.service';
import { requestContext } from '../../platform/context/request-context';
import { ilike, MongoService as DatabaseService, membershipUserNames, type TenantTx } from '../../platform/database/mongo.service';
import { safeFileName } from '../../platform/http/content-disposition';
import { Errors } from '../../platform/http/errors';
import { StorageService } from '../../platform/storage/storage.service';
import type { UploadedFile } from '../../platform/storage/uploads';
import { EmployeesService } from '../employees/employees.service';
import { InvitationsService } from '../employees/invitations.service';
import { DocxImportError, readDocxLetter } from './docx-import';
import { designView, offerLetterFile, templatePreviewPdf } from './offer-letter-document';
import { checkLetterheadPdf, imageSize } from './offer-letter-files';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

const actorMembership = () => {
  const a = requestContext.get()?.actor;
  return a?.kind === 'user' ? a.membershipId : null;
};
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : null);
const code = (seq: number) => `OL-${String(seq).padStart(4, '0')}`;
const clean = (values: Record<string, string | undefined> | undefined) =>
  Object.fromEntries(Object.entries(values ?? {}).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v !== ''));

/**
 * Offer letters (3 December 2026, Kunal, item 13). Whoever may add employees makes the company's offer letter from a
 * template while adding someone: the details are filled in from the hire form and can be changed, the letter is saved
 * as a draft to finish later and downloaded as PDF or Word (OfferLetterPdf). The hire links it to the new employee.
 * The permission (employees:create) is checked on the controller.
 */
@Injectable()
export class OfferLettersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly employees: EmployeesService,
    private readonly invitations: InvitationsService,
  ) {}

  // Templates ------------------------------------------------------------------------------------------------------

  /** The company's first template, added the first time anyone opens offer letters. */
  private async ensureTemplates(tx: TenantTx) {
    const t = tx.collection('offer_letter_templates');
    if (await t.exists({})) return;
    await t.insert({
      name: DEFAULT_OFFER_TEMPLATE.name, title: DEFAULT_OFFER_TEMPLATE.title, body: DEFAULT_OFFER_TEMPLATE.body, is_default: true, signatory_name: null, signatory_title: null,
      clauses: DEFAULT_OFFER_TEMPLATE.clauses.map((c) => ({ ...c })), design: {},
    });
  }

  private async templateViews(tx: TenantTx, rows: Doc[]): Promise<OfferTemplateView[]> {
    const counts = new Map<string, number>();
    if (rows.length) {
      const letters = await tx.collection('offer_letters').find({ template_id: { $in: rows.map((r) => r.id) } }, { projection: { template_id: 1 } });
      for (const l of letters) counts.set(l.template_id, (counts.get(l.template_id) ?? 0) + 1);
    }
    return rows.map((r) => ({
      id: r.id, name: r.name, title: r.title, body: r.body, signatoryName: r.signatory_name ?? null, signatoryTitle: r.signatory_title ?? null,
      isDefault: Boolean(r.is_default), archived: Boolean(r.archived_at), clauses: (r.clauses ?? []) as OfferClause[], design: designView(r.design),
      letters: counts.get(r.id) ?? 0, updatedAt: iso(r.updated_at)!,
    }));
  }

  async templates(includeArchived = false): Promise<OfferTemplateView[]> {
    return this.db.tenant(async (tx) => {
      await this.ensureTemplates(tx);
      const rows = await tx.collection('offer_letter_templates').find(includeArchived ? {} : { archived_at: null }, { sort: { is_default: -1, name: 1 } });
      return this.templateViews(tx, rows);
    });
  }

  private async loadTemplate(tx: TenantTx, id: string) {
    const r = await tx.collection('offer_letter_templates').findOne({ id });
    if (!r) throw Errors.notFound('Offer letter template');
    return r;
  }

  /** Exactly one live template is the default: making one the default takes it from the others. */
  private async makeDefault(tx: TenantTx, id: string) {
    await tx.collection('offer_letter_templates').update({ id: { $ne: id }, is_default: true }, { $set: { is_default: false } });
    await tx.collection('offer_letter_templates').update({ id }, { $set: { is_default: true } });
  }

  async createTemplate(input: OfferTemplateInput) {
    return this.db.tenant(async (tx) => {
      await this.ensureTemplates(tx);
      if (await tx.collection('offer_letter_templates').exists({ name: { $regex: `^${escape(input.name)}$`, $options: 'i' }, archived_at: null })) {
        throw Errors.validation([{ path: 'name', message: 'Another template has this name' }]);
      }
      const row = await tx.collection('offer_letter_templates').insert({
        name: input.name, title: input.title, body: input.body, signatory_name: input.signatoryName ?? null, signatory_title: input.signatoryTitle ?? null,
        clauses: input.clauses ?? [], design: {}, is_default: false, created_by: actorMembership(), updated_by: actorMembership(),
      });
      if (input.isDefault) await this.makeDefault(tx, row.id);
      await this.audit.record(tx, { action: 'offer_template.created', resourceType: 'offer_letter_template', resourceId: row.id, changes: { name: input.name } });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, row.id)]))[0]!;
    });
  }

  async updateTemplate(id: string, input: OfferTemplateUpdate) {
    return this.db.tenant(async (tx) => {
      const before = await this.loadTemplate(tx, id);
      if (input.name && input.name.toLowerCase() !== String(before.name).toLowerCase()
        && (await tx.collection('offer_letter_templates').exists({ id: { $ne: id }, name: { $regex: `^${escape(input.name)}$`, $options: 'i' }, archived_at: null }))) {
        throw Errors.validation([{ path: 'name', message: 'Another template has this name' }]);
      }
      if (input.archived === true) {
        if (before.is_default) throw Errors.conflict('default_template', 'Make another template the default before archiving this one');
        if (input.isDefault) throw Errors.validation([{ path: 'isDefault', message: 'An archived template cannot be the default' }]);
      }
      if (input.isDefault && before.archived_at && input.archived !== false) throw Errors.validation([{ path: 'isDefault', message: 'Bring the template back before making it the default' }]);
      if (input.isDefault === false && before.is_default) throw Errors.validation([{ path: 'isDefault', message: 'Make another template the default instead' }]);
      const set: Doc = { updated_by: actorMembership() };
      if (input.name !== undefined) set.name = input.name;
      if (input.title !== undefined) set.title = input.title;
      if (input.body !== undefined) set.body = input.body;
      if (input.signatoryName !== undefined) set.signatory_name = input.signatoryName;
      if (input.signatoryTitle !== undefined) set.signatory_title = input.signatoryTitle;
      if (input.clauses !== undefined) set.clauses = input.clauses;
      if (input.archived !== undefined) set.archived_at = input.archived ? new Date() : null;
      await tx.collection('offer_letter_templates').update({ id }, { $set: set });
      if (input.isDefault) await this.makeDefault(tx, id);
      const changes: Doc = Object.fromEntries(Object.keys(set).filter((k) => k !== 'updated_by' && k !== 'body' && k !== 'clauses').map((k) => [k, { from: before[k] ?? null, to: set[k] }]));
      if (set.body !== undefined) changes.body = { from: `${String(before.body).length} characters`, to: `${String(set.body).length} characters` };
      if (set.clauses !== undefined) changes.clauses = (set.clauses as OfferClause[]).map((c) => c.title);
      await this.audit.record(tx, { action: input.archived ? 'offer_template.archived' : 'offer_template.updated', resourceType: 'offer_letter_template', resourceId: id, changes });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, id)]))[0]!;
    });
  }

  // Letterhead ---------------------------------------------------------------------------------------------------

  /** Footer line, margins, company name and the size and place of the header and footer pictures. */
  async updateDesign(id: string, input: OfferDesignUpdate) {
    return this.db.tenant(async (tx) => {
      const t = await this.loadTemplate(tx, id);
      const d: Doc = { ...(t.design ?? {}) };
      if (input.footerText !== undefined) d.footerText = input.footerText || null;
      if (input.marginTopMm !== undefined) d.marginTopMm = input.marginTopMm;
      if (input.marginBottomMm !== undefined) d.marginBottomMm = input.marginBottomMm;
      if (input.showCompanyName !== undefined) d.showCompanyName = input.showCompanyName;
      for (const part of ['header', 'footer'] as const) {
        const h = input[`${part}HeightMm`];
        const a = input[`${part}Align`];
        if ((h !== undefined || a !== undefined) && !d[part]?.key) throw Errors.validation([{ path: `${part}HeightMm`, message: `Upload a ${part} picture first` }]);
        if (h !== undefined) d[part] = { ...d[part], heightMm: h, widthMm: d[part].widthMm && d[part].heightMm ? Math.round((d[part].widthMm / d[part].heightMm) * h * 10) / 10 : d[part].widthMm };
        if (a !== undefined) d[part] = { ...d[part], align: a };
      }
      await tx.collection('offer_letter_templates').update({ id }, { $set: { design: d, updated_by: actorMembership() } });
      await this.audit.record(tx, { action: 'offer_template.design_updated', resourceType: 'offer_letter_template', resourceId: id, changes: input });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, id)]))[0]!;
    });
  }

  /**
   * The letterhead itself: a PDF whose first page is printed under every page of the letter, or a PNG/JPEG for the
   * header or the footer. Checked (it must open and draw) and stored before the template is changed.
   */
  async uploadDesign(id: string, part: OfferDesignPart, file: UploadedFile | undefined) {
    if (!file) throw Errors.badRequest('file_required', 'Attach a file');
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) throw Errors.badRequest('file_too_large', 'Files can be up to 10 MB');
    const tenantId = requestContext.tenantActor().tenantId;
    let entry: Doc;
    if (part === 'letterhead') {
      if (file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw Errors.badRequest('unsupported_type', 'Upload the letterhead as a PDF (one page with your header and footer, the middle left empty)');
      try { await checkLetterheadPdf(file.buffer); } catch { throw Errors.badRequest('unreadable_pdf', 'This PDF could not be opened (it may be password protected). Save it again without a password and upload it.'); }
      entry = { fileName: safeFileName(file.originalname, 'letterhead.pdf') };
    } else {
      const b = file.buffer;
      const type = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : null;
      if (!type) throw Errors.badRequest('unsupported_type', 'Upload the picture as PNG or JPEG');
      let size: { width: number; height: number };
      try { size = await imageSize(b, type); } catch { throw Errors.badRequest('unreadable_image', 'This picture could not be read. Save it again as PNG or JPEG.'); }
      // A wide banner runs edge to edge; a logo sits on the left at a sensible height.
      const wide = size.width / size.height >= 4;
      const heightMm = part === 'header' ? (wide ? Math.min(40, Math.round((210 * size.height) / size.width)) : 22) : (wide ? Math.min(30, Math.round((210 * size.height) / size.width)) : 14);
      entry = { fileName: safeFileName(file.originalname, `${part}.png`), contentType: type, heightMm, widthMm: Math.round((size.width / size.height) * heightMm * 10) / 10, align: wide ? 'full' : part === 'header' ? 'left' : 'center' };
    }
    const key = this.storage.newKey(tenantId);
    await this.storage.put(key, file.buffer, { upload: true });
    return this.db.tenant(async (tx) => {
      const t = await this.loadTemplate(tx, id);
      const d: Doc = { ...(t.design ?? {}), [part]: { ...entry, key } };
      // A letterhead brings its own company name.
      if (part !== 'footer') d.showCompanyName = false;
      await tx.collection('offer_letter_templates').update({ id }, { $set: { design: d, updated_by: actorMembership() } });
      await this.audit.record(tx, { action: 'offer_template.design_uploaded', resourceType: 'offer_letter_template', resourceId: id, changes: { part, fileName: entry.fileName } });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, id)]))[0]!;
    });
  }

  async removeDesign(id: string, part: OfferDesignPart) {
    return this.db.tenant(async (tx) => {
      const t = await this.loadTemplate(tx, id);
      const d: Doc = { ...(t.design ?? {}) };
      delete d[part];
      if (!d.letterhead && !d.header) d.showCompanyName = true;
      await tx.collection('offer_letter_templates').update({ id }, { $set: { design: d, updated_by: actorMembership() } });
      await this.audit.record(tx, { action: 'offer_template.design_removed', resourceType: 'offer_letter_template', resourceId: id, changes: { part } });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, id)]))[0]!;
    });
  }

  /**
   * A new template from the company's own Word letter: its text (bold, headings, page breaks), the pictures and text of
   * its header and footer at their size and place, and its blank spaces linked to the employee's details. What could
   * not be linked is listed so HR can link it by hand.
   */
  async importDocx(name: string | undefined, file: UploadedFile | undefined): Promise<OfferTemplateImportResult> {
    if (!file) throw Errors.badRequest('file_required', 'Attach the Word file of your offer letter');
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) throw Errors.badRequest('file_too_large', 'Files can be up to 10 MB');
    if (/\.doc$/i.test(file.originalname)) throw Errors.badRequest('unsupported_type', 'This is an old Word (.doc) file. Open it in Word, choose Save As, Word Document (.docx), and upload that.');
    let letter;
    try { letter = readDocxLetter(file.buffer); } catch (e) { if (e instanceof DocxImportError) throw Errors.badRequest('unreadable_docx', e.message); throw e; }
    const detected = detectOfferPlaceholders(letter.text);
    const tenantId = requestContext.tenantActor().tenantId;
    const design: Doc = { importedFrom: safeFileName(file.originalname, 'offer-letter.docx'), showCompanyName: !letter.header };
    for (const part of ['header', 'footer'] as const) {
      const img = letter[part];
      if (!img) continue;
      const key = this.storage.newKey(tenantId);
      await this.storage.put(key, img.bytes, { upload: true });
      design[part] = { key, fileName: img.fileName, contentType: img.contentType, widthMm: img.widthMm, heightMm: img.heightMm, align: img.align };
    }
    if (letter.footerText) design.footerText = letter.footerText;
    const baseName = (name?.trim() || file.originalname.replace(/\.docx$/i, '')).slice(0, 110) || 'Imported offer letter';
    return this.db.tenant(async (tx) => {
      await this.ensureTemplates(tx);
      let finalName = baseName;
      for (let n = 2; await tx.collection('offer_letter_templates').exists({ name: { $regex: `^${escape(finalName)}$`, $options: 'i' }, archived_at: null }); n++) finalName = `${baseName} (${n})`;
      const row = await tx.collection('offer_letter_templates').insert({
        name: finalName, title: letter.title ?? 'Offer of Employment', body: detected.body, signatory_name: null, signatory_title: null,
        clauses: [], design, is_default: false, created_by: actorMembership(), updated_by: actorMembership(),
      });
      await this.audit.record(tx, { action: 'offer_template.imported', resourceType: 'offer_letter_template', resourceId: row.id, changes: { name: finalName, file: design.importedFrom, linked: detected.linked.length, unlinked: detected.unlinked.length } });
      return {
        template: (await this.templateViews(tx, [await this.loadTemplate(tx, row.id)]))[0]!,
        linked: detected.linked, unlinked: detected.unlinked,
        found: { header: Boolean(letter.header), footer: Boolean(letter.footer), footerText: Boolean(letter.footerText) },
      };
    });
  }

  /** The template filled with sample details on its letterhead (marked SAMPLE). */
  async templatePreview(id: string) {
    return this.db.tenant(async (tx) => {
      const t = await this.loadTemplate(tx, id);
      return { content: await templatePreviewPdf(tx, this.storage, t), name: `${String(t.name).replace(/[^\p{L}\p{N}]+/gu, '-')}-sample.pdf` };
    });
  }

  // Letters --------------------------------------------------------------------------------------------------------

  /** Delivery of each send, read from the mail queue (the tenant transaction cannot read it). */
  private async sendViews(rows: Doc[], names: Map<string, string | null>): Promise<Map<string, OfferLetterSendView[]>> {
    const ids = rows.flatMap((r) => ((r.sends ?? []) as Doc[]).flatMap((x) => x.email_message_ids ?? []));
    const messages = ids.length ? await this.db.platform((p) => p.collection('email_messages').find({ id: { $in: ids } }, { projection: { status: 1 } })) : [];
    const status = new Map(messages.map((m) => [m.id as string, m.status as string]));
    return new Map(rows.map((r) => [r.id as string, ((r.sends ?? []) as Doc[]).map((x) => {
      const all = ((x.email_message_ids ?? []) as string[]).map((id) => status.get(id) ?? 'queued');
      const s: OfferLetterSendView['status'] = all.some((v) => v === 'failed') ? 'failed' : all.some((v) => v === 'skipped') ? 'not_sent' : all.length && all.every((v) => v === 'sent') ? 'sent' : 'sending';
      return { at: x.at, to: x.to ?? [], withLogin: Boolean(x.with_login), by: x.by ? names.get(x.by) ?? null : null, status: s };
    })]));
  }

  private async views(tx: TenantTx, rows: Doc[]): Promise<OfferLetterView[]> {
    const templates = new Map((await tx.collection('offer_letter_templates').find({ id: { $in: [...new Set(rows.map((r) => r.template_id))] } })).map((t) => [t.id as string, t]));
    const employees = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } }, { projection: { first_name: 1, last_name: 1, employee_code: 1, membership_id: 1 } })).map((e) => [e.id as string, e]));
    // Whether each employee has signed in already: then a send carries the letter without a new temporary password.
    const memberships = await tx.collection('memberships').find({ id: { $in: [...employees.values()].map((e) => e.membership_id).filter(Boolean) } }, { projection: { user_id: 1 } });
    const users = memberships.length ? await tx.unscoped('users').find({ id: { $in: memberships.map((m) => m.user_id) } }, { projection: { last_login_at: 1, must_change_password: 1 } }) : [];
    const signedIn = new Set(memberships.filter((m) => { const u = users.find((x) => x.id === m.user_id); return u && (u.last_login_at || !u.must_change_password); }).map((m) => m.id as string));
    const names = await membershipUserNames(tx, rows.flatMap((r) => [r.created_by, r.updated_by, ...((r.sends ?? []) as Doc[]).map((x) => x.by)]));
    const sends = await this.sendViews(rows, names);
    return rows.map((r) => {
      const t = templates.get(r.template_id);
      const e = r.employee_id ? employees.get(r.employee_id) : undefined;
      const values = (r.values ?? {}) as Record<string, string>;
      const salary = (r.salary ?? []) as OfferSalaryLine[];
      const clauses = (r.clauses ?? []) as OfferClause[];
      const currency = r.currency ?? 'INR';
      return {
        id: r.id, code: r.code, templateId: r.template_id, templateName: t?.name ?? 'Deleted template', title: r.title, body: r.body,
        customised: !!t && t.body !== r.body, values, salary, clauses, currency, text: renderOfferLetter(r.body, values, { salary, clauses, currency }),
        status: r.status, missing: missingOfferFields(values, salary).map((f) => ({ key: f.key, label: f.label })),
        employee: e ? { id: e.id, name: `${e.first_name} ${e.last_name ?? ''}`.trim(), code: e.employee_code ?? null, signedIn: Boolean(e.membership_id && signedIn.has(e.membership_id)) } : null,
        hireDraftId: r.hire_draft_id ?? null, createdBy: names.get(r.created_by) ?? null, updatedBy: names.get(r.updated_by) ?? null,
        finalizedAt: iso(r.finalized_at), sends: sends.get(r.id) ?? [], createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
      };
    });
  }

  private async load(tx: TenantTx, id: string) {
    const r = await tx.collection('offer_letters').findOne({ id });
    if (!r) throw Errors.notFound('Offer letter');
    return r;
  }

  private async checkEmployee(tx: TenantTx, employeeId: string | null | undefined) {
    if (employeeId && !(await tx.collection('employees').exists({ id: employeeId }))) throw Errors.validation([{ path: 'employeeId', message: 'Choose an employee' }]);
  }

  async list(q: z.infer<typeof offerLetterListQuery>) {
    return this.db.tenant(async (tx) => {
      const filter: Doc = {};
      if (q.status) filter.status = q.status;
      if (q.employeeId) filter.employee_id = q.employeeId;
      if (q.hireDraftId) filter.hire_draft_id = q.hireDraftId;
      if (q.q) filter.$or = [{ candidate_name: ilike(q.q) }, { code: ilike(q.q) }];
      const rows = await tx.collection('offer_letters').find(filter, { sort: { updated_at: -1 }, limit: 200 });
      return this.views(tx, rows);
    });
  }

  async get(id: string) {
    return this.db.tenant(async (tx) => (await this.views(tx, [await this.load(tx, id)]))[0]!);
  }

  async create(input: OfferLetterInput) {
    return this.db.tenant(async (tx) => {
      await this.ensureTemplates(tx);
      const t = await tx.collection('offer_letter_templates').findOne({ id: input.templateId, archived_at: null });
      if (!t) throw Errors.validation([{ path: 'templateId', message: 'Choose a template' }]);
      await this.checkEmployee(tx, input.employeeId);
      const tenant = await tx.collection('tenants').findOne({}, { projection: { currency: 1 } });
      // The signatory comes from the template unless typed for this letter.
      const values = clean({ signatory_name: t.signatory_name ?? undefined, signatory_title: t.signatory_title ?? undefined, ...input.values });
      const last = await tx.collection('offer_letters').find({}, { sort: { seq: -1 }, limit: 1, projection: { seq: 1 } });
      const seq = Number(last[0]?.seq ?? 0) + 1;
      const row = await tx.collection('offer_letters').insert({
        code: code(seq), seq, template_id: t.id, title: t.title, body: t.body, values, currency: tenant?.currency ?? 'INR', status: 'draft',
        salary: (input.salary ?? []).filter((l) => l.monthly.trim()), clauses: input.clauses ?? ((t.clauses ?? []) as OfferClause[]).map((c) => ({ ...c })), sends: [],
        candidate_name: values.employee_name ?? null, employee_id: input.employeeId ?? null, hire_draft_id: input.hireDraftId ?? null,
        created_by: actorMembership(), updated_by: actorMembership(),
      });
      await this.audit.record(tx, { action: 'offer_letter.created', resourceType: 'offer_letter', resourceId: row.id, changes: { code: row.code, template: t.name, employeeName: values.employee_name ?? null } });
      return (await this.views(tx, [await this.load(tx, row.id)]))[0]!;
    });
  }

  async update(id: string, input: OfferLetterUpdate) {
    return this.db.tenant(async (tx) => {
      const before = await this.load(tx, id);
      const reopening = input.status === 'draft' && before.status === 'final';
      const editsText = input.values !== undefined || input.body !== undefined || input.title !== undefined || input.resetBody || input.salary !== undefined || input.clauses !== undefined;
      // A final letter is what was given to the person: change it only after reopening it as a draft.
      if (before.status === 'final' && editsText && !reopening) throw Errors.conflict('offer_letter_final', 'This letter is final. Reopen it as a draft to change it.');
      await this.checkEmployee(tx, input.employeeId);
      const set: Doc = { updated_by: actorMembership() };
      const values = input.values !== undefined ? clean(input.values) : (before.values as Record<string, string>);
      if (input.values !== undefined) { set.values = values; set.candidate_name = values.employee_name ?? null; }
      if (input.title !== undefined) set.title = input.title;
      if (input.body !== undefined) set.body = input.body;
      if (input.resetBody) {
        const t = await this.loadTemplate(tx, before.template_id);
        set.body = t.body;
        set.title = t.title;
      }
      if (input.salary !== undefined) set.salary = input.salary.filter((l) => l.monthly.trim());
      if (input.clauses !== undefined) set.clauses = input.clauses;
      if (input.employeeId !== undefined) set.employee_id = input.employeeId;
      if (input.status === 'final' && before.status !== 'final') {
        const missing = missingOfferFields(values, (set.salary ?? before.salary ?? []) as OfferSalaryLine[]);
        if (missing.length) throw Errors.validation(missing.map((f) => ({ path: `values.${f.key}`, message: `${f.label} is needed before the letter is final` })));
        set.status = 'final';
        set.finalized_at = new Date();
      }
      if (reopening) { set.status = 'draft'; set.finalized_at = null; }
      await tx.collection('offer_letters').update({ id }, { $set: set });
      const changes: Doc = {};
      if (set.values) {
        const keys = new Set([...Object.keys(before.values ?? {}), ...Object.keys(values)]);
        for (const k of keys) if ((before.values?.[k] ?? null) !== (values[k] ?? null)) changes[k] = { from: before.values?.[k] ?? null, to: values[k] ?? null };
      }
      if (set.body !== undefined) changes.wording = input.resetBody ? 'back to the template' : 'changed';
      if (set.salary !== undefined) changes.salary = 'changed';
      if (set.clauses !== undefined) changes.clauses = (set.clauses as OfferClause[]).filter((c) => c.on).map((c) => c.title);
      if (set.employee_id !== undefined) changes.employeeId = { from: before.employee_id ?? null, to: set.employee_id };
      if (set.status) changes.status = { from: before.status, to: set.status };
      const action = set.status === 'final' ? 'offer_letter.finalized' : reopening ? 'offer_letter.reopened' : 'offer_letter.updated';
      await this.audit.record(tx, { action, resourceType: 'offer_letter', resourceId: id, changes });
      return (await this.views(tx, [await this.load(tx, id)]))[0]!;
    });
  }

  /** The letter as PDF or Word, as it prints (a draft marked DRAFT), with an audit event saying who downloaded it. */
  async file(id: string, format: 'pdf' | 'docx', inline = false) {
    return this.db.tenant(async (tx) => {
      const row = await this.load(tx, id);
      const f = await offerLetterFile(tx, this.storage, row, format);
      await this.audit.record(tx, { action: inline ? 'offer_letter.previewed' : 'offer_letter.downloaded', resourceType: 'offer_letter', resourceId: id, changes: { format, status: row.status } });
      return f;
    });
  }

  /**
   * Emails the letter to its employee as a PDF (4 December 2026, Kunal): with withLogin, in their welcome email with a
   * new temporary password, how to set their own password and the documents to upload; without, the same designed
   * email with the sign-in name only (someone who already uses SampCrew). A draft is made final first.
   */
  async send(id: string, input: OfferSendInput) {
    const row = await this.db.tenant((tx) => this.load(tx, id));
    if (!row.employee_id) throw Errors.badRequest('offer_letter_no_employee', 'Choose the employee this letter is for first: it is linked when the hire completes on Add employee.');
    const offer = { offerLetterId: id, note: input.note ?? null };
    let temporaryPassword: string | null = null;
    if (input.withLogin) {
      const r = await this.employees.invite(row.employee_id, input.deliverTo, { offer });
      temporaryPassword = r.temporaryPassword;
    } else {
      await this.db.tenant((tx) => this.invitations.queueOfferOnly(tx, row.employee_id, input.deliverTo, offer));
    }
    return { letter: await this.get(id), temporaryPassword, mailReady: await this.invitations.mailReady() };
  }
}

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
