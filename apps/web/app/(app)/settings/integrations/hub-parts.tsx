'use client';
import type { HubAccess, HubField, HubLogView, HubShare } from '@crew/contracts';
import { Badge, cn, Field, Input, Select, StatusPill, Table, TBody, TD, TH, THead, TR, type Tone } from '@crew/ui';
import { when } from './labels';

const CATEGORY_HUE: Record<string, string> = {
  communication: 'bg-sky-500', email_calendar: 'bg-blue-500', video: 'bg-indigo-500', crm: 'bg-orange-500', hr: 'bg-emerald-500', attendance: 'bg-teal-500',
  recruitment: 'bg-violet-500', verification: 'bg-slate-500', payroll: 'bg-green-600', finance: 'bg-lime-600', payments: 'bg-amber-500', banking: 'bg-yellow-600',
  storage: 'bg-cyan-600', esign: 'bg-rose-500', productivity: 'bg-fuchsia-500', identity: 'bg-zinc-600', analytics: 'bg-purple-500', developer: 'bg-neutral-700',
  ai: 'bg-orange-600', automation: 'bg-pink-500', survey: 'bg-red-500', learning: 'bg-emerald-600', support: 'bg-sky-600', maps: 'bg-green-500', website: 'bg-blue-600',
  sampledge: 'bg-[var(--accent)]', custom: 'bg-stone-500',
};

/** The provider's mark: its initials on its category colour (no third-party logos are bundled). */
export function ProviderTile({ name, category, size = 40 }: { name: string; category: string; size?: number }) {
  const initials = name.replace(/\(.*\)/, '').split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((s) => s[0]!.toUpperCase()).join('');
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-xl font-semibold text-white shadow-sm', CATEGORY_HUE[category] ?? 'bg-stone-500')} style={{ width: size, height: size, fontSize: size * 0.36 }}>
      {initials || '?'}
    </span>
  );
}

const ACCESS_TONE: Record<HubAccess, Tone> = { included: 'success', granted: 'accent', addon: 'ember', not_in_plan: 'neutral', blocked: 'danger', withdrawn: 'neutral' };
export const AccessBadge = ({ access, label }: { access: HubAccess; label: string }) => <Badge tone={ACCESS_TONE[access]}>{label}</Badge>;

const BUILD_TONE: Record<string, Tone> = { native: 'accent', page: 'info', connector: 'neutral' };
export const BuildBadge = ({ build, label }: { build: string; label: string }) => <Badge tone={BUILD_TONE[build] ?? 'neutral'}>{label}</Badge>;

export const STATUS_LABEL: Record<string, string> = { active: 'Connected', error: 'Needs attention', disconnected: 'Disconnected', paused: 'Paused' };
export const ConnStatus = ({ status }: { status: string }) => (
  <Badge tone={status === 'active' ? 'success' : status === 'error' ? 'danger' : status === 'paused' ? 'warning' : 'neutral'} dot>{STATUS_LABEL[status] ?? status}</Badge>
);

/**
 * The fields of one integration. Secrets are password inputs; for a saved connection they show the last characters
 * of the saved value and an empty box keeps it.
 */
export function FieldsForm({ fields, values, onChange, hints, errors, idPrefix = 'f' }: {
  fields: HubField[]; values: Record<string, string>; onChange: (key: string, v: string) => void; hints?: Record<string, string | null>; errors?: Record<string, string>; idPrefix?: string;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => {
        const saved = hints?.[f.key];
        const hint = [f.help, f.kind === 'secret' && saved ? `Saved: ${saved}. Leave empty to keep it.` : null].filter(Boolean).join(' ');
        return (
          <Field key={f.key} label={f.label} required={f.required && !(f.kind === 'secret' && saved)} hint={hint || undefined} error={errors?.[`values.${f.key}`]} help={false} className={f.kind === 'url' || f.kind === 'secret' ? 'sm:col-span-2' : undefined}>
            {(p) =>
              f.kind === 'select' ? (
                <Select {...p} data-testid={`${idPrefix}-${f.key}`} value={values[f.key] ?? f.default ?? ''} onChange={(e) => onChange(f.key, e.target.value)}>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ) : (
                <Input {...p} data-testid={`${idPrefix}-${f.key}`} type={f.kind === 'secret' ? 'password' : f.kind === 'number' ? 'number' : f.kind === 'email' ? 'email' : 'text'} autoComplete="off"
                  placeholder={f.kind === 'secret' && saved ? saved : f.placeholder} value={values[f.key] ?? ''} onChange={(e) => onChange(f.key, e.target.value)} />
              )
            }
          </Field>
        );
      })}
    </div>
  );
}

