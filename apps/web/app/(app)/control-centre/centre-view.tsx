'use client';
import { ADMIN_AREA_GROUPS, ADMIN_AREA_GROUP_LABEL, type AdminAreaView, type AdminCentreView } from '@crew/contracts';
import { Alert, Badge, Switch, cn } from '@crew/ui';
import { ArrowRight, CheckCircle2, Lock, Users } from 'lucide-react';
import Link from '@/components/app-link';
import { useState, useTransition } from 'react';
import { handOverAction } from './actions';

const GROUP_COLOR: Record<string, string> = {
  requests_forms: '#2563eb', design: '#db2777', time: '#0d9488', pay_learning: '#ca8a04', compliance: '#059669', access: '#7c3aed',
};

export function CentreView({ view: initial }: { view: AdminCentreView }) {
  const [view, setView] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const isSuper = view.viewer === 'super';
  const servicesOn = view.services.filter((s) => s.on);

  const flip = (area: AdminAreaView, groupId: string, on: boolean, sw?: string) => start(async () => {
    setMsg(null);
    const r = await handOverAction({ area: area.key, groupId, on, ...(sw ? { switch: sw } : {}) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    if (r.data) setView(r.data);
    setMsg({ ok: true, text: r.message ?? 'Saved' });
  });

  return (
    <div className="grid gap-6" data-testid="control-centre">
      {isSuper && (
        <section aria-labelledby="services" className="rounded-2xl border border-border bg-surface p-4 shadow-card" data-testid="cc-services">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="services" className="text-[0.9375rem] font-semibold">Services from SampCrew</h2>
            <span className="text-xs text-fg-muted">{servicesOn.length} of {view.services.length} switched on for your company by SampCrew</span>
          </div>
          <p className="mt-1 text-xs text-fg-muted">Only these can be given to your HR Workspaces and Employee Workspaces. Ask SampCrew Support for more.</p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {servicesOn.map((s) => (
              <li key={s.key} data-testid={`cc-service-${s.key}`} className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2.5 py-1 text-[0.6875rem] font-semibold text-success">
                <CheckCircle2 className="size-3" aria-hidden />{s.name}
              </li>
            ))}
          </ul>
        </section>
      )}

      {msg && <Alert tone={msg.ok ? 'success' : 'danger'} data-testid="cc-message">{msg.text}</Alert>}
      {!view.areas.length && <Alert tone="info">Nothing is handed to your HR Workspace yet.</Alert>}

      {ADMIN_AREA_GROUPS.map((g) => {
        const areas = view.areas.filter((a) => a.group === g);
        if (!areas.length) return null;
        return (
          <section key={g} aria-labelledby={`grp-${g}`} data-testid={`cc-group-${g}`}>
            <h2 id={`grp-${g}`} className="mb-3 flex items-center gap-2 text-[0.9375rem] font-semibold">
              <span className="size-2.5 rounded-full" style={{ background: GROUP_COLOR[g] }} aria-hidden />{ADMIN_AREA_GROUP_LABEL[g]}
            </h2>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {areas.map((a) => <AreaCard key={a.key} area={a} color={GROUP_COLOR[g]!} isSuper={isSuper} pending={pending} onFlip={flip} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AreaCard({ area: a, color, isSuper, pending, onFlip }: { area: AdminAreaView; color: string; isSuper: boolean; pending: boolean; onFlip: (a: AdminAreaView, groupId: string, on: boolean, sw?: string) => void }) {
  const parts = a.switches ?? [];
  const handed = parts.length ? parts.filter((sw) => sw.handOver.some((h) => h.on)).length : a.handOver.filter((h) => h.on).length;
  return (
    <article data-testid={`cc-area-${a.key}`} data-available={a.available ? 'true' : 'false'}
      className={cn('relative flex flex-col gap-3 overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-card transition-shadow hover:shadow-pop', !a.available && 'opacity-60')}
      style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[0.9375rem] font-semibold">{a.title}</h3>
          <p className="mt-0.5 text-[0.8125rem] text-fg-muted">{a.description}</p>
        </div>
        {!a.available
          ? <Badge tone="neutral">Not in your plan</Badge>
          : parts.length ? <Badge tone={handed ? 'success' : 'neutral'}>{handed ? `HR can use ${handed} of ${parts.length}` : 'Super Workspace only'}</Badge>
          : a.hrSwitch === null ? <Badge tone="info"><Lock className="mr-1 inline size-3" aria-hidden />Super Workspace only</Badge>
            : <Badge tone={handed ? 'success' : 'neutral'} >{handed ? `HR can change it (${handed})` : 'Super Workspace only'}</Badge>}
      </div>
      {a.summary && <p className="text-xs font-medium text-fg-subtle" data-testid={`cc-summary-${a.key}`}>{a.summary}</p>}
      {a.available && (
        <div className="flex flex-wrap items-center gap-2">
          <Link href={a.href} className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-white shadow-card hover:opacity-90" style={{ background: color }} data-testid={`cc-open-${a.key}`}>
            Open <ArrowRight className="size-3.5" aria-hidden />
          </Link>
          {a.links.map((l) => <Link key={l.href} href={l.href} className="rounded-md px-2 py-1 text-xs font-medium text-accent hover:bg-bg-subtle">{l.label}</Link>)}
        </div>
      )}
      {a.available && parts.length > 0 && isSuper && (
        <details className="group rounded-xl bg-bg-subtle/60 px-3 py-2" data-testid={`cc-handover-${a.key}`}>
          <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-fg-muted"><Users className="size-3.5" aria-hidden />Let HR Workspaces do this too, part by part</summary>
          <div className="mt-2 grid gap-3">
            {parts.map((sw) => (
              <div key={sw.key} data-testid={`cc-part-${sw.key}`}>
                <p className="text-[0.8125rem] font-semibold">{sw.label}</p>
                <p className="text-[0.6875rem] text-fg-subtle">{sw.description}</p>
                <ul className="mt-1 grid gap-1">
                  {sw.handOver.map((h) => (
                    <li key={h.groupId} className="flex items-center justify-between gap-3 text-[0.8125rem]">
                      <span className="min-w-0 truncate">{h.name}</span>
                      <Switch checked={h.on} disabled={pending} onChange={(v) => onFlip(a, h.groupId, v, sw.key)} label={`${h.name}: ${sw.label}`} testId={`cc-switch-${sw.key}-${h.groupId}`} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[0.6875rem] text-fg-subtle">Saved as the HR Workspace&apos;s Workspace Permissions. Off: only the Super Workspace does it. HR Workspace people still type their password for every delete and only reach their own HR Workspace&apos;s records.</p>
        </details>
      )}
      {a.available && a.hrSwitch === null && !parts.length && a.superOnlyReason && <p className="text-xs text-fg-muted">{a.superOnlyReason}</p>}
      {a.available && a.hrSwitch && isSuper && (
        <details className="group rounded-xl bg-bg-subtle/60 px-3 py-2" data-testid={`cc-handover-${a.key}`}>
          <summary className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-fg-muted"><Users className="size-3.5" aria-hidden />Let HR Workspaces change this too</summary>
          <ul className="mt-2 grid gap-1.5">
            {a.handOver.map((h) => (
              <li key={h.groupId} className="flex items-center justify-between gap-3 text-[0.8125rem]">
                <span className="min-w-0 truncate">{h.name}</span>
                <Switch checked={h.on} disabled={pending} onChange={(v) => onFlip(a, h.groupId, v)} label={`${h.name} can change ${a.title}`} testId={`cc-switch-${a.key}-${h.groupId}`} />
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[0.6875rem] text-fg-subtle">Saved as the HR Workspace&apos;s Workspace Permissions. Off: only the Super Workspace changes it.</p>
        </details>
      )}
    </article>
  );
}
