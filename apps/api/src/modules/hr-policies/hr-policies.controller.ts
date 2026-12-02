import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res, UploadedFile as File, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  POLICY_CATEGORIES, POLICY_CONCERN_STATUSES, POLICY_PRIORITIES, POLICY_STATUSES, policyAckInput, policyConcernInput, policyConcernReplyInput, policyFromTemplateInput, policyInput,
  policyObservationCommentInput, policyObservationInput, policyPublishInput, policyReportQuery, policyReviewInput, policySettingsInput,
  type PolicyAckInput, type PolicyConcernInput, type PolicyConcernReplyInput, type PolicyFromTemplateInput, type PolicyInput, type PolicyObservationInput,
  type PolicyPublishInput, type PolicyReportQuery, type PolicyReviewInput, type PolicySettingsInput,
} from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { contentDisposition } from '../../platform/http/content-disposition';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import type { UploadedFile } from '../documents/documents.service';
import { HrPoliciesService } from './hr-policies.service';
import { HrPolicyReportsService } from './hr-policy-reports.service';

const concernsQuery = z.object({ status: z.enum(POLICY_CONCERN_STATUSES).optional() });
const listQuery = z.object({ category: z.enum(POLICY_CATEGORIES).optional(), status: z.enum(POLICY_STATUSES).optional(), q: z.string().trim().max(80).optional() });
const statusInput = z.object({ action: z.enum(['unpublish', 'archive', 'restore']) }).strict();
const quickInput = z.object({ visible: z.boolean().optional(), priority: z.enum(POLICY_PRIORITIES).optional() }).strict();
const versionParam = z.coerce.number().int().min(1).max(10_000);
const observationsQuery = z.object({ employeeId: z.uuid().optional() });
const salaryInput = z.object({ note: z.string().trim().min(2, 'Write what was checked or changed').max(2000) }).strict();
const FILE_MAX = 15 * 1024 * 1024;

/**
 * HR Policies & Compliance (1 December 2026). Everyone reads and acknowledges the policies that apply to them; the
 * Super Workspace (and an HR Workspace it handed parts to) manages them, tracks compliance and downloads reports.
 * Every check is in the services (policy-access.ts): who manages, who sees reports, who answers concerns.
 */
@Controller('hr-policies')
export class HrPoliciesController {
  constructor(
    private readonly policies: HrPoliciesService,
    private readonly reports: HrPolicyReportsService,
  ) {}

  // Everyone -----------------------------------------------------------------------------------------------------------

  @Get('mine')
  @Doc({ summary: 'The HR policies that apply to me, with my acknowledgment status, the declaration and what else I may do' })
  mine() {
    return this.policies.mine();
  }

  @Get('mine/history')
  @Doc({ summary: 'My acknowledgment history: every policy and version I acknowledged, with receipt and time' })
  history() {
    return this.policies.myHistory();
  }

  @Post('acknowledge')
  @HttpCode(200)
  @Doc({ summary: 'Submit Acknowledgment: the ticked policies (each at the version shown) and the declaration. One immutable record per policy', body: policyAckInput })
  acknowledge(@Body(new ZodPipe(policyAckInput)) body: PolicyAckInput) {
    return this.policies.acknowledge(body);
  }

  @Post('views/:id/ping')
  @HttpCode(200)
  @Doc({ summary: 'Keeps a policy "open" record alive while the policy is on screen (the time open is measured by the server)' })
  ping(@Param('id', UuidPipe) id: string) {
    return this.policies.ping(id);
  }

  @Get('concerns')
  @Doc({ summary: 'Concerns and clarification requests: my own, or (Super Workspace, HR handed reports or concerns) those of the people looked after', query: concernsQuery })
  concerns(@Query(new ZodPipe(concernsQuery)) q: z.infer<typeof concernsQuery>) {
    return this.policies.concerns(q.status);
  }

  @Post('concerns')
  @Doc({ summary: 'Raise a concern or ask for clarification about a policy (never marks it accepted)', body: policyConcernInput })
  raiseConcern(@Body(new ZodPipe(policyConcernInput)) body: PolicyConcernInput) {
    return this.policies.raiseConcern(body);
  }

