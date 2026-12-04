'use client';
import { MOBILE_USER_STATE_LABEL, type MobileUserRow, type MobileUserState, type MobileUsersView } from '@crew/contracts';
import { Badge, Card, CardBody, CardHeader, Input, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { Apple, BellOff, BellRing, Clock, Download, Radio, RefreshCw, Smartphone, UserX, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { StatCard } from '@/components/home/ui';
import { mobileUsersAction } from './actions';

/** Refreshes on its own, so "Using now" stays true while the page is open. */
const REFRESH_MS = 30_000;

const STATE_TONE: Record<MobileUserState, 'success' | 'info' | 'neutral' | 'warning' | 'danger'> = {
  now: 'success', today: 'info', week: 'neutral', inactive: 'warning', signed_out: 'danger',
};

const ago = (iso: string | null, now: number) => {
  if (!iso) return 'Never';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'Yesterday' : `${d} days ago`;
};
const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
const device = (r: MobileUserRow) => {
  const kind = r.platform === 'ios' ? 'iPhone / iPad' : r.platform === 'android' ? 'Android' : 'Phone browser';
  const os = r.osVersion ? `${r.platform === 'ios' ? 'iOS' : r.platform === 'android' ? 'Android' : ''} ${r.osVersion}`.trim() : null;
  return [kind, ...[r.model, os].filter((x) => x && !kind.toLowerCase().includes(x.toLowerCase()) && x.toLowerCase() !== 'browser')].join(' · ');
};

/**
 * Super Workspace > Mobile app users (4 December 2026): how many people use the app right now, when each person
 * signed in and was last seen, the phone, app version and notifications, and who has not got the app yet.
 */
export function MobileUsers({ initial }: { initial: MobileUsersView }) {
  const [view, setView] = useState(initial);
  const [now, setNow] = useState(() => Date.parse(initial.asOf));
  const [q, setQ] = useState('');
  const [state, setState] = useState<'all' | MobileUserState>('all');
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    const r = await mobileUsersAction();
    setBusy(false);
    if (r.ok && r.data) {
      setView(r.data);
      setNow(Date.parse(r.data.asOf));
    }
  };
  useEffect(() => {
    const t = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, []);
  const s = view.summary;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return view.rows.filter((r) => (state === 'all' || r.state === state) && (!needle || [r.name, r.email, r.employeeCode, r.department, r.model, r.appVersion].some((x) => x?.toLowerCase().includes(needle))));
  }, [view.rows, q, state]);
  const csv = () => {
    const head = ['Name', 'Email', 'Employee ID', 'Department', 'Status', 'Last seen', 'Signed in', 'Last phone check-in', 'Device', 'App version', 'Update needed', 'Notifications'];
    const body = view.rows.map((r) => [r.name, r.email, r.employeeCode, r.department, MOBILE_USER_STATE_LABEL[r.state], stamp(r.lastSeenAt), stamp(r.signedInAt), stamp(r.lastPhonePunchAt), device(r), r.appVersion, r.outdated ? 'Yes' : 'No', r.pushEnabled ? 'On' : 'Off']);
    const text = [head, ...body].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = `mobile-app-users-${view.asOf.slice(0, 10)}.csv`;
    a.click();
  };
  return (
    <div className="grid gap-5" data-testid="mobile-users">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Using now" value={s.usingNow} hint="Seen in 2 min" icon={<Radio className="size-4" aria-hidden />} color="#15803d" testId="mu-now" />
        <StatCard label="Active today" value={s.activeToday} hint="Seen in 24 h" icon={<Clock className="size-4" aria-hidden />} color="#1d4ed8" testId="mu-today" />
        <StatCard label="Active this week" value={s.activeWeek} hint={`${s.inactive} idle 7+ days`} icon={<Users className="size-4" aria-hidden />} color="#6d28d9" testId="mu-week" />
        <StatCard label="People on the app" value={s.people} hint={`of ${s.employees} people`} icon={<Smartphone className="size-4" aria-hidden />} color="#0e7490" testId="mu-people" />
        <StatCard label="Not on the app" value={s.notOnApp} hint="No phone signed in" icon={<UserX className="size-4" aria-hidden />} color="#b45309" testId="mu-missing" />
        <StatCard label="Notifications off" value={s.pushOff} hint={`${s.pushOn} on`} icon={<BellOff className="size-4" aria-hidden />} color="#be185d" testId="mu-push-off" />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Phones" />
          <CardBody className="grid gap-2 text-[0.8125rem]">
            <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2"><Smartphone className="size-4 text-accent" aria-hidden />Android</span><b data-testid="mu-android">{s.android}</b></div>
            <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-2"><Apple className="size-4 text-accent" aria-hidden />iPhone and iPad</span><b data-testid="mu-ios">{s.ios}</b></div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="App versions" />
          <CardBody className="grid gap-2 text-[0.8125rem]" data-testid="mu-versions">
            {view.versions.length === 0 && <p className="text-fg-muted">No phone has signed in yet.</p>}
            {view.versions.map((v) => (
              <div key={v.version} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">v{v.version}{v.version === s.latestVersion ? <Badge tone="success">Latest</Badge> : <Badge tone="warning">Update needed</Badge>}</span>
                <b>{v.devices} {v.devices === 1 ? 'device' : 'devices'}</b>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={`Not on the app (${view.notOnApp.length})`} />
          <CardBody className="max-h-40 overflow-y-auto text-[0.8125rem]" data-testid="mu-not-on-app">
            {view.notOnApp.length === 0 ? <p className="text-fg-muted">Everyone has the app.</p> : (
              <ul className="grid gap-1">{view.notOnApp.map((p) => <li key={p.membershipId} className="flex min-w-0 justify-between gap-2"><span className="truncate">{p.name ?? 'Unnamed'}</span><span className="truncate text-fg-muted">{p.email}</span></li>)}</ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Every device"
          description={`Updated ${ago(view.asOf, Date.now())}. Refreshes every 30 seconds.`}
          action={(
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-bg-subtle" data-testid="mu-refresh"><RefreshCw className={`size-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden />Refresh</button>
              <button type="button" onClick={csv} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-fg hover:bg-bg-subtle" data-testid="mu-export"><Download className="size-3.5" aria-hidden />Export</button>
            </div>
          )}
        />
        <CardBody className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Input aria-label="Search people or devices" placeholder="Search name, email, phone or version" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-0 flex-1 sm:max-w-xs" />
            <div className="w-full sm:w-56"><Select aria-label="Status" value={state} onChange={(e) => setState(e.target.value as typeof state)} data-testid="mu-filter">
              <option value="all">Every status</option>
              {(Object.keys(MOBILE_USER_STATE_LABEL) as MobileUserState[]).map((k) => <option key={k} value={k}>{MOBILE_USER_STATE_LABEL[k]}</option>)}
            </Select></div>
          </div>
        </CardBody>
        <Table aria-label="Mobile app devices">
          <THead>
            <TR><TH>Person</TH><TH>Status</TH><TH>Last seen</TH><TH>Signed in</TH><TH>Last phone check-in</TH><TH>Device</TH><TH>App</TH><TH>Notifications</TH></TR>
          </THead>
          <TBody>
            {rows.length === 0 && <TR><TD colSpan={8} className="text-center text-fg-muted">No device matches.</TD></TR>}
            {rows.map((r) => (
              <TR key={r.deviceId} data-testid={`mu-row-${r.deviceId}`}>
                <TD>
                  <div className="font-medium">{r.name ?? 'Unnamed'}</div>
                  <div className="text-xs text-fg-muted">{[r.employeeCode, r.department, r.email].filter(Boolean).join(' · ')}</div>
                </TD>
                <TD><Badge tone={STATE_TONE[r.state]} dot={r.state === 'now'}>{MOBILE_USER_STATE_LABEL[r.state]}</Badge></TD>
                <TD className="whitespace-nowrap" title={stamp(r.lastSeenAt)}>{ago(r.lastSeenAt, now)}</TD>
                <TD className="whitespace-nowrap">{stamp(r.signedInAt)}</TD>
                <TD className="whitespace-nowrap">{stamp(r.lastPhonePunchAt)}</TD>
                <TD>{device(r)}</TD>
                <TD className="whitespace-nowrap">v{r.appVersion || '?'} {r.outdated && <Badge tone="warning">Update</Badge>}</TD>
                <TD>{r.pushEnabled ? <span className="inline-flex items-center gap-1 text-fg"><BellRing className="size-3.5 text-accent" aria-hidden />On</span> : <span className="inline-flex items-center gap-1 text-fg-muted"><BellOff className="size-3.5" aria-hidden />Off</span>}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
