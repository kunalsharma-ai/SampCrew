import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import {
  offerLetterInput,
  offerLetterListQuery,
  offerLetterUpdate,
  offerTemplateInput,
  offerTemplateUpdate,
  type OfferLetterInput,
  type OfferLetterUpdate,
  type OfferTemplateInput,
  type OfferTemplateUpdate,
} from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { RequirePermission } from '../../platform/authz/decorators';
import { contentDisposition } from '../../platform/http/content-disposition';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { renderOfferLetterDocx, renderOfferLetterPdf } from './offer-letter-files';
import { OfferLettersService } from './offer-letters.service';

const templatesQuery = z.object({ archived: z.enum(['true', 'false']).optional() });
const fileParams = z.object({ id: z.uuid(), format: z.enum(['pdf', 'docx']) });

/**
 * Offer letters (3 December 2026, Kunal): made from the company's templates while adding an employee, saved as drafts,
 * edited, made final and downloaded as PDF or Word. Whoever may add employees (employees:create) uses them: the
 * Super Workspace, and HR Workspaces while their "Create employees" switch is on.
 */
@Controller('offer-letters')
@RequirePermission('employees:create')
export class OfferLettersController {
  constructor(private readonly letters: OfferLettersService) {}

  @Get('templates')
  @Doc({ summary: 'Offer letter templates (the standard one is added on first use); ?archived=true includes archived ones', query: templatesQuery })
  templates(@Query(new ZodPipe(templatesQuery)) q: z.infer<typeof templatesQuery>) {
    return this.letters.templates(q.archived === 'true');
  }

  @Post('templates')
  @Doc({ summary: 'Add an offer letter template: plain text with {{placeholders}}', body: offerTemplateInput })
  createTemplate(@Body(new ZodPipe(offerTemplateInput)) body: OfferTemplateInput) {
    return this.letters.createTemplate(body);
  }

  @Patch('templates/:id')
  @Doc({ summary: 'Change, make default, archive or bring back a template (letters already made keep their wording)', body: offerTemplateUpdate })
  updateTemplate(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(offerTemplateUpdate)) body: OfferTemplateUpdate) {
    return this.letters.updateTemplate(id, body);
  }

  @Get()
  @Doc({ summary: 'Offer letters, most recently changed first (by status, employee, hire draft or name)', query: offerLetterListQuery })
  list(@Query(new ZodPipe(offerLetterListQuery)) q: z.infer<typeof offerLetterListQuery>) {
    return this.letters.list(q);
  }

  @Post()
  @Doc({ summary: 'Start an offer letter from a template as a draft, with the details typed so far', body: offerLetterInput })
  create(@Body(new ZodPipe(offerLetterInput)) body: OfferLetterInput) {
    return this.letters.create(body);
  }

  @Get(':id')
  @Doc({ summary: 'An offer letter with its details, wording and the text as it prints' })
  get(@Param('id', UuidPipe) id: string) {
    return this.letters.get(id);
  }

  @Patch(':id')
  @Doc({ summary: 'Change the details or wording, link the employee, make final (all required details filled) or reopen as a draft', body: offerLetterUpdate })
  update(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(offerLetterUpdate)) body: OfferLetterUpdate) {
    return this.letters.update(id, body);
  }

  @Get(':id/file/:format')
  @Doc({ summary: 'Download the letter as PDF or Word (a draft is marked DRAFT); audited' })
  async file(@Param(new ZodPipe(fileParams)) p: z.infer<typeof fileParams>, @Res() res: Response) {
    const { letter, company } = await this.letters.forDownload(p.id, p.format);
    const who = (letter.values.employee_name ?? 'employee').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'employee';
    const name = `offer-letter-${who}-${letter.code}${letter.status === 'draft' ? '-draft' : ''}.${p.format}`;
    const content = p.format === 'pdf' ? await renderOfferLetterPdf(letter, company) : renderOfferLetterDocx(letter, company);
    res.setHeader('content-type', p.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('content-disposition', contentDisposition('attachment', name));
    res.setHeader('cache-control', 'private, no-store');
    res.send(content);
  }
}
