import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import {
  PAY_CATEGORIES, payslipEmailTemplateInput, type PayslipEmailTemplate, salaryAdjustmentInput, type SalaryAdjustmentInput, salaryBreakupInput, type SalaryBreakupInput,
  salaryPaymentInput, type SalaryPaymentInput, salaryPolicyInput, type SalaryPolicyInput, salaryProfileInput, type SalaryProfileInput,
} from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { RequireFeature } from '../../platform/authz/decorators';
import { contentDisposition } from '../../platform/http/content-disposition';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { SalaryCyclesService } from './salary-cycles.service';
import { SalaryService } from './salary.service';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'A month such as 2026-11');
const monthQuery = z.object({ month: month.optional() });
const payslipsQuery = z.object({ month: month.optional(), all: z.enum(['true', 'false']).optional() });
const employeesQuery = z.object({
  month: month.optional(), q: z.string().trim().max(120).optional(), departmentId: z.uuid().optional(), designationId: z.uuid().optional(),
  category: z.enum(PAY_CATEGORIES).optional(), employmentType: z.string().max(40).optional(), minGross: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  maxGross: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(), pf: z.enum(['yes', 'no']).optional(), esi: z.enum(['yes', 'no']).optional(),
  payrollStatus: z.string().max(40).optional(), paymentStatus: z.string().max(40).optional(),
});
const reportQuery = z.object({
  from: month.optional(), to: month.optional(), departmentId: z.uuid().optional(), employeeId: z.uuid().optional(), category: z.enum(PAY_CATEGORIES).optional(),
  status: z.string().max(40).optional(), paymentStatus: z.string().max(40).optional(),
});
const exportQuery = reportQuery.extend({ format: z.enum(['xlsx', 'pdf']).default('xlsx') });
const policyQuery = z.object({ on: z.iso.date().optional() });
const noteInput = z.object({ note: z.string().trim().max(500).nullable().default(null) }).strict();
const reasonInput = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
const holdInput = z.object({ hold: z.boolean(), reason: z.string().trim().max(300).nullable().default(null) }).strict()
  .refine((v) => !v.hold || (v.reason ?? '').length >= 3, { message: 'Say why the salary is held', path: ['reason'] });
const sendInput = z.object({ statementIds: z.array(z.uuid()).min(1).max(2000).nullable().default(null) }).strict();
const reviseInput = z.object({ breakup: salaryBreakupInput, reason: z.string().trim().min(3).max(300) }).strict();
const templateInput = z.object({ template: payslipEmailTemplateInput.nullable() }).strict();
const previewInput = z.object({ template: payslipEmailTemplateInput.optional(), statementId: z.uuid().nullable().default(null) }).strict();
const testInput = z.object({ to: z.email(), template: payslipEmailTemplateInput.optional(), statementId: z.uuid().nullable().default(null) }).strict();

function sendBinary(res: Response, f: { fileName: string; content: Buffer; type: string }, inline = false) {
  res.setHeader('content-type', f.type);
  res.setHeader('content-disposition', contentDisposition(inline ? 'inline' : 'attachment', f.fileName));
  res.setHeader('cache-control', 'private, no-store');
  res.send(f.content);
}

/**
 * My Salary and My Payslips (every level: your own salary only) and Salary Management (Super Workspace, and HR Workspace
 * within the switches the Super Workspace gave it). Who may see or change what is checked in the services, per person.
 */
@Controller('salary')
@RequireFeature('payroll')
export class SalaryController {
  constructor(private readonly salary: SalaryService, private readonly cycles: SalaryCyclesService) {}

  @Get('access')
  @Doc({ summary: 'Your level and the Salary Management switches you have' })
  access() {
    return this.salary.access();
  }

  // My Salary / My Payslips -------------------------------------------------------------------------------------

  @Get('me')
  @Doc({ summary: 'My Salary: your own salary for a month with every line explained (a live estimate until the month is calculated)', query: monthQuery })
  mine(@Query(new ZodPipe(monthQuery)) q: z.infer<typeof monthQuery>) {
    return this.salary.month('me', q.month);
  }

