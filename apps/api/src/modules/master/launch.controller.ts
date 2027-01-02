import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { Public } from '../../platform/authz/decorators';
import { ZodPipe } from '../../platform/http/zod';
import { Doc } from '../../platform/openapi/openapi';
import { MasterLaunchService } from './launch.service';

const codeInput = z.object({ code: z.string().regex(/^[\w-]{20,100}$/, 'This link is not complete') }).strict();

/** The public half of opening the Console from the Master Samp Console. Without the connection no code is ever made. */
@Controller('platform/auth/from-master')
@Public()
export class MasterLaunchController {
  constructor(private readonly launch: MasterLaunchService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Doc({ summary: 'Opened from the Master Console: trade the one-use code (60 seconds) for a session of the linked Console admin', body: codeInput })
  open(@Body(new ZodPipe(codeInput)) body: z.infer<typeof codeInput>) {
    return this.launch.exchange(body.code);
  }
}