  @Put('concerns/:id')
  @Doc({ summary: 'Answer or close a concern (Super Workspace, or HR handed "Answer concerns")', body: policyConcernReplyInput })
  reply(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(policyConcernReplyInput)) body: PolicyConcernReplyInput) {
    return this.policies.replyConcern(id, body);
  }

  @Get('files/:id')
  @Doc({ summary: 'Download a policy attachment (people the policy applies to, and policy editors)' })
  async file(@Param('id', UuidPipe) id: string, @Res() res: Response) {
    const f = await this.policies.openFile(id);
    res.setHeader('content-type', f.type);
    res.setHeader('content-length', String(f.size));
    res.setHeader('content-disposition', contentDisposition('attachment', f.name));
    res.setHeader('cache-control', 'private, no-store');
    f.stream.pipe(res);
  }

  @Get('settings')
  @Doc({ summary: 'HR policy settings: privacy controls (IP, device), reminders, email and the declaration text' })
  settings() {
    return this.policies.settings();
  }

  @Put('settings')
  @Doc({ summary: 'Super Workspace: save the HR policy settings', body: policySettingsInput })
  saveSettings(@Body(new ZodPipe(policySettingsInput)) body: PolicySettingsInput) {
    return this.policies.saveSettings(body);
  }

  // Reports (Super Workspace; HR handed "Compliance reports") ----------------------------------------------------------

  @Get('dashboard')
  @Doc({ summary: 'Compliance dashboard: totals, by category, department and HR Workspace, deadlines, reviews due, recent acknowledgments', query: policyReportQuery })
  dashboard(@Query(new ZodPipe(policyReportQuery)) q: PolicyReportQuery) {
    return this.reports.dashboard(q);
  }

  @Get('policies')
  @Doc({ summary: 'All policies with their acknowledgment figures (editors see drafts too)', query: listQuery })
  list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.reports.policies(q);
  }

  @Get('records')
  @Doc({ summary: 'Status of every person against every policy that applies to them, filtered and paged', query: policyReportQuery })
  records(@Query(new ZodPipe(policyReportQuery)) q: PolicyReportQuery) {
    return this.reports.records(q);
  }

  @Get('acknowledgments')
  @Doc({ summary: 'The acknowledgment log: one immutable record per person, policy and version (server time, IP, device, time open)', query: policyReportQuery })
  acknowledgments(@Query(new ZodPipe(policyReportQuery)) q: PolicyReportQuery) {
    return this.reports.acknowledgments(q);
  }

  @Get('report')
  @Doc({ summary: 'Download the compliance report as Excel (summary, status by person, acknowledgment log, concerns) or PDF, with the filters (audited)', query: policyReportQuery })
  async report(@Query(new ZodPipe(policyReportQuery)) q: PolicyReportQuery, @Res() res: Response) {
    const f = await this.reports.export(q);
    res.setHeader('content-type', f.contentType);
    res.setHeader('content-disposition', contentDisposition('attachment', f.fileName));
    res.setHeader('cache-control', 'private, no-store');
    res.send(f.content);
  }

  // Appraisal and salary links -----------------------------------------------------------------------------------------

  @Get('appraisal')
  @Doc({ summary: 'Policies mapped to appraisal parameters, and the people the caller may record observations about' })
  appraisal() {
    return this.reports.appraisalMap();
  }

  @Get('observations')
  @Doc({ summary: 'Evidence-based policy observations: my own, my team\'s, or those of the people HR looks after', query: observationsQuery })
  observations(@Query(new ZodPipe(observationsQuery)) q: z.infer<typeof observationsQuery>) {
    return this.reports.observations(q.employeeId);
  }

  @Post('observations')
  @Doc({ summary: 'Record an observation (reporting manager, HR or Super Workspace): rating, positives, violations, evidence, recommendation, remarks', body: policyObservationInput })
  observe(@Body(new ZodPipe(policyObservationInput)) body: PolicyObservationInput) {
    return this.reports.observe(body);
  }

  @Put('observations/:id/comment')
  @Doc({ summary: 'The employee\'s own comment on an observation about them', body: policyObservationCommentInput })
  comment(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(policyObservationCommentInput)) body: z.infer<typeof policyObservationCommentInput>) {
    return this.reports.commentObservation(id, body.comment);
  }

  @Get('salary-reviews')
  @Doc({ summary: 'Salary reviews opened by revised monetary policies (Super Workspace, payroll administrators). Pay is never changed automatically' })
  salaryReviews() {
    return this.reports.salaryReviews();
  }

  @Post('salary-reviews/:id/done')
  @HttpCode(200)
  @Doc({ summary: 'Close a salary review with what was checked or changed', body: salaryInput })
  salaryDone(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(salaryInput)) body: z.infer<typeof salaryInput>) {
    return this.reports.reviewSalary(id, body.note);
  }

  // Managing policies (Super Workspace; HR handed "Create and edit policies") --------------------------------------------

  @Get('templates')
  @Doc({ summary: 'The Indian HR policy template library (monetary, non-monetary and statutory), and which are in use' })
  templates() {
    return this.policies.templates();
  }

  @Post('admin')
  @Doc({ summary: 'Create a policy from scratch (a draft)', body: policyInput })
  create(@Body(new ZodPipe(policyInput)) body: PolicyInput) {
    return this.policies.create(body);
  }

  @Post('admin/from-template')
  @Doc({ summary: 'Create a draft policy from a template, for chosen states and establishment type', body: policyFromTemplateInput })
  fromTemplate(@Body(new ZodPipe(policyFromTemplateInput)) body: PolicyFromTemplateInput) {
    return this.policies.fromTemplate(body);
  }

  @Get('admin/:id')
  @Doc({ summary: 'A policy as its editor sees it: fields, clauses with Clause IDs, versions, files and what publishing now would change' })
  get(@Param('id', UuidPipe) id: string) {
    return this.policies.adminGet(id);
  }

  @Put('admin/:id')
  @Doc({ summary: 'Save a policy and its clauses (people see content changes once a new version is published)', body: policyInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(policyInput)) body: PolicyInput) {
    return this.policies.update(id, body);
  }

  @Put('admin/:id/quick')
  @Doc({ summary: 'Show or hide a policy, or make it mandatory or optional (at once, no new version)', body: quickInput })
  quick(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(quickInput)) body: z.infer<typeof quickInput>) {
    return this.policies.quick(id, body);
  }

  @Post('admin/:id/review')
  @HttpCode(200)
  @Doc({ summary: 'Send for review, approve or ask for changes (approving: Super Workspace)', body: policyReviewInput })
  review(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(policyReviewInput)) body: PolicyReviewInput) {
    return this.policies.review(id, body);
  }

  @Post('admin/:id/publish')
  @HttpCode(200)
  @Doc({ summary: 'Super Workspace: publish the next version; asks for fresh acknowledgment only when its changes need it', body: policyPublishInput })
  publish(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(policyPublishInput)) body: PolicyPublishInput) {
    return this.policies.publish(id, body);
  }

  @Post('admin/:id/status')
  @HttpCode(200)
  @Doc({ summary: 'Super Workspace: unpublish, archive or restore (versions and acknowledgments always stay)', body: statusInput })
  status(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(statusInput)) body: z.infer<typeof statusInput>) {
    return this.policies.setStatus(id, body.action);
  }

  @Post('admin/:id/duplicate')
  @Doc({ summary: 'Copy a policy into a new draft' })
  duplicate(@Param('id', UuidPipe) id: string) {
    return this.policies.duplicate(id);
  }

  @Get('admin/:id/versions/:version')
  @Doc({ summary: 'One published version: its frozen content, the previous version and what changed' })
  version(@Param('id', UuidPipe) id: string, @Param('version', new ZodPipe(versionParam)) version: number) {
    return this.policies.version(id, version);
  }

  @Delete('admin/:id')
  @Doc({ summary: 'Delete a policy (password confirmed). It leaves every workspace; its versions and acknowledgments stay' })
  remove(@Param('id', UuidPipe) id: string) {
    return this.policies.remove(id);
  }

  @Post('admin/:id/files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: FILE_MAX, files: 1 } }))
  @Doc({ summary: 'Attach a PDF, DOCX or other supporting document to a policy (multipart/form-data: file). Up to 15 MB' })
  upload(@Param('id', UuidPipe) id: string, @File() file?: UploadedFile) {
    return this.policies.upload(id, file);
  }

  @Delete('admin/:id/files/:fileId')
  @Doc({ summary: 'Remove an attachment from a policy (password confirmed)' })
  removeFile(@Param('id', UuidPipe) id: string, @Param('fileId', UuidPipe) fileId: string) {
    return this.policies.removeFile(id, fileId);
  }

  // Last: /:id would match the routes above.
  @Get(':id')
  @Doc({ summary: 'One policy as I see it: the clauses that apply to me, what changed since I last acknowledged, my history and concerns' })
  one(@Param('id', UuidPipe) id: string) {
    return this.policies.myPolicy(id);
  }
}
