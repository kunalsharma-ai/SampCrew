'use client';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, Input, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { LeaveManageAccess } from '@crew/contracts';
import { carryForwardAction, saveStatusRuleAction, type CarryForwardResult, type StatusRule } from '../actions';

/**
 * Leave rules: by employment status (none on probation where chosen, days credited on confirmation) and carry forward
 * (3 December 2026, item 11): the share of last year's unused days moved into the new year, capped if wanted, with or
 * without people still on probation. "Carry forward now" previews and runs it for last year.
 */
export function RulesPanel({ rules, may }: { rules: StatusRule[]; may: LeaveManageAccess }) {
  const off = [!may.unpaid && 'unpaid leave rules', !may.rules && 'days on confirmation', !may.carryForward && 'carry forward'].filter(Boolean) as string[];
  return (
    <div className="grid gap-4">
      <Card data-testid="leave-status-rules">
        <CardHeader title="Leave rules" description="For each type: whether people on probation may take it (if not, leave they apply for then counts as unpaid), the days credited when they are confirmed, and how much of last year's unused leave carries forward into the new year." />
        {off.length > 0 && <div className="px-5 pb-3"><Alert tone="info" data-testid="leave-rules-readonly">Read-only for your HR Workspace: {off.join(', ')}. The Super Workspace can switch {off.length === 1 ? 'it' : 'them'} on in Settings, Workspace Permissions, Leave Management.</Alert></div>}
        {rules.length === 0 ? <p className="px-5 pb-5 text-sm text-fg-muted">No leave types yet.</p> : (
          <Table aria-label="Leave rules">
            <THead>
              <TR><TH>Leave type</TH><TH>On probation</TH><TH>Credited on confirmation</TH><TH>Carry forward</TH><TH /></TR>
            </THead>
            <TBody>{rules.map((r) => <RuleRow key={r.leaveTypeId} r={r} may={may} />)}</TBody>
          </Table>
        )}
      </Card>
      {may.carryForward && rules.some((r) => r.carryForwardPercent) && <CarryForwardNow rules={rules.filter((r) => r.carryForwardPercent)} />}
    </div>
  );
}

function RuleRow({ r, may }: { r: StatusRule; may: LeaveManageAccess }) {
  const router = useRouter();
  const [probation, setProbation] = useState(r.probation);
  const [days, setDays] = useState(r.onConfirmationDays ?? '');
  const [prorate, setProrate] = useState(r.prorate);
  const [carry, setCarry] = useState(Boolean(r.carryForwardPercent));
  const [pct, setPct] = useState(r.carryForwardPercent ? String(r.carryForwardPercent) : '');
  const [max, setMax] = useState(r.carryForwardMaxDays ?? '');
  const [cfProbation, setCfProbation] = useState(r.carryForwardProbation);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pctValue = carry ? Number(pct) : null;
  const pctOk = !carry || (/^\d{1,3}$/.test(pct.trim()) && Number(pct) >= 1 && Number(pct) <= 100);
  const maxOk = !carry || !max.trim() || /^\d{1,3}(\.5|\.0)?$/.test(max.trim());
  const changed = probation !== r.probation || days !== (r.onConfirmationDays ?? '') || prorate !== r.prorate
    || (pctValue || null) !== (r.carryForwardPercent ?? null) || (carry && (max.trim() || null) !== (r.carryForwardMaxDays ?? null)) || (carry && cfProbation !== r.carryForwardProbation);
  return (
    <TR data-testid={`leave-rule-${r.code}`}>
      <TD className="min-w-44">
        <span className="font-medium">{r.name}</span> <span className="font-mono text-xs text-fg-subtle">{r.code}</span>
        {r.approvalState && r.approvalState !== 'approved' && <div className="mt-1"><Badge tone="info">Waiting for Super Workspace</Badge></div>}
        {msg && <Alert tone={msg.ok ? 'success' : 'danger'} className="mt-2">{msg.text}</Alert>}
      </TD>
      <TD>
        <Select aria-label={`${r.name} on probation`} disabled={!may.unpaid} value={probation} onChange={(e) => setProbation(e.target.value as StatusRule['probation'])} className="w-60">
          <option value="no_leave">Not on probation (unpaid if taken)</option>
          <option value="allowed">Allowed on probation</option>
        </Select>
      </TD>
      <TD className="min-w-40">
        <Input aria-label={`${r.name} days on confirmation`} disabled={!may.rules} inputMode="decimal" placeholder="None" className="w-24" value={days} onChange={(e) => setDays(e.target.value)} />
        <div className="mt-2"><Checkbox label="Prorate" description="By the months left in the year" disabled={!may.rules} checked={prorate} onChange={(e) => setProrate(e.target.checked)} /></div>
      </TD>
      <TD className="min-w-64">
        <Checkbox label="Carry forward to next year" disabled={!may.carryForward} checked={carry} onChange={(e) => setCarry(e.target.checked)} data-testid={`carry-${r.code}`} />
        {carry && (
          <div className="mt-2 grid gap-2">
            <label className="flex items-center gap-2 text-xs">
              <Input aria-label={`${r.name} carry forward percent`} disabled={!may.carryForward} inputMode="numeric" className="h-8 w-20" placeholder="50" value={pct} onChange={(e) => setPct(e.target.value)} data-testid={`carry-percent-${r.code}`} />
              % of the days left
            </label>
            <label className="flex items-center gap-2 text-xs">
              At most <Input aria-label={`${r.name} carry forward at most`} disabled={!may.carryForward} inputMode="decimal" className="h-8 w-20" placeholder="No cap" value={max} onChange={(e) => setMax(e.target.value)} data-testid={`carry-max-${r.code}`} /> days
            </label>
            <Select aria-label={`${r.name} carry forward on probation`} disabled={!may.carryForward} value={cfProbation} onChange={(e) => setCfProbation(e.target.value as 'include' | 'exclude')} className="h-8 w-60 text-xs" data-testid={`carry-probation-${r.code}`}>
              <option value="exclude">Not for people on probation</option>
              <option value="include">Include people on probation</option>
            </Select>
            {!pctOk && <span className="text-xs text-danger">Use a whole percent from 1 to 100</span>}
            {!maxOk && <span className="text-xs text-danger">Use whole or half days, such as 10 or 7.5</span>}
            {r.carryForwardPercent && r.carryForwardFromYear && <span className="text-xs text-fg-subtle">Automatic on 1 January from {r.carryForwardFromYear}. Earlier years: use Carry forward now.</span>}
          </div>
        )}
      </TD>
      <TD>
        <Button size="sm" disabled={!changed || !pctOk || !maxOk || (!may.rules && !may.unpaid && !may.carryForward)} loading={pending} data-testid={`save-rule-${r.code}`} onClick={() => start(async () => {
          const res = await saveStatusRuleAction(r.leaveTypeId, {
            probation, onConfirmationDays: days.trim() || null, prorate,
            carryForwardPercent: carry ? Number(pct) : null, carryForwardMaxDays: carry && max.trim() ? max.trim() : null, carryForwardProbation: cfProbation,
          });
          setMsg({ ok: res.ok, text: res.ok ? 'Saved.' : res.message });
          if (res.ok) router.refresh();
        })}>Save</Button>
      </TD>
    </TR>
  );
}

