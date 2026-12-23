'use client';
import {
  SAM_CONNECT_FEATURES,
  SAM_CONNECT_FEATURE_LABEL,
  SAM_CONNECT_NOTIFY_KEYS,
  SAM_CONNECT_NOTIFY_LABEL,
  type SamConnectFeature,
  type SamConnectNotifyRule,
  type SamConnectSettingsView,
} from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Select, Switch } from '@crew/ui';
import { Lock } from 'lucide-react';
import { useState, useTransition } from 'react';
import { samConnectSettingsAction } from '@/app/(app)/sam-connect-actions';

const RULES: { value: SamConnectNotifyRule; label: string }[] = [
  { value: 'choice', label: 'Each person decides' },
  { value: 'always', label: 'Always on' },
  { value: 'off', label: 'Off' },
];
type Column = 'company' | 'hr' | 'employee';
const COLUMNS: { key: Column; label: string }[] = [
  { key: 'company', label: 'Whole company' },
  { key: 'hr', label: 'HR Workspace' },
  { key: 'employee', label: 'Employee Workspace' },
];

/** What the company's people may use in SampConnect, per level, and which SampConnect notices SampCrew shows. */
export function SamConnectSettings({ initial }: { initial: SamConnectSettingsView }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const value = (col: Column, f: SamConnectFeature) => (col === 'company' ? v.company[f] : v.levels[col][f]);
  const set = (col: Column, f: SamConnectFeature, on: boolean) =>
    setV((cur) => (col === 'company' ? { ...cur, company: { ...cur.company, [f]: on } } : { ...cur, levels: { ...cur.levels, [col]: { ...cur.levels[col], [f]: on } } }));
  const save = () =>
    start(async () => {
      const r = await samConnectSettingsAction({ company: v.company, levels: v.levels, notify: v.notify });
      setMsg(r.ok ? { tone: 'success', text: 'Saved. SampConnect follows within a minute.' } : { tone: 'danger', text: r.message });
      if (r.ok && r.data) setV(r.data);
    });
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card data-testid="sam-connect-features">
        <CardHeader
          title="What your people may use"
          description="Super Workspace gets what the whole company has. HR and Employee Workspace get what is on for them and for the whole company. A lock means SAMPLEDGE has not allowed it for your company."
        />
        <CardBody className="overflow-x-auto p-0">
          <table className="w-full min-w-[30rem] text-[0.8125rem]">
            <thead className="text-xs text-fg-subtle">
              <tr className="border-b border-border">
                <th className="px-5 py-2 text-left font-medium">Feature</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="px-2 py-2 font-medium">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {SAM_CONNECT_FEATURES.map((f) => (
                <tr key={f} data-testid={`sc-feature-${f}`}>
                  <td className="px-5 py-2.5">
                    <div className="font-medium">{SAM_CONNECT_FEATURE_LABEL[f].name}</div>
                    <div className="text-xs text-fg-muted">{SAM_CONNECT_FEATURE_LABEL[f].hint}</div>
                  </td>
                  {COLUMNS.map((c) => {
                    const locked = !v.allowed[f] || (c.key !== 'company' && !v.company[f]);
                    return (
                      <td key={c.key} className="px-2 py-2.5 text-center">
                        <span className="inline-flex items-center gap-1">
                          <Switch
                            label={`${SAM_CONNECT_FEATURE_LABEL[f].name}: ${c.label}`}
                            checked={!locked && value(c.key, f)}
                            disabled={locked}
                            onChange={(on) => set(c.key, f, on)}
                            testId={`sc-feature-${f}-${c.key}`}
                          />
                          {!v.allowed[f] && <Lock className="size-3 text-fg-subtle" aria-label="Not allowed for your company by SAMPLEDGE" />}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </CardBody>
      </Card>
      <Card data-testid="sam-connect-notify-rules">
        <CardHeader
          title="SampConnect notices in SampCrew"
          description="Only workplace messages, calls and meetings from people in your company can ever show in SampCrew. Personal SampConnect contacts, friends, games and the Network never do. Choose what each person may turn off."
        />
        <CardBody className="space-y-1">
          {SAM_CONNECT_NOTIFY_KEYS.map((k) => (
            <div key={k} className="flex flex-wrap items-center gap-3 py-1.5" data-testid={`sc-rule-${k}`}>
              <div className="min-w-0 flex-1">
                <div className="text-[0.8125rem] font-medium">{SAM_CONNECT_NOTIFY_LABEL[k].name}</div>
                <div className="text-xs text-fg-muted">{SAM_CONNECT_NOTIFY_LABEL[k].hint}</div>
              </div>
              <Select
                aria-label={`${SAM_CONNECT_NOTIFY_LABEL[k].name}: rule`}
                value={v.notify[k]}
                onChange={(e) => setV((cur) => ({ ...cur, notify: { ...cur.notify, [k]: e.target.value as SamConnectNotifyRule } }))}
                className="w-48"
                data-testid={`sc-rule-${k}-select`}
              >
                {RULES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </CardBody>
      </Card>
      <div className="space-y-3 xl:col-span-2">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Button onClick={save} loading={pending} data-testid="sam-connect-settings-save">
          Save SampConnect settings
        </Button>
      </div>
    </div>
  );
}
