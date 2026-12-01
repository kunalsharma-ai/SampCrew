'use client';
import type { FormManagersView } from '@crew/contracts';
import { Alert, Switch } from '@crew/ui';
import { ChevronDown, UsersRound } from 'lucide-react';
import { useState, useTransition } from 'react';
import { setFormManagerAction } from './actions';

/**
 * Who manages forms: the Super Workspace always does, and hands Form management to any HR Workspace with one switch
 * (the same switch as Settings > Workspace Permissions > Manage Form management). Collapsed until opened, so it never
 * pushes the forms down.
 */
export function ManagersCard({ view }: { view: FormManagersView }) {
  const [list, setList] = useState(view.workspaces);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const on = list.filter((w) => w.on);
  const toggle = (id: string, next: boolean) => start(async () => {
    setList((l) => l.map((w) => (w.id === id ? { ...w, on: next } : w)));
    const r = await setFormManagerAction(id, next);
    if (r.ok && r.data) setList(r.data.workspaces);
    else setList((l) => l.map((w) => (w.id === id ? { ...w, on: !next } : w)));
    setMsg({ ok: r.ok, text: r.ok ? r.message ?? 'Saved.' : r.message });
  });
  return (
    <details className="group rounded-2xl border border-border bg-surface shadow-card" data-testid="form-managers">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-subtle text-accent"><UsersRound className="size-4.5" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-fg">Who manages forms</span>
          <span className="block text-xs text-fg-muted">
            {on.length ? `Super Workspace, and ${on.map((w) => w.name).join(', ')}` : 'Only the Super Workspace. Hand Form management to an HR Workspace here.'}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="grid gap-3 border-t border-border px-5 py-4">
        <p className="text-[0.8125rem] text-fg-muted">An HR Workspace you switch on can set up every form here, exactly as you can: add, rename, hide, delete, reorder and require fields, and write their “i” help. Its changes apply to the whole company. Switch it off to take Form management back.</p>
        {msg && <Alert tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Alert>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3.5 py-2.5" data-testid={`form-manager-${w.id}`}>
              <span className="min-w-0 truncate text-sm text-fg">{w.name}</span>
              <span className="inline-flex shrink-0 items-center gap-2 text-xs text-fg-muted">
                {w.on ? 'Manages forms' : 'Off'}
                <Switch checked={w.on} onChange={(v) => toggle(w.id, v)} label={`Let ${w.name} manage forms`} disabled={!view.canChange || pending} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
