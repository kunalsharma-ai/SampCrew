import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import {
  attendanceRegistrationInput,
  bulkInviteInput,
  type BulkInviteInput,
  salaryBreakupInput,
  type SalaryBreakupInput,
  compensationSettingsInput,
  correctEmploymentInput,
  confirmationDecisionInput,
  type CompensationSettingsInput,
  inviteInput,
  type InviteInput,
  confirmInput,
  employeeLoginActionInput,
  employeeLoginInput,
  PHOTO_MAX_BYTES,
  createEmployeeInput,
  type CreateEmployeeInput,
  designationInput,
  duplicateCheckInput,
  employeeDraftInput,
  employeeExportQuery,
  employeeListQuery,
  exitInput,
  extendProbationInput,
  sensitiveInput,
  transferInput,
  updateEmployeeInput,
} from '@crew/contracts';
import { z } from 'zod';
import { RequireFeature, RequirePermission } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { sendFile } from '../../platform/export/tabular';
import { AssetsService } from '../assets/assets.service';
import { CompensationService } from './compensation.service';
import { EmployeesService } from './employees.service';

const linkInput = z.object({ membershipId: z.uuid() });
const designationPatch = designationInput.partial();

@Controller('designations')
export class DesignationsController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermission('org:read')
  @Doc({ summary: 'List designations (job titles) with headcount' })
  list() {
    return this.employees.listDesignations();
  }

  @Post()
  @RequirePermission('org:manage')
  @Doc({ summary: 'Create a designation', body: designationInput })
  create(@Body(new ZodPipe(designationInput)) body: z.infer<typeof designationInput>) {
    return this.employees.createDesignation(body);
  }

  @Patch(':id')
  @RequirePermission('org:manage')
  @Doc({ summary: 'Rename or re-level a designation', body: designationPatch })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(designationPatch)) body: z.infer<typeof designationPatch>) {
    return this.employees.updateDesignation(id, body);
  }

  @Delete(':id')
  @RequirePermission('org:manage')
  @HttpCode(204)
  @Doc({ summary: 'Archive a designation no current employee holds' })
  async archive(@Param('id', UuidPipe) id: string) {
    await this.employees.archiveDesignation(id);
  }
}