/** Who else may use a connection. Nobody ever sees its details or keys. */
export function ShareEditor({ share, onChange, workspaces, canCall }: { share: HubShare; onChange: (s: HubShare) => void; workspaces: { id: string; name: string }[]; canCall: boolean }) {
  const chosen = share.hrWorkspaceIds ?? [];
  return (
    <div className="grid gap-4">
      <Field label="HR Workspace" help={false} hint={canCall ? '"Use" sends messages and makes read-only calls; "Full use" allows every call.' : 'HR Workspace people can send messages through it.'}>
        {(p) => (
          <Select {...p} data-testid="share-hr" value={share.hr} onChange={(e) => onChange({ ...share, hr: e.target.value as HubShare['hr'] })}>
            <option value="off">Not shared</option>
            <option value="use">Use</option>
            {canCall && <option value="full">Full use</option>}
          </Select>
        )}
      </Field>
      {share.hr !== 'off' && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[0.8125rem] font-medium text-fg">Which HR Workspaces</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" checked={share.hrWorkspaceIds === null} onChange={() => onChange({ ...share, hrWorkspaceIds: null })} /> All HR Workspaces and company-wide HR</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" data-testid="share-hr-selected" checked={share.hrWorkspaceIds !== null} disabled={!workspaces.length} onChange={() => onChange({ ...share, hrWorkspaceIds: [] })} /> Only the ones I choose</label>
          {share.hrWorkspaceIds !== null && (
            <div className="ml-6 flex flex-wrap gap-2">
              {workspaces.map((w) => (
                <label key={w.id} className={cn('flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs', chosen.includes(w.id) ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted')}>
                  <input type="checkbox" className="sr-only" checked={chosen.includes(w.id)} onChange={(e) => onChange({ ...share, hrWorkspaceIds: e.target.checked ? [...chosen, w.id] : chosen.filter((x) => x !== w.id) })} />
                  {w.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <Field label="Employee Workspace" help={false} hint="Everyone in the company can send messages through it (they never make API calls).">
        {(p) => (
          <Select {...p} data-testid="share-employee" value={share.employee} onChange={(e) => onChange({ ...share, employee: e.target.value as HubShare['employee'] })}>
            <option value="off">Not shared</option>
            <option value="use">Can send messages</option>
          </Select>
        )}
      </Field>
    </div>
  );
}

export const shareSummary = (s: HubShare, workspaces: { id: string; name: string }[]) => {
  const parts: string[] = [];
  if (s.hr !== 'off') {
    const names = s.hrWorkspaceIds === null ? 'every HR Workspace' : s.hrWorkspaceIds.map((id) => workspaces.find((w) => w.id === id)?.name ?? 'an HR Workspace').join(', ') || 'no HR Workspace yet';
    parts.push(`${s.hr === 'full' ? 'Full use' : 'Use'} for ${names}`);
  }
  if (s.employee === 'use') parts.push('messages for Employee Workspace');
  return parts.length ? parts.join('; ') : 'Super Workspace only';
};

const LEVEL: Record<string, string> = { super: 'Super Workspace', hr: 'HR Workspace', employee: 'Employee Workspace', system: 'SampCrew' };

export function LogTable({ rows, showConnection = true }: { rows: HubLogView[]; showConnection?: boolean }) {
  return (
    <Table aria-label="Integration activity">
      <THead><tr><TH>When</TH>{showConnection && <TH>Integration</TH>}<TH>What</TH><TH>Result</TH><TH>By</TH><TH>Time</TH></tr></THead>
      <TBody>
        {rows.length === 0 && <TR><TD colSpan={6} className="text-fg-muted">Nothing yet.</TD></TR>}
        {rows.map((l) => (
          <TR key={l.id} data-testid="hub-log-row">
            <TD className="whitespace-nowrap text-fg-muted">{when(l.createdAt)}</TD>
            {showConnection && <TD><div className="font-medium">{l.connectionName}</div></TD>}
            <TD className="font-mono text-xs">{l.action}</TD>
            <TD>
              <StatusPill status={l.ok ? 'succeeded' : 'failed'} />
              {l.statusCode != null && <span className="ml-2 font-mono text-xs text-fg-muted">HTTP {l.statusCode}</span>}
              {l.detail && <div className="mt-1 max-w-md text-xs text-fg-muted">{l.detail}</div>}
            </TD>
            <TD className="text-fg-muted">{l.by ?? '–'}{l.level && l.level !== 'super' && l.level !== 'system' ? <div className="text-xs">{LEVEL[l.level]}</div> : null}</TD>
            <TD className="whitespace-nowrap tabular-nums text-fg-muted">{l.durationMs != null ? `${l.durationMs} ms` : '–'}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

export const limitText = (n: number) => (n < 0 ? 'Unlimited' : n.toLocaleString());
