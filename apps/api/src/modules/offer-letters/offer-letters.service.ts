import { Injectable } from '@nestjs/common';
import {
  DEFAULT_OFFER_TEMPLATE,
  missingOfferFields,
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
import { Errors } from '../../platform/http/errors';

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
  ) {}

  // Templates ------------------------------------------------------------------------------------------------------

  /** The company's first template, added the first time anyone opens offer letters. */
  private async ensureTemplates(tx: TenantTx) {
    const t = tx.collection('offer_letter_templates');
    if (await t.exists({})) return;
    await t.insert({ name: DEFAULT_OFFER_TEMPLATE.name, title: DEFAULT_OFFER_TEMPLATE.title, body: DEFAULT_OFFER_TEMPLATE.body, is_default: true, signatory_name: null, signatory_title: null });
  }

  private async templateViews(tx: TenantTx, rows: Doc[]): Promise<OfferTemplateView[]> {
    const counts = new Map<string, number>();
    if (rows.length) {
      const letters = await tx.collection('offer_letters').find({ template_id: { $in: rows.map((r) => r.id) } }, { projection: { template_id: 1 } });
      for (const l of letters) counts.set(l.template_id, (counts.get(l.template_id) ?? 0) + 1);
    }
    return rows.map((r) => ({
      id: r.id, name: r.name, title: r.title, body: r.body, signatoryName: r.signatory_name ?? null, signatoryTitle: r.signatory_title ?? null,
      isDefault: Boolean(r.is_default), archived: Boolean(r.archived_at), letters: counts.get(r.id) ?? 0, updatedAt: iso(r.updated_at)!,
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
        is_default: false, created_by: actorMembership(), updated_by: actorMembership(),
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
      if (input.archived !== undefined) set.archived_at = input.archived ? new Date() : null;
      await tx.collection('offer_letter_templates').update({ id }, { $set: set });
      if (input.isDefault) await this.makeDefault(tx, id);
      const changes = Object.fromEntries(Object.keys(set).filter((k) => k !== 'updated_by' && k !== 'body').map((k) => [k, { from: before[k] ?? null, to: set[k] }]));
      if (set.body !== undefined) changes.body = { from: `${String(before.body).length} characters`, to: `${String(set.body).length} characters` };
      await this.audit.record(tx, { action: input.archived ? 'offer_template.archived' : 'offer_template.updated', resourceType: 'offer_letter_template', resourceId: id, changes });
      return (await this.templateViews(tx, [await this.loadTemplate(tx, id)]))[0]!;
    });
  }

  // Letters --------------------------------------------------------------------------------------------------------

  private async views(tx: TenantTx, rows: Doc[]): Promise<OfferLetterView[]> {
    const templates = new Map((await tx.collection('offer_letter_templates').find({ id: { $in: [...new Set(rows.map((r) => r.template_id))] } })).map((t) => [t.id as string, t]));
    const employees = new Map((await tx.collection('employees').find({ id: { $in: rows.map((r) => r.employee_id).filter(Boolean) } }, { projection: { first_name: 1, last_name: 1, employee_code: 1 } })).map((e) => [e.id as string, e]));
    const names = await membershipUserNames(tx, rows.flatMap((r) => [r.created_by, r.updated_by]));
    return rows.map((r) => {
      const t = templates.get(r.template_id);
      const e = r.employee_id ? employees.get(r.employee_id) : undefined;
      const values = (r.values ?? {}) as Record<string, string>;
      return {
        id: r.id, code: r.code, templateId: r.template_id, templateName: t?.name ?? 'Deleted template', title: r.title, body: r.body,
        customised: !!t && t.body !== r.body, values, currency: r.currency ?? 'INR', text: renderOfferLetter(r.body, values, r.currency ?? 'INR'),
        status: r.status, missing: missingOfferFields(values).map((f) => ({ key: f.key, label: f.label })),
        employee: e ? { id: e.id, name: `${e.first_name} ${e.last_name ?? ''}`.trim(), code: e.employee_code ?? null } : null,
        hireDraftId: r.hire_draft_id ?? null, createdBy: names.get(r.created_by) ?? null, updatedBy: names.get(r.updated_by) ?? null,
        finalizedAt: iso(r.finalized_at), createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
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
      const editsText = input.values !== undefined || input.body !== undefined || input.title !== undefined || input.resetBody;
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
      if (input.employeeId !== undefined) set.employee_id = input.employeeId;
      if (input.status === 'final' && before.status !== 'final') {
        const missing = missingOfferFields(values);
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
      if (set.employee_id !== undefined) changes.employeeId = { from: before.employee_id ?? null, to: set.employee_id };
      if (set.status) changes.status = { from: before.status, to: set.status };
      const action = set.status === 'final' ? 'offer_letter.finalized' : reopening ? 'offer_letter.reopened' : 'offer_letter.updated';
      await this.audit.record(tx, { action, resourceType: 'offer_letter', resourceId: id, changes });
      return (await this.views(tx, [await this.load(tx, id)]))[0]!;
    });
  }

  /** What a download needs, and an audit event saying who downloaded which letter. */
  async forDownload(id: string, format: 'pdf' | 'docx') {
    return this.db.tenant(async (tx) => {
      const v = (await this.views(tx, [await this.load(tx, id)]))[0]!;
      const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1 } });
      await this.audit.record(tx, { action: 'offer_letter.downloaded', resourceType: 'offer_letter', resourceId: id, changes: { format, status: v.status } });
      return { letter: v, company: (v.values.company_name || tenant?.name || '') as string };
    });
  }
}

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
