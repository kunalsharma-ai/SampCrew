'use client';
import type { CommOverview } from '@crew/contracts';
import { Alert, Card, CardBody, CardHeader, Stat } from '@crew/ui';
import { AlertTriangle, Inbox, MailCheck, Send, ShieldCheck, Users } from 'lucide-react';
import Link from '@/components/app-link';
import { Bars, ShareList } from './ui';

/** The dashboard: counts, where the accounts are used, 14 days of traffic and the accounts that need attention. */
export function OverviewTab({ overview: o }: { overview: CommOverview }) {
  const t = o.totals;
  const route = o.companyRoute;
  return (
    <div className="space-y-5">
      {o.migrated && (
        <Alert tone="info" title="Moved here from Email setup and Email connections">
          {o.migrated.smtp} connection{o.migrated.smtp === 1 ? '' : 's'} and {o.migrated.accounts} account{o.migrated.accounts === 1 ? '' : 's'} were moved into Communication Settings with their passwords (still encrypted). Nothing needs to be typed again.
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="comm-totals">
        <Stat label="Email accounts" value={<span data-testid="comm-total-accounts">{t.accounts}</span>} hint={`${t.smtp} SMTP · ${t.imap} IMAP`} icon={<MailCheck className="size-4" aria-hidden />} />
        <Stat label="Connections working" value={t.active} hint={`${t.inactive} inactive`} icon={<ShieldCheck className="size-4" aria-hidden />} />
        <Stat label="Need attention" value={<span className={t.attention ? 'text-danger' : undefined}>{t.attention}</span>} hint={`${t.failed} failed`} icon={<AlertTriangle className="size-4" aria-hidden />} />
        <Stat label="People with access" value={t.employeeAssigned + t.hrAssigned} hint={`${t.readOnly} read-only · ${t.allocations} workspace allocations`} icon={<Users className="size-4" aria-hidden />} />
      </div>

      <Card>
        <CardHeader title="Company sending account" description="Where SampCrew's own emails (invitations, notices, approvals) go out from." />
        <CardBody className="text-sm" data-testid="comm-company-route" data-kind={route.kind}>
          {route.kind === 'account' && <p><span className="font-medium">{route.name}</span> &lt;{route.email}&gt; is the default. People with their own default sending account send from it instead.</p>}
          {route.kind === 'sampcrew' && <p>No default account yet: emails go out from SampCrew&rsquo;s address. Mark an SMTP connection as Default to send from your own.</p>}
          {route.kind === 'none' && <p className="text-danger">No email is sent yet. Connect an account and mark it Default under SMTP Management.</p>}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Email traffic" description="Sent, received and failed, last 14 days." />
          <CardBody>
            <Bars
              label="Emails per day"
              rows={o.traffic.map((d) => ({
                key: d.day, label: d.day.slice(8),
                values: [
                  { value: d.sent, className: 'bg-accent', name: 'sent' },
                  { value: d.received, className: 'bg-success', name: 'received' },
                  { value: d.failed, className: 'bg-danger', name: 'failed' },
                ],
              }))}
            />
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-fg-muted">
              <span className="inline-flex items-center gap-1.5"><Send className="size-3.5 text-accent" aria-hidden /> Sent {o.traffic.reduce((s, d) => s + d.sent, 0)}</span>
              <span className="inline-flex items-center gap-1.5"><Inbox className="size-3.5 text-success" aria-hidden /> Received {o.traffic.reduce((s, d) => s + d.received, 0)}</span>
              <span className="inline-flex items-center gap-1.5"><AlertTriangle className="size-3.5 text-danger" aria-hidden /> Failed {o.traffic.reduce((s, d) => s + d.failed, 0)}</span>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By provider" />
          <CardBody>
            <ShareList rows={o.byProvider.map((p) => ({ key: p.provider, label: p.name, value: p.count }))} />
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="By workspace" description="Accounts each workspace may use, and the people given access." />
          <CardBody>
            <ShareList rows={o.byWorkspace.map((w) => ({ key: w.id, label: w.name, value: w.accounts, hint: `${w.people} people${w.failed ? `, ${w.failed} failing` : ''}` }))} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Needs attention" description="Sign-ins that stopped working, failed syncs and full mailboxes." />
          <CardBody>
            {o.attention.length === 0 ? (
              <p className="text-sm text-success" data-testid="comm-all-good">Everything is working.</p>
            ) : (
              <ul className="divide-y divide-border text-sm" data-testid="comm-attention">
                {o.attention.slice(0, 8).map((a) => (
                  <li key={`${a.kind}-${a.id}-${a.problem.code}`} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{a.name}</span>
                      <span className="text-xs uppercase text-fg-subtle">{a.kind}</span>
                    </div>
                    <p className="text-danger">{a.problem.title}</p>
                    <p className="text-xs text-fg-muted">{a.problem.fix}</p>
                  </li>
                ))}
              </ul>
            )}
            {o.attention.length > 0 && <Link href="/communication-settings?tab=health" className="mt-3 inline-block text-sm font-medium text-accent hover:underline">Open Connection Health & Diagnostics</Link>}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
