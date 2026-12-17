'use client';
import { Alert, Button, Dialog } from '@crew/ui';
import { useState, type ReactNode } from 'react';
import Link from '@/components/app-link';
import { levelReachAction, turnOnForLevelAction, type LevelReach } from './feature-reach-actions';

/** The wording asked for in issue #174, with the level(s) the feature is off for. */
export const reachMessage = (levels: string[]) =>
  `This feature is currently disabled for the ${levels.join(' and ')}. Please enable it from Workspace Permissions before proceeding.`;

/**
 * Issue #174: before a feature is used for other people (publishing an announcement, say), checks that the feature is
 * switched on for the Employee Workspace and HR Workspace levels. When it is off for a level, a pop-up says so, why,
 * and where to switch it on; the person can still go ahead (people it is off for are not notified).
 *
 *   const { guard, dialog } = useReachGuard('announcements.read', 'announcements:read');
 *   <Button onClick={() => guard(publish)}>Publish</Button>{dialog}
 */
export function useReachGuard(part: string, permission?: string): { guard: (go: () => void) => void; dialog: ReactNode } {
  const [state, setState] = useState<{ off: { level: string; key: 'hr' | 'employee'; reach: LevelReach }[]; go: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // One click (17 December 2026): the Super Workspace turns the feature on for every level it is off for, then goes ahead.
  const turnOn = () => {
    if (!state) return;
    setBusy(true);
    void Promise.all(state.off.filter((o) => o.reach.fixable).map((o) => turnOnForLevelAction(part, o.key))).then((rs) => {
      setBusy(false);
      const failed = rs.find((r) => !r.ok);
      if (failed) { setNote(failed.message ?? 'Could not turn it on.'); return; }
      const go = state.go;
      setState(null);
      go();
    }, () => setBusy(false));
  };
  const guard = (go: () => void) => {
    void levelReachAction(part, permission).then((r) => {
      const reach = r.ok ? r.data : undefined;
      const off = reach ? ([{ level: 'Employee Workspace', key: 'employee', reach: reach.employee }, { level: 'HR Workspace', key: 'hr', reach: reach.hr }] as const).filter((x) => !x.reach.on).map((x) => ({ ...x })) : [];
      setNote(null);
      if (off.length) setState({ off, go });
      else go();
    }, () => go());
  };
  const close = () => setState(null);
  const dialog = state ? (
    <Dialog open onClose={close} title="This feature is switched off" size="md"
      footer={<>
        <Button variant="ghost" onClick={close}>Cancel</Button>
        <Button variant="secondary" data-testid="reach-continue" onClick={() => { const go = state.go; close(); go(); }}>Continue anyway</Button>
        {state.off.some((o) => o.reach.fixable) && <Button disabled={busy} data-testid="reach-turn-on" onClick={turnOn}>Turn on and continue</Button>}
      </>}>
      <div className="space-y-3" data-testid="reach-warning">
        <Alert tone="warning">{reachMessage(state.off.map((o) => o.level))}</Alert>
        <ul className="space-y-2 text-sm">
          {state.off.map((o) => (
            <li key={o.level}>
              <span className="font-medium">{o.level}:</span> {o.reach.why} {o.reach.fix}{' '}
              {o.reach.href && <Link className="font-medium text-accent hover:underline" href={o.reach.href}>Open the setting</Link>}
            </li>
          ))}
        </ul>
        {note && <Alert tone="danger">{note}</Alert>}
        <p className="text-xs text-muted">If you continue, people it is switched off for are not notified and cannot open it.</p>
      </div>
    </Dialog>
  ) : null;
  return { guard, dialog };
}