/** Carry last year's unused days into this year now: preview first, then carry. Each person and type is carried once. */
function CarryForwardNow({ rules }: { rules: StatusRule[] }) {
  const router = useRouter();
  const year = new Date().getFullYear();
  const [toYear, setToYear] = useState(year);
  const [typeId, setTypeId] = useState('');
  const [result, setResult] = useState<CarryForwardResult | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (dryRun: boolean) => start(async () => {
    const r = await carryForwardAction({ toYear, leaveTypeId: typeId || undefined, dryRun });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setResult(r.data!);
    setMsg(dryRun ? null : { ok: true, text: r.data!.rows.length ? `${r.data!.total} days carried forward into ${toYear} for ${new Set(r.data!.rows.map((x) => x.employeeId)).size} people.` : 'Nothing to carry forward: everyone was already carried, or had nothing left.' });
    if (!dryRun) router.refresh();
  });
  return (
    <Card data-testid="carry-forward-now">
      <CardHeader title="Carry forward now" description="Moves the share of last year's unused days into the year you choose, as the rules above say. Preview first; nobody is carried twice, also when the 1 January run already did it." />
      <div className="flex flex-wrap items-end gap-3 px-5 pb-4">
        <label className="grid gap-1 text-xs font-medium">Into year
          <Select value={String(toYear)} onChange={(e) => { setToYear(Number(e.target.value)); setResult(null); }} className="w-28" data-testid="carry-year">
            {[year, year - 1].map((y) => <option key={y} value={y}>{y} (from {y - 1})</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">Leave type
          <Select value={typeId} onChange={(e) => { setTypeId(e.target.value); setResult(null); }} className="w-52">
            <option value="">Every type with carry forward</option>
            {rules.map((r) => <option key={r.leaveTypeId} value={r.leaveTypeId}>{r.name}</option>)}
          </Select>
        </label>
        <Button variant="secondary" loading={pending} onClick={() => run(true)} data-testid="carry-preview">Preview</Button>
        <Button loading={pending} disabled={!result || !result.dryRun || !result.rows.length} onClick={() => run(false)} data-testid="carry-run">Carry forward</Button>
      </div>
      {msg && <div className="px-5 pb-3"><Alert tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Alert></div>}
      {result && (result.rows.length || result.skipped.length) ? (
        <Table aria-label="Carry forward">
          <THead><TR><TH>Employee</TH><TH>Leave type</TH><TH>Left in {result.fromYear}</TH><TH>Carried into {result.toYear}</TH></TR></THead>
          <TBody>
            {result.rows.map((x) => (
              <TR key={`${x.employeeId}:${x.leaveTypeId}`} data-testid="carry-row">
                <TD><span className="font-medium">{x.name}</span> <span className="text-xs text-fg-subtle">{x.code}</span>{x.probation && <Badge className="ml-2">On probation</Badge>}</TD>
                <TD>{x.leaveTypeName}</TD><TD className="tabular-nums">{x.left}</TD>
                <TD className="tabular-nums font-semibold">{x.days} <span className="text-xs font-normal text-fg-subtle">({x.percent}%)</span></TD>
              </TR>
            ))}
            {result.skipped.map((x) => (
              <TR key={`skip:${x.employeeId}:${x.leaveTypeName}`}><TD>{x.name}</TD><TD>{x.leaveTypeName}</TD><TD colSpan={2} className="text-xs text-fg-muted">{x.reason}</TD></TR>
            ))}
          </TBody>
        </Table>
      ) : result ? <p className="px-5 pb-5 text-sm text-fg-muted">Nothing to carry forward into {result.toYear}: nobody has days left in {result.fromYear} under these rules, or they were carried already.</p> : null}
    </Card>
  );
}