@Controller('employees')
export class EmployeesController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly assets: AssetsService,
    private readonly compensation: CompensationService,
  ) {}

  @Get()
  @RequirePermission('employees:read')
  @Doc({ summary: 'Employee directory, limited to the records your roles cover', query: employeeListQuery })
  list(@Query(new ZodPipe(employeeListQuery)) q: z.infer<typeof employeeListQuery>) {
    return this.employees.list(q);
  }

  @Get('export.csv')
  @RequirePermission('employees:export')
  @Doc({ summary: 'The directory as CSV with chosen columns (same scope and filters as the list; audited)', query: employeeExportQuery })
  async exportCsv(@Query(new ZodPipe(employeeExportQuery)) q: z.infer<typeof employeeExportQuery>, @Res() res: Response) {
    sendFile(res, await this.employees.exportCsv(q, 'csv'), 'csv');
  }

  @Get('export-full.xlsx')
  @RequirePermission('employees:export')
  @Doc({ summary: 'Everything stored about people as Excel: the Import employees columns, salary, bank and ID (when allowed), custom fields and status (audited)', query: employeeExportQuery })
  async exportFullXlsx(@Query(new ZodPipe(employeeExportQuery)) q: z.infer<typeof employeeExportQuery>, @Res() res: Response) {
    sendFile(res, await this.employees.exportFull(q, 'xlsx'), 'xlsx', 'Employees');
  }

  @Get('export-full.csv')
  @RequirePermission('employees:export')
  @Doc({ summary: 'Everything stored about people as CSV (same columns and rules as the Excel full export; audited)', query: employeeExportQuery })
  async exportFullCsv(@Query(new ZodPipe(employeeExportQuery)) q: z.infer<typeof employeeExportQuery>, @Res() res: Response) {
    sendFile(res, await this.employees.exportFull(q, 'csv'), 'csv');
  }

  @Get('export.xlsx')
  @RequirePermission('employees:export')
  @Doc({ summary: 'The directory as an Excel workbook with chosen columns (same scope and filters as the list; audited)', query: employeeExportQuery })
  async exportXlsx(@Query(new ZodPipe(employeeExportQuery)) q: z.infer<typeof employeeExportQuery>, @Res() res: Response) {
    sendFile(res, await this.employees.exportCsv(q, 'xlsx'), 'xlsx', 'Employees');
  }

  @Post('duplicate-check')
  @HttpCode(200)
  @RequirePermission('employees:create')
  @Doc({ summary: 'Existing records that may be the same person (by email, phone, or name and date of birth)', body: duplicateCheckInput })
  duplicateCheck(@Body(new ZodPipe(duplicateCheckInput)) body: z.infer<typeof duplicateCheckInput>) {
    return this.employees.duplicates(body);
  }

  @Get('confirmations/pending')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Confirmations due in the next 30 days and people who just became permanent, among those you look after (the confirmations pop-up)' })
  pendingConfirmations() {
    return this.employees.pendingConfirmations();
  }

  @Get('next-code')
  @RequirePermission('employees:create')
  @Doc({ summary: 'The employee ID the next hire gets when none is typed (a preview: nothing is reserved)' })
  nextCode() {
    return this.employees.previewNextCode();
  }

  @Get('drafts')
  @RequirePermission('employees:create')
  @Doc({ summary: 'Your unfinished hires' })
  drafts() {
    return this.employees.drafts();
  }

  @Post('drafts')
  @RequirePermission('employees:create')
  @Doc({ summary: 'Save an unfinished hire to resume later', body: employeeDraftInput })
  createDraft(@Body(new ZodPipe(employeeDraftInput)) body: z.infer<typeof employeeDraftInput>) {
    return this.employees.saveDraft(null, body);
  }

  @Put('drafts/:id')
  @RequirePermission('employees:create')
  @Doc({ summary: 'Update an unfinished hire', body: employeeDraftInput })
  updateDraft(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(employeeDraftInput)) body: z.infer<typeof employeeDraftInput>) {
    return this.employees.saveDraft(id, body);
  }

  @Delete('drafts/:id')
  @HttpCode(204)
  @RequirePermission('employees:create')
  @Doc({ summary: 'Discard an unfinished hire' })
  async deleteDraft(@Param('id', UuidPipe) id: string) {
    await this.employees.deleteDraft(id);
  }

  @Get('me')
  @Doc({ summary: 'Your own employee record, if your login is linked to one' })
  me() {
    return this.employees.me();
  }

  @Post()
  @RequirePermission('employees:create')
  @Doc({ summary: 'Hire: create the employee, job record, onboarding checklist and (optionally) a SampCrew invitation', body: createEmployeeInput })
  create(@Body(new ZodPipe(createEmployeeInput)) body: CreateEmployeeInput) {
    const assetIds = body.assetIds ?? [];
    // Add Employee (issue #91): the custom employee fields the Super Workspace made required are checked even when the
    // form sent none. Imports and offers create employees without them and fill them in later.
    return this.employees.create({ ...body, customFields: body.customFields ?? {} }, assetIds.length ? (tx, id) => this.assets.assignAtHire(tx, id, assetIds, 'Handed over when they were added') : undefined);
  }

  @Post('invitations')
  @HttpCode(200)
  @RequirePermission('employees:update')
  @Doc({ summary: 'Send the welcome email with a temporary password to many people at once (after an import), optionally asking each for onboarding documents', body: bulkInviteInput })
  bulkInvite(@Body(new ZodPipe(bulkInviteInput)) body: BulkInviteInput) {
    return this.employees.bulkInvite(body);
  }

  @Post(':id/invitation')
  @HttpCode(200)
  @RequirePermission('employees:update')
  @Doc({ summary: 'Send (or send again) the welcome email: the sign-in name, a new temporary password, how to sign in and the documents to upload. To the work email, the personal email or both', body: inviteInput })
  invite(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(inviteInput)) body: InviteInput) {
    return this.employees.invite(id, body.deliverTo);
  }

  @Get(':id/invitations')
  @RequirePermission('employees:read')
  @Doc({ summary: 'The welcome emails sent to this person, with their delivery status' })
  invitations(@Param('id', UuidPipe) id: string) {
    return this.employees.invitationHistory(id);
  }

  @Get(':id/compensation')
  @RequirePermission('employees:read')
  @Doc({ summary: 'The salary breakup (current and earlier revisions): HR who add employees and payroll only' })
  compensationOf(@Param('id', UuidPipe) id: string) {
    return this.compensation.history(id);
  }

  @Post(':id/compensation')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Revise the salary breakup from a date (the earlier one is kept in the history)', body: salaryBreakupInput })
  reviseCompensation(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(salaryBreakupInput)) body: SalaryBreakupInput) {
    return this.compensation.revise(id, body);
  }

  @Put(':id/compensation/:revisionId')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Correct a salary entered wrongly: the revision is changed in place (note says what was wrong; audited with the totals before and after)', body: salaryBreakupInput })
  correctCompensation(@Param('id', UuidPipe) id: string, @Param('revisionId', UuidPipe) revisionId: string, @Body(new ZodPipe(salaryBreakupInput)) body: SalaryBreakupInput) {
    return this.compensation.correct(id, revisionId, body);
  }

  @Get(':id')
  @RequirePermission('employees:read')
  @Doc({ summary: 'Employee profile with the actions you may take on it' })
  get(@Param('id', UuidPipe) id: string) {
    return this.employees.get(id);
  }

  @Patch(':id')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Update profile fields. Employees may change only their preferred name, personal email and phone.', body: updateEmployeeInput })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(updateEmployeeInput)) body: z.infer<typeof updateEmployeeInput>) {
    return this.employees.update(id, body);
  }

  @Put(':id/employment')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Edit employment details (issue #161): correct the employee ID, joining date, employment type, grade, probation end and confirmation date in place; set designation, department, Reports To, office and company as a job change from today; set the HR manager and fields added in Form management. Fields turned off in Form management (Edit employment details) are refused. A reason is required.', body: correctEmploymentInput })
  correctEmployment(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(correctEmploymentInput)) body: z.infer<typeof correctEmploymentInput>) {
    return this.employees.correctEmployment(id, body);
  }

  @Post(':id/confirmation')
  @HttpCode(200)
  @RequirePermission('employees:update')
  @Doc({ summary: 'Answer a confirmation reminder: confirm (permanent on the Confirmed on date, automatically; at once when already due) or extend the probation to a new Confirmed on date', body: confirmationDecisionInput })
  decideConfirmation(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(confirmationDecisionInput)) body: z.infer<typeof confirmationDecisionInput>) {
    return this.employees.decideConfirmation(id, body);
  }

  @Post(':id/permanent-seen')
  @HttpCode(200)
  @RequirePermission('employees:update')
  @Doc({ summary: 'HR has seen that this person became permanent (closes it in the confirmations pop-up)' })
  acknowledgePermanent(@Param('id', UuidPipe) id: string) {
    return this.employees.acknowledgePermanent(id);
  }

  @Get(':id/employment-extras')
  @RequirePermission('employees:read')
  @Doc({ summary: 'The values of fields added to Edit employment details in Form management, for one person (issue #161)' })
  employmentExtras(@Param('id', UuidPipe) id: string) {
    return this.employees.employmentExtras(id);
  }

  @Get(':id/360')
  @RequirePermission('employees:read')
  @Doc({ summary: 'Employee 360: attendance, leave, pay, performance, learning, recognition, requests and documents at a glance, each only when your access covers it, with an activity timeline' })
  summary360(@Param('id', UuidPipe) id: string) {
    return this.employees.summary360(id);
  }

  @Get(':id/history')
  @RequirePermission('employees:read')
  @Doc({ summary: 'Effective-dated job history and lifecycle events' })
  history(@Param('id', UuidPipe) id: string) {
    return this.employees.history(id);
  }

  @Get(':id/reports')
  @RequirePermission('employees:read')
  @Doc({ summary: 'Direct reports' })
  reports(@Param('id', UuidPipe) id: string) {
    return this.employees.reports(id);
  }

  @Get(':id/sensitive')
  @RequirePermission('employees:sensitive:read')
  @Doc({ summary: 'Bank, tax and national ID details (MFA required; every view is audited)' })
  sensitive(@Param('id', UuidPipe) id: string) {
    return this.employees.getSensitive(id);
  }

  @Put(':id/sensitive')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Set bank, tax and national ID details (stored encrypted)', body: sensitiveInput })
  putSensitive(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(sensitiveInput)) body: z.infer<typeof sensitiveInput>) {
    return this.employees.putSensitive(id, body);
  }

  @Post(':id/link-login')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Link an existing workspace member to this employee record', body: linkInput })
  link(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(linkInput)) body: z.infer<typeof linkInput>) {
    return this.employees.link(id, body.membershipId);
  }

  @Post(':id/login')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Give an employee without a login a SampCrew login: an emailed invitation, or a login with a temporary password they change at first sign-in', body: employeeLoginInput })
  createLogin(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(employeeLoginInput)) body: z.infer<typeof employeeLoginInput>) {
    return this.employees.createLogin(id, body);
  }

  @Get(':id/login')
  @RequirePermission('users:manage')
  @Doc({ summary: "The employee's login ID and sign-in state (passwords are stored only as one-way hashes and are never shown)" })
  loginDetails(@Param('id', UuidPipe) id: string) {
    return this.employees.loginDetails(id);
  }

  @Post(':id/login/actions')
  @HttpCode(200)
  @RequirePermission('users:manage')
  @Doc({ summary: 'Reset the password (new temporary one shown once), force a change at next sign-in, lock or unlock sign-in to this workspace, or sign out (audited)', body: employeeLoginActionInput })
  loginAction(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(employeeLoginActionInput)) body: z.infer<typeof employeeLoginActionInput>) {
    return this.employees.loginAction(id, body);
  }

  @Get(':id/attendance-registration')
  @RequireFeature('attendance_basic')
  @RequirePermission('attendance:read')
  @Doc({ summary: "The employee's usual shift and attendance-machine enrolment numbers" })
  attendanceRegistration(@Param('id', UuidPipe) id: string) {
    return this.employees.attendanceRegistration(id);
  }

  @Put(':id/attendance-registration')
  @RequireFeature('attendance_basic')
  @RequirePermission('employees:update')
  @Doc({ summary: 'Register the employee for attendance: usual shift and enrolment numbers (replaces both; punches already received are applied)', body: attendanceRegistrationInput })
  saveAttendanceRegistration(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(attendanceRegistrationInput)) body: z.infer<typeof attendanceRegistrationInput>) {
    return this.employees.saveAttendanceRegistration(id, body);
  }

  @Get(':id/photo')
  @RequirePermission('employees:read')
  @Doc({ summary: "The employee's photo (PNG, JPEG or WebP)" })
  async photo(@Param('id', UuidPipe) id: string, @Res() res: Response) {
    const f = await this.employees.openPhoto(id);
    res.setHeader('content-type', f.contentType);
    res.setHeader('content-length', String(f.size));
    res.setHeader('cache-control', 'private, max-age=300');
    res.setHeader('x-content-type-options', 'nosniff');
    f.stream.pipe(res);
  }

  @Put(':id/photo')
  @RequirePermission('employees:read')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } }))
  @Doc({ summary: 'Set the photo (multipart/form-data: file). PNG, JPEG or WebP up to 5 MB. HR, or the employee for themselves.' })
  setPhoto(@Param('id', UuidPipe) id: string, @UploadedFile() file?: { mimetype: string; size: number; buffer: Buffer }) {
    return this.employees.setPhoto(id, file);
  }

  @Delete(':id/photo')
  @HttpCode(204)
  @RequirePermission('employees:read')
  @Doc({ summary: 'Remove the photo' })
  async removePhoto(@Param('id', UuidPipe) id: string) {
    await this.employees.removePhoto(id);
  }

  @Post(':id/job-changes')
  @RequirePermission('employees:lifecycle')
  @Doc({ summary: 'Transfer, promote or change manager, effective on a date (future dates take effect automatically)', body: transferInput })
  changeJob(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(transferInput)) body: z.infer<typeof transferInput>) {
    return this.employees.changeJob(id, body);
  }

  @Post(':id/confirm')
  @RequirePermission('employees:lifecycle')
  @Doc({ summary: 'Confirm after probation', body: confirmInput })
  confirm(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(confirmInput)) body: z.infer<typeof confirmInput>) {
    return this.employees.confirm(id, body);
  }

  @Post(':id/extend-probation')
  @RequirePermission('employees:lifecycle')
  @Doc({ summary: 'Extend probation', body: extendProbationInput })
  extend(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(extendProbationInput)) body: z.infer<typeof extendProbationInput>) {
    return this.employees.extendProbation(id, body);
  }

  @Post(':id/exit')
  @RequirePermission('employees:lifecycle')
  @Doc({ summary: 'Record a resignation or termination; access ends after the last working day', body: exitInput })
  exit(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(exitInput)) body: z.infer<typeof exitInput>) {
    return this.employees.scheduleExit(id, body);
  }

  @Post(':id/withdraw-exit')
  @RequirePermission('employees:lifecycle')
  @Doc({ summary: 'Withdraw a scheduled exit' })
  withdraw(@Param('id', UuidPipe) id: string) {
    return this.employees.withdrawExit(id);
  }
}

/** The company's salary components for Compensation on Add Employee (Super Workspace, or an HR Workspace it allowed). */
@Controller('compensation')
export class CompensationController {
  constructor(private readonly compensation: CompensationService) {}

  @Get('settings')
  @RequirePermission('employees:read')
  @Doc({ summary: 'The salary components (Basic, HRA, Special, Internet, KRA...), the currency and the usual pay days' })
  settings() {
    return this.compensation.settings();
  }

  @Put('settings')
  @RequirePermission('employees:read')
  @Doc({ summary: 'Rename, add, order or switch off salary components (Super Workspace, or an HR Workspace it allowed)', body: compensationSettingsInput })
  save(@Body(new ZodPipe(compensationSettingsInput)) body: CompensationSettingsInput) {
    return this.compensation.saveSettings(body);
  }
}
