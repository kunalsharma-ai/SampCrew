import { type DayChannels, NO_CHANNELS, punchChannelOf, type PunchChannel } from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';

/**
 * Check-in and check-out channel (phone app, phone browser, laptop, biometric, ...) of each listed day (Kunal,
 * 4 December 2026: every attendance list shows whether the person punched from a phone or a laptop). One query for the
 * whole list: the punches whose time is exactly a day's first in or last out.
 */
export async function loadDayChannels(
  tx: TenantTx,
  days: { employeeId: string; date: string; firstIn: Date | string | null | undefined; lastOut: Date | string | null | undefined }[],
): Promise<Map<string, DayChannels>> {
  const out = new Map<string, DayChannels>();
  const withPunch = days.filter((d) => d.firstIn || d.lastOut);
  if (!withPunch.length) return out;
  const ids = [...new Set(withPunch.map((d) => d.employeeId))];
  const times = [...new Set(withPunch.flatMap((d) => [d.firstIn, d.lastOut]).filter(Boolean).map((v) => new Date(v as Date | string).getTime()))].map((ms) => new Date(ms));
  const events = await tx
    .collection('attendance_events')
    .find({ employee_id: { $in: ids }, captured_at: { $in: times } }, { limit: 50_000, projection: { employee_id: 1, captured_at: 1, source: 1, client_device: 1 } });
  const at = new Map<string, PunchChannel | null>();
  for (const e of events) {
    const key = `${e.employee_id}|${new Date(e.captured_at as Date).getTime()}`;
    // Two punches at the same millisecond: the first one found wins (it does not matter which).
    if (!at.has(key)) at.set(key, punchChannelOf(e.source as string, e.client_device as string | null));
  }
  for (const d of withPunch) {
    const look = (v: Date | string | null | undefined) => (v ? at.get(`${d.employeeId}|${new Date(v).getTime()}`) ?? null : null);
    const inChannel = look(d.firstIn);
    const outChannel = look(d.lastOut);
    const channels = [...new Set([inChannel, outChannel].filter((c): c is PunchChannel => Boolean(c)))];
    out.set(`${d.employeeId}|${d.date}`, { inChannel, outChannel, channels });
  }
  return out;
}

/** The channels of one day from the map (none when it has no punches). */
export const channelsOf = (map: Map<string, DayChannels>, employeeId: string, date: string): DayChannels => map.get(`${employeeId}|${date}`) ?? NO_CHANNELS;
