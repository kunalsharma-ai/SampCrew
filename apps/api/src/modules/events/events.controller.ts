import { Controller, Get, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AllowCookieAuth } from '../../platform/authz/decorators';
import { Doc } from '../../platform/openapi/openapi';

/** How often the clock is sent. */
export const CLOCK_EVERY_MS = 1000;
/** The stream closes after this long; the browser's EventSource reconnects by itself (after RECONNECT_MS). */
export const EVENTS_MAX_MS = 15 * 60_000;
export const RECONNECT_MS = 3000;

/** One clock event: `id` is the Unix time in milliseconds, `data` the same instant as YYYY-MM-DDTHH:MM:SS.sssZ. */
export function clockEvent(now = Date.now()): string {
  return `event: time\nid: ${now}\ndata: ${new Date(now).toISOString()}\n\n`;
}

/**
 * The server's clock as Server-Sent Events (Kunal, 4 December 2026: "server se clock bhejna hai"). Every attendance
 * clock, timer and check-in time on screen runs from it, never from the laptop's or phone's own clock.
 *
 *   GET /api/v1/events                         Accept: text/event-stream
 *   Cookie: authorization=Bearer <access token>   (or the Web Portal's session cookie; an Authorization header works too)
 *
 *   retry: 3000
 *
 *   event: time
 *   id: 1796390880000
 *   data: 2026-12-04T13:28:00.000Z
 *
 * One event at once and then one on every whole second. The stream closes after 15 minutes and EventSource
 * reconnects by itself, so a signed-out session stops receiving it soon after.
 */
@Controller('events')
export class EventsController {
  @Get()
  @AllowCookieAuth()
  @Doc({ summary: 'Server clock (text/event-stream): a "time" event every second, data YYYY-MM-DDTHH:MM:SS.sssZ, id Unix ms. Signs in from the authorization cookie.' })
  stream(@Req() req: Request, @Res() res: Response) {
    res.status(200).set({ 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: ${RECONNECT_MS}\n\n`);
    const tick = () => {
      if (!res.writableEnded) res.write(clockEvent());
    };
    tick();
    let every: NodeJS.Timeout | null = null;
    // Line the events up with the server's whole seconds, so a ticking clock on screen changes when the second does.
    const first = setTimeout(() => {
      tick();
      every = setInterval(tick, CLOCK_EVERY_MS);
    // A timer can fire a millisecond early (x.999 s, still the previous second): aim 2 ms past the whole second.
    }, CLOCK_EVERY_MS - (Date.now() % CLOCK_EVERY_MS) + 2);
    const end = setTimeout(() => res.end(), EVENTS_MAX_MS);
    const close = () => {
      clearTimeout(first);
      clearTimeout(end);
      if (every) clearInterval(every);
    };
    req.on('close', close);
    res.on('close', close);
  }
}
