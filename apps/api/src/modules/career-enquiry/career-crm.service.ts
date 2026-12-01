import { Injectable } from '@nestjs/common';
import { CAREER_TARGET_FIELDS, noticeDays, parseExperience, parseNotice, type CareerStage } from '@crew/contracts';
import { AuditService } from '../../platform/audit/audit.service';
import type { TenantTx } from '../../platform/database/mongo.service';
import { NotificationService } from '../../platform/notify/notification.service';
import { recordActivity, crmSettings, stagesOf } from '../candidate-crm/crm-common';
import { careerEvent, careerSettings, careerStagesOf, type Doc } from './career-common';

/** The Candidate CRM stage for a Career Enquiry stage (custom stages go by their kind). */
const CRM_STAGE_FOR: Record<string, string> = {
  new_application: 'new', under_review: 'screening', shortlisted: 'shortlisted', contacted: 'contacted', interview_scheduled: 'interview_scheduled',
  interview_completed: 'interview_completed', selected: 'selected', offer_sent: 'offer_released', offer_accepted: 'offer_accepted', joined: 'joined',
  rejected: 'rejected', on_hold: 'on_hold',
};
const BY_KIND: Record<CareerStage['kind'], string> = { open: 'screening', won: 'selected', lost: 'rejected', paused: 'on_hold' };

/**
 * Move to Candidate CRM. The website applicant is already the company's one candidate record (hidden from the CRM
 * while career_only), so moving never copies: an existing CRM candidate gets the application linked; a new one is
 * shown in the CRM with the stage, owner and recruiter from the application, and the recruitment notes become CRM
 * remarks. The CV was stored once on the candidate when it arrived, so it is in the CRM's documents already.
 */
@Injectable()
export class CareerCrmService {
  constructor(private readonly audit: AuditService, private readonly notifications: NotificationService) {}

  async moveIn(tx: TenantTx, app: Doc, by: string | null) {
    const candidates = tx.collection('candidates');
    const c = await candidates.findOne({ id: app.candidate_id });
    if (!c) throw new Error('Candidate missing');
    const created = !!c.career_only;
    const crmStages = stagesOf(await crmSettings(tx));
    if (created) {
      const stage = careerStagesOf(await careerSettings(tx)).find((s) => s.key === app.stage);
      const wanted = CRM_STAGE_FOR[app.stage] ?? (stage ? BY_KIND[stage.kind] : 'new');
      const crmStage = crmStages.some((s) => s.key === wanted && s.active) ? wanted : 'new';
      await candidates.updateOne({ id: c.id }, { $set: {
        career_only: false, crm_stage: crmStage, crm_stage_entered_at: new Date(), crm_hr_workspace_id: app.hr_workspace_id ?? c.crm_hr_workspace_id ?? null,
        assigned_recruiter_membership_id: c.assigned_recruiter_membership_id ?? app.assigned_recruiter_membership_id ?? app.assigned_hr_membership_id ?? null,
        created_by_membership_id: c.created_by_membership_id ?? by, updated_by_membership_id: by,
      } });
      await recordActivity(tx, c.id, 'created', { detail: { code: c.candidate_code, source: 'company_website', stage: crmStage, via: 'career_enquiry', applicationCode: app.code }, hrWorkspaceId: app.hr_workspace_id ?? null });
    } else {
      await recordActivity(tx, c.id, 'career_event', { detail: { careerKind: 'linked', applicationId: app.id, code: app.code, position: app.position ?? null } });
    }
    await this.carryDetails(tx, app, c);
    await this.carryNotes(tx, app, c.id);
    await tx.collection('career_applications').updateOne({ id: app.id }, { $set: { moved_to_crm_at: new Date(), moved_to_crm_by_membership_id: by } });
    await careerEvent(tx, app.id, 'moved_to_crm', { detail: { created, candidateId: c.id, candidateCode: c.candidate_code }, actor: by });
    await this.audit.record(tx, { action: 'career_application.moved_to_crm', resourceType: 'career_application', resourceId: app.id, metadata: { code: app.code, candidateId: c.id, created } });
    const to = [app.assigned_hr_membership_id, app.assigned_recruiter_membership_id].filter((m) => m && m !== by) as string[];
    if (to.length) {
      await this.notifications.notify(tx, {
        membershipIds: to, kind: 'career.moved_to_crm', title: `${`${c.first_name ?? ''} ${c.last_name ?? ''}`.trim()} is now in Candidate CRM`,
        body: `${app.code}${c.candidate_code ? ` · ${c.candidate_code}` : ''}`, link: `/career-enquiry/applications/${app.id}`, resource: { type: 'career_application', id: app.id },
      });
    }
    return { candidateId: c.id as string, candidateCode: (c.candidate_code as string | null) ?? null, created };
  }

