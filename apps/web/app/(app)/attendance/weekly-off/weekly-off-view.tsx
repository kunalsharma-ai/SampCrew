'use client';
import { describeWeeklyOff, WEEKDAY_NAMES, type WeeklyOffDay } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, Table, TBody, TD, TH, THead, TR, cn } from '@crew/ui';
import { CalendarOff, Pencil, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveWeeklyOffAction } from '../actions';

interface Setting { days: WeeklyOffDay[] | null; description: string; effectiveFrom: string; note: string | null; setBy: string | null; setAt: string }
export interface WeeklyOffData {
  today: string;
  company: Setting;
  companyUpcoming: Setting[];
  history: (Setting & { scope: 'company' | 'hr_workspace'; hrWorkspace: string | null })[];
  hrWorkspaces: { id: string; name: string; people: number; own: Setting | null; effective: string; upcoming: Setting[]; canEdit: boolean }[];
  mine: string;
  canEditCompany: boolean;
  hrBlocked: string | null;
  earliestStart: string;
}

/** Monday first, as the calendars show weeks. */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKS = [1, 2, 3, 4, 5];
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];
const dateText = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Before weekly off settings');

export function WeeklyOffView({ data }: { data: WeeklyOffData; timeZone: string }) {
  const [editing, setEditing] = useState<Target | null>(null);
  // Issue #156: an HR Workspace admin of several HR Workspaces sets the weekly off of all their people at once.
  const mineEditable = data.hrWorkspaces.filter((g) => g.canEdit);
  return (
    <div className="grid gap-6">
      <section className="ac-card wm-rise p-5" data-testid="weekly-off-company">
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 place-items-center rounded-2xl bg-[#64748b] text-3xl shadow-sm" aria-hidden>🌴</span>
            <div>
              <p className="ac-eyebrow">Company weekly off · applies to everyone</p>
              <p className="text-2xl font-bold tracking-tight text-fg" data-testid="weekly-off-company-days">{data.company.description}</p>
              <p className="text-[0.8125rem] text-fg-muted">{data.company.effectiveFrom ? `Since ${dateText(data.company.effectiveFrom)}${data.company.setBy ? ` · set by ${data.company.setBy}` : ''}` : 'From the holiday calendar in Settings until the Super Workspace or a company-wide HR Workspace chooses'}{data.company.note && data.company.effectiveFrom ? ` · ${data.company.note}` : ''}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.canEditCompany && <Button onClick={() => setEditing({ scope: 'company', name: 'everyone in the company', days: data.company.days ?? [] })} data-testid="edit-company-weekly-off"><Pencil className="size-4" /> Change company weekly off</Button>}
            {!data.canEditCompany && mineEditable.length > 1 && (
              <Button onClick={() => setEditing({ scope: 'hr_workspace', ids: mineEditable.map((g) => g.id), name: `all your HR Workspaces (${mineEditable.map((g) => g.name).join(', ')})`, days: data.company.days ?? [] })} data-testid="edit-all-my-weekly-off">
                <Pencil className="size-4" /> Change for all my HR Workspaces
              </Button>
            )}
          </div>
        </div>
        <WeekStrip days={data.company.days ?? []} />
        {data.companyUpcoming.map((u) => <p key={u.setAt} className="relative mt-2 text-[0.8125rem] font-medium text-accent">From {dateText(u.effectiveFrom)}: {u.description}</p>)}
      </section>

      {editing && <Editor key={`${editing.scope}-${editing.id ?? editing.ids?.join(',') ?? 'c'}`} target={editing} data={data} onClose={() => setEditing(null)} />}
      {data.hrBlocked && <Alert tone="info">{data.hrBlocked}</Alert>}

      {data.hrWorkspaces.length > 0 && (
        <Card data-testid="weekly-off-hr-workspaces">
          <CardHeader title="HR Workspaces" description="An HR Workspace can have its own weekly off for its people. Without one, it follows the company." />
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-3">
            {data.hrWorkspaces.map((g) => (
              <div key={g.id} className="wm-rise rounded-2xl border border-border bg-surface p-4" data-testid={`weekly-off-hr-${g.id}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-fg">{g.name}</p>
                    <p className="inline-flex items-center gap-1 text-xs text-fg-muted"><Users className="size-3" /> {g.people} {g.people === 1 ? 'person' : 'people'}</p>
                  </div>
                  <Badge tone={g.own ? 'info' : 'neutral'}>{g.own ? 'Own weekly off' : 'Follows company'}</Badge>
                </div>
                <p className="mt-3 text-lg font-bold text-fg">{g.effective}</p>
                <WeekStrip days={g.own?.days ?? data.company.days ?? []} small />
                {g.upcoming.map((u) => <p key={u.setAt} className="mt-1 text-xs font-medium text-accent">From {dateText(u.effectiveFrom)}: {u.description}</p>)}
                {g.canEdit && (
                  <Button className="mt-3" size="sm" variant="secondary" onClick={() => setEditing({ scope: 'hr_workspace', id: g.id, name: g.name, days: g.own?.days ?? data.company.days ?? [] })} data-testid={`edit-weekly-off-${g.id}`}>
                    <Pencil className="size-3.5" /> Change for {g.name}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {data.history.length > 0 && (
        <Card>
          <CardHeader title="Changes" description="Every weekly off set, newest first. Days before a change keep the weekly off they had." />
          <Table>
            <THead><TR><TH>For</TH><TH>Weekly off</TH><TH>From</TH><TH>Set by</TH><TH>Note</TH></TR></THead>
            <TBody>
              {data.history.map((h) => (
                <TR key={h.setAt + h.effectiveFrom}>
                  <TD>{h.scope === 'company' ? 'Company' : h.hrWorkspace}</TD>
                  <TD className="font-medium">{h.description}</TD>
                  <TD className="tabular">{dateText(h.effectiveFrom)}</TD>
                  <TD className="text-fg-muted">{h.setBy ?? '—'}</TD>
                  <TD className="text-fg-muted">{h.note ?? ''}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

/** Mon to Sun: off days filled, part-month days half filled with their weeks. */
function WeekStrip({ days, small }: { days: WeeklyOffDay[]; small?: boolean }) {
  return (
    <div className={cn('relative mt-4 grid grid-cols-7 gap-1.5', small && 'mt-3 gap-1')}>
      {ORDER.map((wd) => {
        const d = days.find((x) => x.weekday === wd);
        const part = d && d.weeks.length > 0 && d.weeks.length < 5;
        return (
          <div key={wd} className={cn('rounded-xl border px-1 py-2 text-center', small ? 'py-1.5' : 'py-2.5', d ? 'border-transparent text-white' : 'border-border bg-bg-subtle text-fg-muted')}
            style={d ? { background: part ? 'linear-gradient(135deg, #0891b2 50%, #64748b 50%)' : '#64748b' } : undefined}
            title={d ? (part ? `${d.weeks.map((w) => ORD[w]).join(', ')} ${WEEKDAY_NAMES[wd]}` : `Every ${WEEKDAY_NAMES[wd]}`) : `${WEEKDAY_NAMES[wd]}: working day`}>
            <p className={cn('font-semibold', small ? 'text-[0.65rem]' : 'text-xs')}>{WEEKDAY_NAMES[wd]!.slice(0, 3)}</p>
            {!small && <p className="mt-0.5 text-[0.65rem]">{d ? (part ? d.weeks.map((w) => ORD[w]).join(' ') : 'Off') : 'Work'}</p>}
          </div>
        );
      })}
    </div>
  );
}

/** What the editor changes: the company, one HR Workspace (id) or several at once (ids, issue #156). */
interface Target { scope: 'company' | 'hr_workspace'; id?: string; ids?: string[]; name: string; days: WeeklyOffDay[] | null }

function Editor({ target, data, onClose }: { target: Target; data: WeeklyOffData; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [days, setDays] = useState<WeeklyOffDay[]>(target.days ?? []);
  const [follow, setFollow] = useState(false);
  const [from, setFrom] = useState(data.today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toggle = (wd: number) => setDays(days.some((d) => d.weekday === wd) ? days.filter((d) => d.weekday !== wd) : [...days, { weekday: wd, weeks: [] }]);
  const toggleWeek = (wd: number, w: number) => setDays(days.flatMap((d) => {
    if (d.weekday !== wd) return [d];
    // From "every week", picking a week means only that week; no week left goes back to every week.
    const next = !d.weeks.length ? [w] : d.weeks.includes(w) ? d.weeks.filter((x) => x !== w) : [...d.weeks, w].sort();
    return [{ ...d, weeks: next.length === 5 ? [] : next }];
  }));
  const save = () => start(async () => {
    setError(null);
    const common = { days: follow ? null : days, effectiveFrom: from, ...(note.trim() ? { note: note.trim() } : {}) };
    const ids = target.ids ?? (target.id ? [target.id] : []);
    if (target.scope === 'company') {
      const r = await saveWeeklyOffAction({ scope: 'company', ...common });
      if (!r.ok) { setError(r.message); return; }
    } else {
      for (const id of ids) {
        const r = await saveWeeklyOffAction({ scope: 'hr_workspace', hrWorkspaceId: id, ...common });
        if (!r.ok) { setError(`${data.hrWorkspaces.find((g) => g.id === id)?.name ?? 'HR Workspace'}: ${r.message}`); return; }
      }
    }
    onClose();
    router.refresh();
  });
  return (
    <Card data-testid="weekly-off-editor" className="wm-rise border-accent">
      <CardHeader title={`Weekly off for ${target.name}`} description="Tap the days that are off. A day is off every week, or pick only some weeks of the month (for example the 2nd and 4th Saturday)." />
      <div className="grid gap-5 px-5 pb-5">
        {error && <Alert tone="danger">{error}</Alert>}
        {target.scope === 'hr_workspace' && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} data-testid="weekly-off-follow" /> Follow the company weekly off ({data.company.description})</label>
        )}
        {!follow && (
          <div className="grid gap-2" role="group" aria-label="Off days">
            <div className="grid grid-cols-7 gap-2">
              {ORDER.map((wd) => {
                const on = days.some((d) => d.weekday === wd);
                return (
                  <button key={wd} type="button" aria-pressed={on} onClick={() => toggle(wd)} data-testid={`weekly-off-day-${wd}`}
                    className={cn('rounded-2xl border-2 px-1 py-3 text-center transition', on ? 'border-[#64748b] bg-[#64748b] text-white shadow-md' : 'border-border bg-surface text-fg hover:border-accent')}>
                    <span className="block text-lg" aria-hidden>{on ? '🌴' : '💼'}</span>
                    <span className="block text-xs font-semibold sm:text-sm">{WEEKDAY_NAMES[wd]!.slice(0, 3)}</span>
                    <span className="block text-[0.65rem]">{on ? 'Off' : 'Working'}</span>
                  </button>
                );
              })}
            </div>
            {[...days].sort((a, b) => ORDER.indexOf(a.weekday) - ORDER.indexOf(b.weekday)).map((d) => (
              <div key={d.weekday} className="flex flex-wrap items-center gap-2 rounded-xl bg-bg-subtle px-3 py-2 text-sm">
                <span className="w-28 font-medium text-fg">{WEEKDAY_NAMES[d.weekday]}</span>
                <button type="button" aria-pressed={!d.weeks.length} onClick={() => setDays(days.map((x) => (x.weekday === d.weekday ? { ...x, weeks: [] } : x)))} data-testid={`weekly-off-every-${d.weekday}`}
                  className={cn('inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium', !d.weeks.length ? 'border-[#0891b2] bg-[#0891b2]/15 text-fg' : 'border-border text-fg-muted')}>Every week</button>
                <span className="text-xs text-fg-muted">or only the</span>
                {WEEKS.map((w) => {
                  const on = d.weeks.includes(w);
                  return (
                    <label key={w} className={cn('inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium', on ? 'border-[#0891b2] bg-[#0891b2]/15 text-fg' : 'border-border text-fg-muted')}>
                      <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleWeek(d.weekday, w)} data-testid={`weekly-off-week-${d.weekday}-${w}`} />{ORD[w]}
                    </label>
                  );
                })}
                <span className="text-xs text-fg-muted">of the month</span>
              </div>
            ))}
            <p className="flex items-center gap-2 text-sm font-semibold text-fg" data-testid="weekly-off-preview"><CalendarOff className="size-4 text-fg-muted" /> {describeWeeklyOff(days)}</p>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts on" hint={`Days before keep their weekly off. Earliest ${dateText(data.earliestStart)}.`}>{(f) => <Input {...f} type="date" min={data.earliestStart} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="weekly-off-from" />}</Field>
          <Field label="Note (optional)">{(f) => <Input {...f} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="For example: market closes on Tuesday" />}</Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={save} loading={pending} data-testid="weekly-off-save">Save weekly off</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Card>
  );
}
