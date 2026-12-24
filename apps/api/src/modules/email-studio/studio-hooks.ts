import { createHash } from 'node:crypto';
import { studioEventsForNotice } from '@crew/contracts';
import type { PlatformTx, TenantTx } from '../../platform/database/mongo.service';

export interface StudioNoticeContext {
  /** Companies where the email of this notice was switched on in Email Studio: tenant id -> event key. */
  forced: Map<string, string>;
  /** Companies with automation rules on this notice: tenant id -> event keys. */
  rules: Map<string, string[]>;
}

const EMPTY: StudioNoticeContext = { forced: new Map(), rules: new Map() };

/** Read once per notice: is its email switched on in Email Studio, and do automation rules wait for it? */
export async function studioNoticeContext(tx: TenantTx | PlatformTx, tenantIds: string[], kind: string): Promise<StudioNoticeContext> {
  const events = studioEventsForNotice(kind).map((e) => e.key);
  if (!events.length || !tenantIds.length) return EMPTY;
  const out: StudioNoticeContext = { forced: new Map(), rules: new Map() };
  const settings = await tx.collection('email_studio_settings').find({ tenant_id: { $in: tenantIds } }, { projection: { tenant_id: 1, toggles: 1, hr_toggles: 1 } });
  for (const s of settings) {
    const toggles = (s.toggles ?? {}) as Record<string, string>;
    const hr = Object.values((s.hr_toggles ?? {}) as Record<string, Record<string, string>>);
    const on = events.find((k) => toggles[k] === 'on' || (toggles[k] !== 'off' && hr.some((h) => h[k] === 'on')));
    if (on) out.forced.set(s.tenant_id as string, on);
  }
  const rules = await tx.collection('email_studio_rules').find({ tenant_id: { $in: tenantIds }, enabled: true, event_key: { $in: events } }, { projection: { tenant_id: 1, event_key: 1 } });
  for (const r of rules) out.rules.set(r.tenant_id as string, [...new Set([...(out.rules.get(r.tenant_id as string) ?? []), r.event_key as string])]);
  return out;
}

export function studioForcedFor(ctx: StudioNoticeContext, _kind: string, tenantId: string): string | null {
  return ctx.forced.get(tenantId) ?? null;
}

/**
 * A notice an automation rule waits for becomes one Email Studio activity per company (not one per recipient), in the
 * notice's own transaction: it exists only if the change that raised it was saved.
 */
export async function recordNoticeForRules(
  tx: TenantTx | PlatformTx,
  ctx: StudioNoticeContext,
  notice: { kind: string; title: string; link?: string; resource?: { type: string; id: string }; actorMembershipId?: string | null },
  recipients: { id: string; tenantId: string }[],
) {
  if (!ctx.rules.size) return;
  const minute = Math.floor(Date.now() / 60_000);
  for (const [tenantId, events] of ctx.rules) {
    const people = recipients
      .filter((r) => r.tenantId === tenantId)
      .map((r) => r.id)
      .sort();
    const resourceEmployee = notice.resource?.type === 'employee' ? notice.resource.id : null;
    const hash = createHash('sha1')
      .update(`${notice.kind}|${notice.resource?.id ?? notice.title}|${people.join(',')}|${minute}`)
      .digest('hex')
      .slice(0, 24);
    for (const eventKey of events) {
      const dedupe = `notice:${eventKey}:${hash}`;
      if (await tx.collection('email_studio_events').exists({ tenant_id: tenantId, dedupe_key: dedupe })) continue;
      await tx.collection('email_studio_events').insert({
        tenant_id: tenantId,
        event_key: eventKey,
        source: 'notice',
        occurred_at: new Date(),
        dedupe_key: dedupe,
        subject_membership_id: people.length === 1 ? people[0] : null,
        subject_employee_id: resourceEmployee,
        actor_membership_id: notice.actorMembershipId ?? null,
        resource_type: notice.resource?.type ?? null,
        resource_id: notice.resource?.id ?? null,
        link: notice.link ?? null,
        vars: { notice_title: notice.title },
      });
    }
  }
}
