import { Alert, PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load, loadOptional } from '@/lib/api';
import type { DisciplinePolicy, LeaveType } from '@/lib/types';
import { SameDayRuleCard } from './same-day-rule';

export const metadata: Metadata = { title: 'Leave rules' };

/**
 * Leave rules (issue #174 item 2, 16 December 2026, Kunal): holidays are set up in one place, the Holiday calendar
 * (its Holiday lists tab has the lists that were here). This page keeps the same-day leave rule; old links to
 * "Holidays and leave rules" still land here and point to the lists.
 */
export default async function LeaveSettingsPage() {
  const [types, discipline] = await Promise.all([
    load<LeaveType[]>('/leave/types'),
    loadOptional<DisciplinePolicy>('/attendance/late/policy'),
  ]);
  return (
    <>
      <PageHeader title="Leave rules" description="The same-day leave rule. Leave days are never credited automatically. Every change is audited." />
      <div className="grid gap-6">
        <Alert tone="info" title="Holidays moved to the Holiday calendar" data-testid="holiday-lists-moved">
          Holiday lists by legal entity or location are now on <Link className="font-medium underline" href="/holidays?tab=lists">Holiday calendar › Holiday lists</Link>, next to the calendar and the weekly off. Leave types and quantities are on <Link className="font-medium underline" href="/leave/manage?tab=types">Leave management</Link>.
        </Alert>
        {discipline && <SameDayRuleCard policy={discipline} types={types} />}
      </div>
    </>
  );
}
