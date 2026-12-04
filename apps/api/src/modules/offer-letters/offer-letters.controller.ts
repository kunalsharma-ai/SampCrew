import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Res, UploadedFile as File, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  OFFER_DESIGN_PARTS,
  offerDesignUpdate,
  offerSendInput,
  type OfferDesignUpdate,
  type OfferSendInput,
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
import type { UploadedFile } from '../../platform/storage/uploads';
import { OfferLettersService } from './offer-letters.service';

const templatesQuery = z.object({ archived: z.enum(['true', 'false']).optional() });
const fileParams = z.object({ id: z.uuid(), format: z.enum(['pdf', 'docx']) });
const fileQuery = z.object({ inline: z.enum(['1', 'true']).optional() });
const designParams = z.object({ id: z.uuid(), part: z.enum(OFFER_DESIGN_PARTS) });
const importMeta = z.object({ name: z.string().trim().max(110).optional() });
const upload = () => UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }));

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

  @Post('templates/import')
  @upload()
  @Doc({ summary: 'A new template from the company\'s Word (.docx) offer letter: text, header and footer pictures, footer line; blank spaces linked to employee details (multipart: file, name)' })
  importDocx(@Body(new ZodPipe(importMeta)) meta: z.infer<typeof importMeta>, @File() file?: UploadedFile) {
    return this.letters.importDocx(meta.name, file);
  }

  @Patch('templates/:id/design')
  @Doc({ summary: 'Footer line, page margins, company name, and the size and place of the header and footer pictures', body: offerDesignUpdate })
  updateDesign(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(offerDesignUpdate)) body: OfferDesignUpdate) {
    return this.letters.updateDesign(id, body);
  }

  @Post('templates/:id/design/:part')
  @upload()
  @Doc({ summary: 'Upload the letterhead (PDF, its first page under every page) or the header or footer picture (PNG/JPEG) (multipart: file)' })
  uploadDesign(@Param(new ZodPipe(designParams)) p: z.infer<typeof designParams>, @File() file?: UploadedFile) {
    return this.letters.uploadDesign(p.id, p.part, file);
  }

  @Delete('templates/:id/design/:part')
  @Doc({ summary: 'Take the letterhead, header or footer picture off the template' })
  removeDesign(@Param(new ZodPipe(designParams)) p: z.infer<typeof designParams>) {
    return this.letters.removeDesign(p.id, p.part);
  }

  @Get('templates/:id/preview')
  @Doc({ summary: 'The template as a PDF on its letterhead, filled with sample details and marked SAMPLE' })
  async templatePreview(@Param('id', UuidPipe) id: string, @Res() res: Response) {
    const { content, name } = await this.letters.templatePreview(id);
    res.setHeader('content-type', 'application/pdf');
    res.setHeader('content-disposition', contentDisposition('inline', name));
    res.setHeader('cache-control', 'private, no-store');
    res.send(content);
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

  @Post(':id/send')
  @Doc({ summary: 'Email the letter to its employee as a PDF: in the welcome email with a temporary password (withLogin), or with the sign-in name only; a draft is made final first', body: offerSendInput })
  send(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(offerSendInput)) body: OfferSendInput) {
    return this.letters.send(id, body);
  }

  @Get(':id/file/:format')
  @Doc({ summary: 'The letter as PDF or Word on its letterhead (a draft is marked DRAFT); ?inline=1 to show it in the page; audited', query: fileQuery })
  async file(@Param(new ZodPipe(fileParams)) p: z.infer<typeof fileParams>, @Query(new ZodPipe(fileQuery)) q: z.infer<typeof fileQuery>, @Res() res: Response) {
    const inline = Boolean(q.inline) && p.format === 'pdf';
    const { content, fileName: name } = await this.letters.file(p.id, p.format, inline);
    res.setHeader('content-type', p.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('content-disposition', contentDisposition(inline ? 'inline' : 'attachment', name));
    res.setHeader('cache-control', 'private, no-store');
    res.send(content);
  }
}
