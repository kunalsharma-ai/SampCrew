import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { websiteEnquiryInput, websiteEnquiryQuery, websiteEnquiryUpdate, websiteSettingsInput, type WebsiteEnquiryInput, type WebsiteSettingsInput } from '@crew/contracts';
import type { z } from 'zod';
import { PlatformRealm, Public } from '../../platform/authz/decorators';
import { UuidPipe, ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { PlanCatalogueService } from '../platform-admin/plan-catalogue.service';
import { WebsiteService } from './website.service';

/**
 * The public website's data for the website itself: its SEO settings, redirects, analytics IDs and contact details
 * (all of it ends up in public pages), and the contact form. No sign-in; rate limited.
 */
@Controller('public/website')
@Public()
export class PublicWebsiteController {
  constructor(private readonly website: WebsiteService) {}

  @Get()
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Doc({ summary: 'Website settings for the public SampCrew website: page SEO, redirects, analytics IDs, contact details and the Console address' })
  config() {
    return this.website.publicConfig();
  }

  @Post('enquiries')
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Doc({ summary: 'Send a contact form message from the website (stored for the SampCrew team)', body: websiteEnquiryInput })
  enquire(@Body(new ZodPipe(websiteEnquiryInput)) body: WebsiteEnquiryInput) {
    return this.website.submitEnquiry(body);
  }
}

/** SampCrew's plans and prices for its own website, always as they are now. No sign-in; rate limited. */
@Controller('public/plans')
@Public()
export class PublicPlansController {
  constructor(private readonly catalogue: PlanCatalogueService) {}

  @Get()
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Doc({ summary: 'The public plans with prices, features and limits, and the free trial of the sign-up' })
  plans() {
    return this.catalogue.forWebsite();
  }
}

/** Console > Website: SEO settings, redirects, analytics, contact details and the enquiries inbox. */
@Controller('platform/website')
export class ConsoleWebsiteController {
  constructor(private readonly website: WebsiteService) {}

  @PlatformRealm('tenants:read')
  @Get()
  @Doc({ summary: 'Website settings (page SEO, image alt text, redirects, analytics, contact details, sitemap)' })
  get() {
    return this.website.get();
  }

  @PlatformRealm('settings:manage')
  @Put()
  @Doc({ summary: 'Save one or more sections of the website settings (audited with before and after)', body: websiteSettingsInput })
  save(@Body(new ZodPipe(websiteSettingsInput)) body: WebsiteSettingsInput) {
    return this.website.update(body);
  }

  @PlatformRealm('tenants:read')
  @Get('enquiries')
  @Doc({ summary: 'Website enquiries from the contact form, newest first', query: websiteEnquiryQuery })
  enquiries(@Query(new ZodPipe(websiteEnquiryQuery)) q: z.infer<typeof websiteEnquiryQuery>) {
    return this.website.listEnquiries(q);
  }

  @PlatformRealm('tenants:manage')
  @Patch('enquiries/:id')
  @Doc({ summary: 'Set an enquiry’s status and note (audited)', body: websiteEnquiryUpdate })
  updateEnquiry(@Param('id', UuidPipe) id: string, @Body(new ZodPipe(websiteEnquiryUpdate)) body: z.infer<typeof websiteEnquiryUpdate>) {
    return this.website.updateEnquiry(id, body);
  }
}