  @Get('payslips')
  @Doc({ summary: 'My Payslips (all=true: every payslip you may generate, for Salary Management)', query: payslipsQuery })
  payslips(@Query(new ZodPipe(payslipsQuery)) q: z.infer<typeof payslipsQuery>) {
    return this.salary.payslips({ month: q.month, all: q.all === 'true' });
  }

  @Get('payslips/:id/pdf')
  @Doc({ summary: 'Download a payslip PDF (your own, or one you may generate)' })
  async payslipPdf(@Param('id', UuidPipe) id: string, @Res() res: Response) {
    const f = await this.salary.pdf(id);
    sendBinary(res, { ...f, type: 'application/pdf' });
  }

  // Salary Management: people ----------------------------------------------------------------------------------

  @Get('employees')
  @Doc({ summary: 'Salary Management: people with their salary for a month, with filters', query: employeesQuery })
  employees(@Query(new ZodPipe(employeesQuery)) q: z.infer<typeof employeesQuery>) {
    return this.salary.employees(q);
  }

  @Get('employees/:id')
  @Doc({ summary: 'One person\'s salary for a month (the same view as My Salary)', query: monthQuery })
  employee(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(monthQuery)) q: z.infer<typeof monthQuery>) {
    return this.salary.month(id, q.month);
  }

  @Get('employees/:id/profile')
  @Doc({ summary: 'A person\'s payroll settings: category, PF/ESI/PT, pay day, exceptions, revisions' })
  profile(@Param('id', UuidPipe) id: string) {
    return this.salary.profile(id);
  }

  @Put('employees/:id/profile')
  @Doc({ summary: 'Save a person\'s payroll settings', body: salaryProfileInput })
  saveProfile(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(salaryProfileInput)) body: SalaryProfileInput) {
    return this.salary.saveProfile(id, body);
  }

  @Post('employees/:id/revisions')
  @Doc({ summary: 'Revise a salary from a date (a new breakup; past final months never change)', body: reviseInput })
  revise(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(reviseInput)) body: { breakup: SalaryBreakupInput; reason: string }) {
    return this.salary.revise(id, { ...body.breakup, reason: body.reason });
  }

  // Policy and email template ---------------------------------------------------------------------------------

  @Get('policy')
  @Doc({ summary: 'The salary policy in force (divisor, half days, PF, ESI, PT, rules, pay dates, monthly cycle)', query: policyQuery })
  policy(@Query(new ZodPipe(policyQuery)) q: z.infer<typeof policyQuery>) {
    return this.salary.policy(q.on);
  }

  @Put('policy')
  @Doc({ summary: 'Save the salary policy from a date (each part needs its Salary Management switch for an HR Workspace)', body: salaryPolicyInput })
  savePolicy(@Body(new ZodPipe(salaryPolicyInput)) body: SalaryPolicyInput) {
    return this.salary.savePolicy(body);
  }

  @Get('email-template')
  @Doc({ summary: 'The payslip email template' })
  template() {
    return this.salary.template();
  }

  @Put('email-template')
  @Doc({ summary: 'Save the payslip email template (template: null restores the default)', body: templateInput })
  saveTemplate(@Body(new ZodPipe(templateInput)) body: { template: PayslipEmailTemplate | null }) {
    return this.salary.saveTemplate(body.template);
  }

  @Post('email-template/preview')
  @HttpCode(200)
  @Doc({ summary: 'Preview the payslip email with sample or a real payslip\'s data', body: previewInput })
  preview(@Body(new ZodPipe(previewInput)) body: z.infer<typeof previewInput>) {
    return this.salary.preview(body);
  }

  @Post('email-template/test')
  @HttpCode(200)
  @Doc({ summary: 'Send a test payslip email', body: testInput })
  testEmail(@Body(new ZodPipe(testInput)) body: z.infer<typeof testInput>) {
    return this.salary.testEmail(body);
  }

  // Monthly cycles ----------------------------------------------------------------------------------------------

  @Get('cycles')
  @Doc({ summary: 'Monthly salary cycles with their stage and totals' })
  listCycles() {
    return this.cycles.list();
  }

  @Get('cycles/:month')
  @Doc({ summary: 'One month: every statement, exceptions, totals and what you may do next' })
  cycle(@Param('month', new ZodPipe(month)) m: string) {
    return this.cycles.get(m);
  }

  @Post('cycles/:month/generate')
  @HttpCode(200)
  @Doc({ summary: 'Calculate (or recalculate before review) a month for everyone' })
  generate(@Param('month', new ZodPipe(month)) m: string) {
    return this.cycles.generate(m);
  }

  @Post('cycles/:month/advance')
  @HttpCode(200)
  @Doc({ summary: 'Move a month to its next stage (review, approval, final, payment)', body: noteInput })
  advance(@Param('month', new ZodPipe(month)) m: string, @Body(new ZodPipe(noteInput)) body: z.infer<typeof noteInput>) {
    return this.cycles.advance(m, body.note);
  }

  @Post('cycles/:month/send-back')
  @HttpCode(200)
  @Doc({ summary: 'Send a month back to the first stage with a reason', body: reasonInput })
  sendBack(@Param('month', new ZodPipe(month)) m: string, @Body(new ZodPipe(reasonInput)) body: z.infer<typeof reasonInput>) {
    return this.cycles.sendBack(m, body.reason);
  }

  @Post('cycles/:month/payslips/send')
  @HttpCode(200)
  @Doc({ summary: 'Email payslips for a final month (all not yet sent, or the ones chosen)', body: sendInput })
  send(@Param('month', new ZodPipe(month)) m: string, @Body(new ZodPipe(sendInput)) body: z.infer<typeof sendInput>) {
    return this.cycles.send(m, body.statementIds);
  }

  @Post('statements/:id/hold')
  @HttpCode(200)
  @Doc({ summary: 'Hold or release one person\'s salary for the month', body: holdInput })
  hold(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(holdInput)) body: z.infer<typeof holdInput>) {
    return this.cycles.hold(id, body.hold, body.reason);
  }

  @Post('statements/:id/resend')
  @HttpCode(200)
  @Doc({ summary: 'Resend one payslip email, with a reason', body: reasonInput })
  resend(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(reasonInput)) body: z.infer<typeof reasonInput>) {
    return this.cycles.resend(id, body.reason);
  }

  @Post('adjustments')
  @Doc({ summary: 'Add a one-off earning or deduction for a month (arrears, bonus, recovery); the month recalculates', body: salaryAdjustmentInput })
  addAdjustment(@Body(new ZodPipe(salaryAdjustmentInput)) body: SalaryAdjustmentInput) {
    return this.cycles.addAdjustment(body);
  }

  @Delete('adjustments/:id')
  @Doc({ summary: 'Remove an adjustment before the month is final' })
  removeAdjustment(@Param('id', UuidPipe) id: string) {
    return this.cycles.removeAdjustment(id);
  }

  @Post('payments')
  @HttpCode(200)
  @Doc({ summary: 'Record payment for statements: processing, paid (with date and reference) or on hold', body: salaryPaymentInput })
  payments(@Body(new ZodPipe(salaryPaymentInput)) body: SalaryPaymentInput) {
    return this.cycles.recordPayments(body);
  }

  // Reports ---------------------------------------------------------------------------------------------------

  @Get('reports')
  @Doc({ summary: 'Salary reports: month, department, employee, category, payroll and payment status', query: reportQuery })
  reports(@Query(new ZodPipe(reportQuery)) q: z.infer<typeof reportQuery>) {
    return this.salary.reports(q);
  }

  @Get('reports/export')
  @Doc({ summary: 'Export the salary report to Excel or PDF', query: exportQuery })
  async exportReport(@Query(new ZodPipe(exportQuery)) q: z.infer<typeof exportQuery>, @Res() res: Response) {
    const { format, ...rest } = q;
    sendBinary(res, await this.salary.exportReport(rest, format));
  }
}
