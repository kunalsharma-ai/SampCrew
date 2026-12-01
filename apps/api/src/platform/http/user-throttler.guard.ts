import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerOptions, InjectThrottlerStorage, ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import { TokenService } from '../auth/token.service';

/**
 * The request limit counts per signed-in person, and per address only for requests without a valid sign-in
 * (1 December 2026). Counting by address alone put a whole office behind one internet connection (or every user of a
 * reverse proxy that does not pass the address on) into one shared allowance of 600 requests a minute: at 9 a.m.,
 * with everyone opening SampCrew and checking in, requests started failing with "Too many requests", which looked
 * like hanging pages and check-ins that never finished. Sign-in, password reset and other anonymous routes are still
 * limited by address, so guessing passwords is no easier.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly tokens: TokenService,
  ) {
    super(options, storage, reflector);
  }

  protected override async getTracker(req: Record<string, any>): Promise<string> {
    const auth = (req.headers?.authorization as string | undefined) ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (token) {
      const member = await this.tokens.verifyAccess(token).then((c) => `member:${c.mid}`, () => null);
      if (member) return member;
      const admin = await this.tokens.verifyPlatform(token).then((c) => `admin:${c.sub}`, () => null);
      if (admin) return admin;
    }
    return super.getTracker(req);
  }
}
