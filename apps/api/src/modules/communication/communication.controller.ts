import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import { audienceInput, type AudienceInput, commGroupInput, type CommGroupInput } from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { Public, RequireFeature, RequirePermission } from '../../platform/authz/decorators';
import { contentDisposition } from '../../platform/http/content-disposition';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { CommunicationService } from './communication.service';
import { CommFilesService } from './files.service';

const peopleQuery = z.object({ q: z.string().trim().max(80).optional() });
const fileQuery = z.object({ exp: z.coerce.number().int(), sig: z.string().min(10).max(200) });

/**
 * What is left of Communication since 23 December 2026, when Kunal moved all communication to SampConnect: the people
 * list and HR's groups that Announcements use as audiences. SampCrew Chat, HR emails, the Communication dashboard and
 * the employee communication record were removed; their old records stay in the database untouched
 * (docs/phases/sam-connect.md, "Old SampCrew Chat and email data").
 */
@Controller('communication')
@RequireFeature('helpdesk')
export class CommunicationController {
  constructor(private readonly comm: CommunicationService) {}

  @Get('people')
  @RequirePermission('helpdesk:use')
  @Doc({ summary: 'People who can be chosen for an audience, with level, department and designation', query: peopleQuery })
  people(@Query(new ZodPipe(peopleQuery)) q: z.infer<typeof peopleQuery>) {
    return this.comm.people(q.q);
  }

  @Get('groups')
  @RequirePermission('helpdesk:manage')
  @Doc({ summary: 'HR groups of people (an audience for announcements)' })
  groups() {
    return this.comm.groups();
  }

  @Post('groups')
  @RequirePermission('helpdesk:manage')
  @Doc({ summary: 'Add a group', body: commGroupInput })
  addGroup(@Body(new ZodPipe(commGroupInput)) body: CommGroupInput) {
    return this.comm.saveGroup(null, body);
  }

  @Put('groups/:id')
  @RequirePermission('helpdesk:manage')
  @Doc({ summary: 'Change a group', body: commGroupInput })
  updateGroup(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(commGroupInput)) body: CommGroupInput) {
    return this.comm.saveGroup(id, body);
  }

  @Delete('groups/:id')
  @RequirePermission('helpdesk:manage')
  @Doc({ summary: 'Remove a group' })
  archiveGroup(@Param('id', UuidPipe) id: string) {
    return this.comm.archiveGroup(id);
  }

  @Post('audience/preview')
  @HttpCode(200)
  @RequirePermission('helpdesk:manage')
  @Doc({ summary: 'How many people an audience reaches now', body: audienceInput })
  preview(@Body(new ZodPipe(audienceInput)) body: AudienceInput) {
    return this.comm.preview(body);
  }
}

/** Signed downloads of files attached to leave, requests and help queries (they share the comm_files store). */
@Controller('files/comm')
export class CommFilesController {
  constructor(private readonly files: CommFilesService) {}

  @Get(':id')
  @Public()
  @Doc({ summary: 'Download a file through a signed link', query: fileQuery })
  async file(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(fileQuery)) q: z.infer<typeof fileQuery>, @Res() res: Response) {
    const f = await this.files.open(id, q.exp, q.sig);
    res.setHeader('content-type', f.contentType);
    res.setHeader('content-length', String(f.size));
    res.setHeader('content-disposition', contentDisposition('attachment', f.fileName));
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    // A signed picture may be shown by the phone app's browser build, which runs on another origin.
    if (/^image\/(png|jpeg|webp|gif)$/.test(f.contentType)) res.setHeader('cross-origin-resource-policy', 'cross-origin');
    f.stream.pipe(res);
  }
}
