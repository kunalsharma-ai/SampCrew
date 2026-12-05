import { type CallHandler, type ExecutionContext, Injectable, Logger, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { type Observable, tap } from 'rxjs';
import { requestContext } from '../context/request-context';
import { MongoService as DatabaseService } from '../database/mongo.service';

/** The live event every change a person makes sends to their own other devices (issue #157). */
export const SYNC_EVENT = 'sync.changed';

/** Writes that change nothing another device shows (sign-in, keep-alives, "seen" stamps). */
const SKIP = [
  /^auth\//, /^platform\//, /^notifications\/stream/, /^attendance\/heartbeat/, /^tasks\/[^/]+\/seen$/, /^communication\/delivered$/,
  /^hr-policies\/views\/[^/]+\/ping$/, /^me\/session-location$/, /^me\/preferences\/recents$/, /^shell-signal/, /^events/, /^telemetry/, /^public\//, /^webhooks?\//, /^scim\//, /^integrations\/inbound/,
];

/** The area of the app a request path belongs to: /api/v1/leave/requests/123 is "leave". */
export function syncArea(path: string): { area: string; rest: string } | null {
  const m = /^\/?(?:api\/v1\/)?([^?#]*)/.exec(path.replace(/^\/+/, ''));
  const rest = (m?.[1] ?? '').replace(/\/+$/, '');
  if (!rest || SKIP.some((r) => r.test(rest))) return null;
  return { area: rest.split('/')[0]!, rest };
}

/**
 * Two-way sync between the Web Portal and the phone app (issue #157, 5 December 2026: "I started a break using the
 * mobile application, but the web version did not reflect that a break had been started").
 *
 * Every change a signed-in person makes (any POST, PUT, PATCH or DELETE that succeeded) sends one live event,
 * sync.changed, to that person's own connections: their other browser, their phone. The event says which area changed
 * (attendance, leave, requests, employees ...) and which session made it, so the device that made the change does not
 * reload for it and every other one does at once. Changes other people make for them (an approval, HR editing their
 * profile, a new holiday) already reach them as notifications and the area signals (attendance.changed,
 * approvals.changed ...), which the same listeners follow.
 *
 * The event is written after the answer is ready and never delays or changes it.
 */
@Injectable()
export class DeviceSyncInterceptor implements NestInterceptor {
  private readonly logger = new Logger(DeviceSyncInterceptor.name);

  constructor(private readonly db: DatabaseService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const req = ctx.switchToHttp().getRequest<Request>();
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next.handle();
    return next.handle().pipe(tap(() => this.signal(req)));
  }

  private signal(req: Request) {
    const actor = requestContext.get()?.actor;
    // Only people signed in to a workspace (not API keys, not the Console).
    if (!actor || actor.kind !== 'user' || actor.apiKey) return;
    const where = syncArea(req.originalUrl ?? req.path);
    if (!where) return;
    const route = (req.route?.path as string | undefined) ?? where.rest;
    const data = { area: where.area, method: req.method, route: route.replace(/^\/?api\/v1\//, ''), origin: actor.sessionId, client: actor.client ?? null, at: new Date().toISOString() };
    // Outside the request's own context: a delete's Recently deleted batch must not count (or restore) this event.
    const ctx = requestContext.get();
    void requestContext
      .run({ requestId: `${ctx?.requestId ?? 'request'}:sync`, actor }, () =>
        this.db.tenant((tx) => tx.collection('live_events').insert({ tenant_id: tx.tenantId, membership_ids: [actor.membershipId], type: SYNC_EVENT, data }), { tenantId: actor.tenantId, userId: actor.userId }))
      .catch((err: Error) => this.logger.debug(`Device sync event not written: ${err.message}`));
  }
}