  /**
   * Everything the candidate wrote on the website goes into the CRM: fields the CRM has a place for (experience, notice
   * period, designation, company, position, department, location, links) fill the ones still empty (never overwrite
   * what HR typed), and the whole application, extra website fields and cover note included, is kept as one CRM
   * remark, so nothing is lost even when the CRM has no field for it.
   */
  async carryDetails(tx: TenantTx, app: Doc, c: Doc) {
    const f = (app.fields ?? {}) as Record<string, string | undefined>;
    const extra = ((app.extra ?? []) as { key: string; label: string; value: string }[]);
    const ex = (re: RegExp) => extra.find((e) => re.test(e.key))?.value ?? null;
    const set: Doc = {};
    const fill = (field: string, v: unknown) => { if (v !== null && v !== undefined && v !== '' && (c[field] === null || c[field] === undefined || c[field] === '')) set[field] = v; };
    if (f.totalExperience) {
      const range = f.totalExperience.match(/^\s*(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*\d+/i);
      fill('total_experience_months', parseExperience(f.totalExperience) ?? (range ? parseExperience(range[1]) : null));
    }
    if (f.noticePeriod && !c.notice?.period) {
      const n = parseNotice(f.noticePeriod);
      if (n) { set.notice = n; set.notice_days = noticeDays(n); }
    }
    fill('current_title', f.currentDesignation ?? ex(/designation/i));
    fill('current_company', ex(/^(extra\.)?(current_?company|company|employer|currentEmployer)$/i));
    fill('job_role', f.position ?? app.position ?? null);
    fill('department_name', f.department ?? app.department ?? null);
    fill('location_text', f.location ?? null);
    fill('profile_url', f.linkedin ?? null);
    const links = { ...(c.links ?? {}) } as Doc;
    if (f.linkedin && !links.linkedin) links.linkedin = f.linkedin;
    if (f.portfolio && !links.portfolio) links.portfolio = f.portfolio;
    if (JSON.stringify(links) !== JSON.stringify(c.links ?? {})) set.links = links;
    if (Object.keys(set).length) await tx.collection('candidates').updateOne({ id: c.id }, { $set: set });
    if (app.crm_summary_note_id) return;
    const lines = [`Website application ${app.code}${app.position ? ` for ${app.position}` : ''}${app.submitted_at ? `, received ${new Date(app.submitted_at).toISOString().slice(0, 10)}` : ''}`];
    for (const t of CAREER_TARGET_FIELDS) {
      const v = f[t.key];
      if (!v || ['externalId', 'kind', 'cvUrl', 'cvName', 'cvBase64', 'photoUrl', 'appliedAt', 'message'].includes(t.key)) continue;
      lines.push(`${t.label}: ${v}`);
    }
    for (const e of extra) lines.push(`${e.label}: ${e.value}`);
    if (f.message) lines.push('', 'Message from the candidate:', f.message);
    const row = await tx.collection('candidate_notes').insert({
      candidate_id: c.id, body: lines.join('\n').slice(0, 10_000), category: 'general', restricted: false, author_membership_id: null, created_at: new Date(),
    });
    await tx.collection('career_applications').updateOne({ id: app.id }, { $set: { crm_summary_note_id: row.id } });
  }

  /** Recruitment comments become CRM remarks, internal notes restricted remarks; each only once. */
  async carryNotes(tx: TenantTx, app: Doc, candidateId: string) {
    for (const n of await tx.collection('career_notes').find({ application_id: app.id, crm_note_id: null }, { sort: { created_at: 1 } })) {
      const row = await tx.collection('candidate_notes').insert({
        candidate_id: candidateId, body: `[${app.code}] ${n.body}`.slice(0, 10_000), category: 'general', restricted: n.kind === 'internal',
        author_membership_id: n.author_membership_id ?? null, created_at: n.created_at,
      });
      await tx.collection('career_notes').updateOne({ id: n.id }, { $set: { crm_note_id: row.id } });
    }
  }
}
