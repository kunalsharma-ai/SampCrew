'use client';
import { SAM_CONNECT_FEATURES, SAM_CONNECT_FEATURE_LABEL, SAM_CONNECT_NOTIFY_KEYS, SAM_CONNECT_NOTIFY_LABEL, type SamConnectMyNoticesView, type SamConnectNotifyKey } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Switch } from '@crew/ui';
import { Lock } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { samConnectMyNoticesAction } from '@/app/(app)/sam-connect-actions';

/**
 * My SampConnect notices in SampCrew. Only workplace activity from colleagues can ever show in SampCrew; here each person
 * narrows it within the rules their company set (a lock means the company decided). Personal SampConnect (friends, the
 * Network, games) never shows in SampCrew and keeps its own settings in SampConnect itself.
 */
export function SamConnectNotices({ initial }: { initial: SamConnectMyNoticesView }) {
  const [view, setView] = useState(initial);
  const [prefs, setPrefs] = useState(initial.effective);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  useEffect(() => setPermission(typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'), []);

  const set = async (k: SamConnectNotifyKey, v: boolean) => {
    if (k === 'desktop' && v && permission === 'default') {
      const r = await Notification.requestPermission().catch(() => 'denied' as const);
      setPermission(r);
      if (r !== 'granted') return;
    }
    setPrefs((p) => ({ ...p, [k]: v }));
  };
  const save = () =>
    start(async () => {
      const own = Object.fromEntries(SAM_CONNECT_NOTIFY_KEYS.filter((k) => view.rules[k] === 'choice').map((k) => [k, prefs[k]]));
      const r = await samConnectMyNoticesAction(own);
      setMsg(r.ok ? { tone: 'success', text: 'SampConnect notices saved.' } : { tone: 'danger', text: r.message });
      if (r.ok && r.data) {
        setView(r.data);
        setPrefs(r.data.effective);
      }
    });
  const off = SAM_CONNECT_FEATURES.filter((f) => !view.features[f]);
  const row = (k: SamConnectNotifyKey) => {
    const rule = view.rules[k];
    const locked = rule !== 'choice';
    return (
      <li key={k} className="flex items-start gap-3 py-2.5" data-testid={`sc-notice-${k}`}>
        <div className="min-w-0 flex-1">
          <div className="text-[0.8125rem] font-medium">{SAM_CONNECT_NOTIFY_LABEL[k].name}</div>
          <div className="text-xs text-fg-muted">
            {SAM_CONNECT_NOTIFY_LABEL[k].hint}
            {locked && <span className="text-fg-subtle"> · {rule === 'always' ? 'Always on for your company' : 'Off for your company'}</span>}
            {k === 'desktop' && permission === 'denied' && <span className="text-danger"> · Your browser blocks notices from SampCrew</span>}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 pt-0.5">
          {locked && <Lock className="size-3 text-fg-subtle" aria-label="Set by your company" />}
          <Switch label={SAM_CONNECT_NOTIFY_LABEL[k].name} checked={prefs[k]} disabled={locked} onChange={(v) => void set(k, v)} testId={`sc-notice-${k}-switch`} />
        </span>
      </li>
    );
  };
  return (
    <Card data-testid="sam-connect-notices-card">
      <CardHeader
        title="SampConnect notices"
        description="Only workplace messages, calls and meetings from colleagues in your company can show in SampCrew. Messages from personal SampConnect contacts, friends, games and the Network never do: they stay in SampConnect with its own settings."
      />
      <CardBody className="space-y-4">
        {off.length > 0 && (
          <p className="rounded-md bg-bg-subtle px-3 py-2 text-xs text-fg-muted" data-testid="sc-features-off">
            Switched off for you by your company: {off.map((f) => SAM_CONNECT_FEATURE_LABEL[f].name).join(', ')}.
          </p>
        )}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">What to show</h3>
          <ul className="divide-y divide-border">{SAM_CONNECT_NOTIFY_KEYS.filter((k) => SAM_CONNECT_NOTIFY_LABEL[k].group === 'what').map(row)}</ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">How</h3>
          <ul className="divide-y divide-border">{SAM_CONNECT_NOTIFY_KEYS.filter((k) => SAM_CONNECT_NOTIFY_LABEL[k].group === 'how').map(row)}</ul>
        </div>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button onClick={save} loading={pending} data-testid="sc-notices-save">
          Save SampConnect notices
        </Button>
      </CardBody>
    </Card>
  );
}
