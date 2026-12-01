import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PHOTO_MAX_BYTES, PROFILE_SECTIONS, professionalEditInput, profileChangeInput, profileChangesQuery, profileDecisionInput, profileDraftSectionInput, profileDraftSubmitInput, type ProfileSection } from '@crew/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { RequireFeature } from '../../platform/authz/decorators';
import { Errors } from '../../platform/http/errors';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { ProfileService } from './profile.service';

const sectionOf = (s: string): ProfileSection => {
  if (!(PROFILE_SECTIONS as readonly string[]).includes(s)) throw Errors.notFound('Profile section');
  return s as ProfileSection;
};

const photoQuery = z.object({ which: z.enum(['new', 'old']).default('new') });
const sendPhoto = (res: Response, f: { stream: NodeJS.ReadableStream; size: number; contentType: string }) => {
  res.setHeader('content-type', f.contentType);
  res.setHeader('content-length', String(f.size));
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  f.stream.pipe(res);
};

/**
 * The complete employee profile and the profile updates employees submit for HR approval. An employee changes as many
 * sections (and their photo) as they like, each saved into their draft, then presses Submit once: HR gets one request.
 */
@Controller('profile')
@RequireFeature('core_hr')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Get('me')
  @Doc({ summary: 'My complete profile (bank and identity numbers masked) with my pending updates' })
  async me() {
    return this.profile.get(await this.profile.myEmployeeId());
  }

  @Put('me/draft/sections/:section')
  @Doc({ summary: 'Keep new values for one section in my draft (nothing goes to HR until I submit)', body: profileDraftSectionInput })
  saveDraft(@Param('section') section: string, @Body(new ZodPipe(profileDraftSectionInput)) body: z.infer<typeof profileDraftSectionInput>) {
    return this.profile.saveDraftSection(sectionOf(section), body.data);
  }

  @Delete('me/draft/sections/:section')
  @Doc({ summary: 'Take one section (or "photo") out of my draft' })
  discardSection(@Param('section') section: string) {
    if (section !== 'photo') sectionOf(section);
    return this.profile.discardDraftSection(section);
  }

  @Put('me/draft/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } }))
  @Doc({ summary: 'Put a new photo in my draft (multipart/form-data: file). PNG, JPEG or WebP up to 5 MB. It replaces my photo once HR approves.' })
  draftPhoto(@UploadedFile() file?: { mimetype: string; size: number; buffer: Buffer }) {
    return this.profile.saveDraftPhoto(file);
  }

  @Get('me/draft/photo')
  @Doc({ summary: 'The new photo in my draft' })
  async draftPhotoFile(@Res() res: Response) {
    sendPhoto(res, await this.profile.openDraftPhoto());
  }

  @Delete('me/draft')
  @Doc({ summary: 'Throw my whole draft away' })
  discardDraft() {
    return this.profile.discardDraft();
  }

  @Post('me/draft/submit')
  @HttpCode(200)
  @Doc({ summary: 'Send every change in my draft to HR as one profile update', body: profileDraftSubmitInput })
  submitDraft(@Body(new ZodPipe(profileDraftSubmitInput)) body: z.infer<typeof profileDraftSubmitInput>) {
    return this.profile.submitDraft(body);
  }

  @Get('sections')
  @Doc({ summary: 'Profile sections in order, and which hold encrypted numbers' })
  sections() {
    return this.profile.sections();
  }

  @Get('updates')
  @Doc({ summary: 'Profile updates I can review (pending by default)', query: profileChangesQuery })
  list(@Query(new ZodPipe(profileChangesQuery)) q: z.infer<typeof profileChangesQuery>) {
    return this.profile.list(q.status);
  }

  @Get('updates/mine')
  @Doc({ summary: 'My own profile updates and their status' })
  mine() {
    return this.profile.mine();
  }

  @Get('updates/:id')
  @Doc({ summary: 'One profile update: old and new values, linked documents, the approval trail' })
  get(@Param('id', UuidPipe) id: string) {
    return this.profile.get1(id);
  }

  @Get('updates/:id/photo')
  @Doc({ summary: 'The new photo in a profile update, or (which=old, while it waits) the photo on record', query: photoQuery })
  async photo(@Param('id', UuidPipe) id: string, @Query(new ZodPipe(photoQuery)) q: z.infer<typeof photoQuery>, @Res() res: Response) {
    sendPhoto(res, await this.profile.openPhoto(id, q.which));
  }

  @Post('updates/:id/decide')
  @HttpCode(200)
  @Doc({ summary: 'Approve all, reject all (with a reason), approve some changes and reject others (fields), or ask for more information', body: profileDecisionInput })
  decide(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(profileDecisionInput)) body: z.infer<typeof profileDecisionInput>) {
    return this.profile.decide(id, body);
  }

  @Post('updates/:id/cancel')
  @HttpCode(200)
  @Doc({ summary: 'Withdraw my profile update while it is open' })
  cancel(@Param('id', UuidPipe) id: string) {
    return this.profile.cancel(id);
  }

  @Get(':employeeId')
  @Doc({ summary: 'An employee\'s complete profile, as far as I may see it' })
  one(@Param('employeeId', UuidPipe) employeeId: string) {
    return this.profile.get(employeeId);
  }

  @Post(':employeeId/updates')
  @Doc({ summary: 'Submit one section of my own profile straight to HR (joins my update already waiting for HR); HR approves it before it is applied', body: profileChangeInput })
  submit(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(profileChangeInput)) body: z.infer<typeof profileChangeInput>) {
    return this.profile.submit(employeeId, body);
  }

  @Put(':employeeId/professional')
  @Doc({ summary: 'HR or the Super Workspace changes job and reporting details (designation, department, reporting manager, HR manager, office, work email) from the profile', body: professionalEditInput })
  editProfessional(@Param('employeeId', UuidPipe) employeeId: string, @Body(new ZodPipe(professionalEditInput)) body: z.infer<typeof professionalEditInput>) {
    return this.profile.editProfessional(employeeId, body);
  }

  @Put(':employeeId/sections/:section')
  @Doc({ summary: 'HR changes a section of someone\'s profile directly (bank and identity also need employees:sensitive:read)' })
  edit(@Param('employeeId', UuidPipe) employeeId: string, @Param('section') section: string, @Body() body: unknown) {
    return this.profile.edit(employeeId, sectionOf(section), body);
  }
}
