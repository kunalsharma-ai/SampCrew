'use client';
import {
  ACTIVITY_MAIL_CATEGORIES, ACTIVITY_MAIL_CATEGORY_INFO, ACTIVITY_MAIL_INTERVALS,
  type ActivityMailCategory, type CommSendingView, type EmailCategory,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox, Field, Input, Select, Switch } from '@crew/ui';
import { CheckCircle2, Mail, Save, Send, Server } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveSendingAction, testSendingAction } from './actions';
import { ago } from './ui';

const INTERVAL_LABEL: Record<number, string> = { 15: 'Every 15 minutes', 30: 'Every 30 minutes', 60: 'Every hour', 240: 'Every 4 hours', 1440: 'Once a day' };
const STATUS_TONE: Record<string, 'success' | 'danger' | 'neutral' | 'warning'> = { sent: 'success', failed: 'danger', skipped: 'warning', queued: 'neutral' };

/**
 * Sending rules (10 December 2026, Kunal): the company connection every workspace sends from, the SMTP connection of
 * each email category (acknowledgements, announcements, employee emails...), and the activity log email that copies
 * check-ins, check-outs, leave and requests to one address. Super Workspace only (the API refuses everyone else).
 */
export function SendingTab({ data }: { data: CommSendingView }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [note, setNote] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [force, setForce] = useState(data.forceDefaultSender);
  const [routes, setRoutes] = useState<Record<string, string>>(() => Object.fromEntries(data.categories.map((c) => [c.key, c.smtpConnectionId ?? ''])));
  const a = data.activityMail;
  const [log, setLog] = useState({ enabled: a.enabled, to: a.to, smtpConnectionId: a.smtpConnectionId ?? '', mode: a.mode, everyMinutes: a.everyMinutes, categories: a.categories });
  const toggleCat = (c: ActivityMailCategory, on: boolean) => setLog((x) => ({ ...x, categories: on ? [...x.categories, c] : x.categories.filter((k) => k !== c) }));

  const save = () => start(async () => {
    setNote(null);
    setErrors({});
    const r = await saveSendingAction({
      forceDefaultSender: force,
      categoryRoutes: Object.fromEntries(Object.entries(routes).map(([k, v]) => [k, v || null])),
      activityMail: { ...log, smtpConnectionId: log.smtpConnectionId || null },
    });
    if (!r.ok) {
      setErrors(r.fieldErrors ?? {});
      setNote({ tone: 'danger', text: r.message ?? 'Not saved.' });
      return;
    }
    setNote({ tone: 'success', text: log.enabled && !a.enabled ? 'Saved. The activity log starts now: new check-ins, check-outs and the other activities you ticked go to the log address.' : 'Sending rules saved.' });
    router.refresh();
  });
  const test = () => start(async () => {
    setNote(null);
    const r = await testSendingAction();
    setNote(r.ok ? { tone: 'success', text: `Test email queued to ${r.data!.to}, through ${r.data!.route}. It leaves within a few seconds.` } : { tone: 'danger', text: r.message ?? 'The test was not sent.' });
    router.refresh();
  });
  const connectionOptions = data.connections.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.email}){c.isDefault ? ' · company connection' : ''}</option>);
  const companyLabel = data.company ? `Company connection: ${data.company.name} (${data.company.email})` : data.platformFallback ? 'Company connection (none yet: SampCrew’s own email server)' : 'Company connection (none yet)';

  return (
    <div className="space-y-5" data-testid="comm-sending">
      <Card>
        <CardHeader title="Company connection" description="The SMTP connection every workspace’s email goes out from, unless a category below has its own. Choose it with “Make default” in SMTP Management." />
        <CardBody className="space-y-3">
          {data.company ? (
            <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="sending-company">
              <Server className="size-4 text-fg-muted" aria-hidden />
              <span className="font-medium">{data.company.name}</span>
              <span className="text-fg-muted">{data.company.email}</span>
              {data.company.health === 'ok' ? <Badge tone="success"><CheckCircle2 className="size-3.5" aria-hidden /> Connected</Badge> : data.company.health === 'failed' ? <Badge tone="danger">Last check failed</Badge> : <Badge tone="neutral">Not tested</Badge>}
            </p>
          ) : (
            <Alert tone="warning" title="No company connection yet">
              {data.platformFallback ? 'Emails go out from SampCrew’s own email server for now.' : 'Nothing can send email yet.'} Add an SMTP connection in SMTP Management and press Make default.
            </Alert>
          )}
          <div className="flex items-start gap-3">
            <Switch checked={force} onChange={setForce} testId="sending-force" label="Send every email from the company connection" />
            <p className="text-sm"><span className="font-medium">Send every email from the company connection.</span> <span className="text-fg-muted">People’s own sending accounts are not used for app emails.</span></p>
          </div>
          <p className="text-[0.8125rem] text-fg-muted">An email someone writes on the Email page still goes out from that mailbox, because they chose it.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Email categories" description="Every email SampCrew sends falls in one category. Pick the connection each category goes out from, for example one common address for all acknowledgements." />
        <CardBody>
          <ul className="divide-y divide-border">
            {data.categories.map((c) => (
              <li key={c.key} className="grid gap-3 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]" data-testid="sending-category" data-category={c.key}>
                <div className="min-w-0">
                  <p className="font-medium">{c.label}</p>
                  <p className="text-[0.8125rem] text-fg-muted">{c.description}. For example: {c.examples.join('; ')}.</p>
                  {c.types.length > 0 && (
                    <details className="mt-1.5 text-[0.8125rem]">
                      <summary className="cursor-pointer text-accent">{c.types.length} email {c.types.length === 1 ? 'type' : 'types'} sent in the last 90 days</summary>
                      <ul className="mt-1 space-y-0.5" data-testid="sending-types">
                        {c.types.map((t) => (
                          <li key={t.template} className="flex flex-wrap gap-x-2 text-fg-muted">
                            <span className="text-fg">{t.label}</span>
                            <span>{t.sent} sent{t.failed ? `, ${t.failed} not sent` : ''}</span>
                            <span>· last {ago(t.lastAt)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
                <div className="space-y-1">
                  <Select aria-label={`Connection for ${c.label}`} value={routes[c.key] ?? ''} onChange={(e) => setRoutes((r) => ({ ...r, [c.key]: e.target.value }))} data-testid={`sending-route-${c.key as EmailCategory}`}>
                    <option value="">{companyLabel}</option>
                    {connectionOptions}
                  </Select>
                  {errors[`categoryRoutes.${c.key}`] && <p className="text-[0.8125rem] text-danger">{errors[`categoryRoutes.${c.key}`]}</p>}
                  <p className="text-[0.75rem] text-fg-subtle">{c.route ? `Goes out through ${c.route}` : 'Nothing can send these yet'}</p>
                </div>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Activity log email" description="One address that receives a running log of what happens in SampCrew: every check-in and check-out, leave, requests and approvals, and the other activities you tick." />
        <CardBody className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch checked={log.enabled} onChange={(v) => setLog((x) => ({ ...x, enabled: v }))} testId="activity-enabled" label="Send the activity log email" />
            <span className="text-sm font-medium">Send the activity log email</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Log address" error={errors['activityMail.to']} hint="For example activity-log@yourcompany.com">
              {(p) => <Input {...p} type="email" value={log.to} onChange={(e) => setLog((x) => ({ ...x, to: e.target.value }))} data-testid="activity-to" />}
            </Field>
            <Field label="Send through" error={errors['activityMail.smtpConnectionId']} hint="Its own SMTP connection, or the company connection">
              {() => (
                <Select aria-label="Send through" value={log.smtpConnectionId} onChange={(e) => setLog((x) => ({ ...x, smtpConnectionId: e.target.value }))} data-testid="activity-smtp">
                  <option value="">{companyLabel}</option>
                  {connectionOptions}
                </Select>
              )}
            </Field>
            <Field label="How often">
              {() => (
                <Select aria-label="How often" value={log.mode === 'instant' ? 'instant' : String(log.everyMinutes)} onChange={(e) => setLog((x) => (e.target.value === 'instant' ? { ...x, mode: 'instant' } : { ...x, mode: 'digest', everyMinutes: Number(e.target.value) }))} data-testid="activity-mode">
                  <option value="instant">One email per activity, as it happens</option>
                  {ACTIVITY_MAIL_INTERVALS.map((n) => <option key={n} value={n}>Summary: {INTERVAL_LABEL[n]!.toLowerCase()}</option>)}
                </Select>
              )}
            </Field>
          </div>
          <fieldset className="space-y-2" data-testid="activity-categories">
            <legend className="text-sm font-medium">What goes in the log</legend>
            {ACTIVITY_MAIL_CATEGORIES.map((c) => (
              <Checkbox key={c} checked={log.categories.includes(c)} onChange={(e) => toggleCat(c, e.target.checked)} label={ACTIVITY_MAIL_CATEGORY_INFO[c].label} description={ACTIVITY_MAIL_CATEGORY_INFO[c].description} data-testid={`activity-cat-${c}`} />
            ))}
            {errors['activityMail.categories'] && <p className="text-[0.8125rem] text-danger">{errors['activityMail.categories']}</p>}
          </fieldset>
          <div className="rounded-lg border border-border bg-bg-subtle/50 px-3 py-2 text-[0.8125rem]" data-testid="activity-status">
            {a.enabled ? (
              <>
                <p>On. Goes to <span className="font-medium">{a.to}</span>{a.route ? <> through {a.route}</> : null}. {a.sentCount} {a.sentCount === 1 ? 'email' : 'emails'} so far, the last {ago(a.lastSentAt)}.</p>
                {!a.route && <p className="text-danger">Nothing can send it: pick an active SMTP connection or set a company connection.</p>}
              </>
            ) : <p className="text-fg-muted">Off. When you switch it on, it starts from that moment: nothing from before is sent.</p>}
            {a.lastError && <p className="text-danger" data-testid="activity-error">{a.lastError}</p>}
            {a.recent.length > 0 && (
              <ul className="mt-2 space-y-0.5">
                {a.recent.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-2">
                    <Badge tone={STATUS_TONE[m.status] ?? 'neutral'}>{m.status}</Badge>
                    <span className="min-w-0 truncate">{m.subject}</span>
                    <span className="text-fg-subtle">{ago(m.at)}</span>
                    {m.error && <span className="text-danger">{m.error}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={busy} data-testid="sending-save"><Save className="size-4" aria-hidden /> Save sending rules</Button>
        <Button variant="secondary" onClick={test} disabled={busy || !a.to} data-testid="activity-test"><Send className="size-4" aria-hidden /> Send a test to the log address</Button>
        {note && <p role="status" data-testid="comm-note" data-tone={note.tone} className={note.tone === 'danger' ? 'text-sm text-danger' : 'text-sm text-success'}><Mail className="mr-1 inline size-4" aria-hidden />{note.text}</p>}
      </div>
    </div>
  );
}
