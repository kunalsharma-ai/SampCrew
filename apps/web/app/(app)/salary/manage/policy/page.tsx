import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { PolicyView } from '../../types';
import { ManageTabs } from '../../ui';
import { PolicyForm } from './form';

export const metadata: Metadata = { title: 'Salary policy' };

/**
 * The salary policy (1 December 2026): how every salary is worked out. Saved as a version from a date, so months already
 * calculated keep the rules they were calculated with. An HR Workspace changes only the parts the Super Workspace allowed.
 */
export default async function SalaryPolicyPage() {
  const data = await load<PolicyView>('/salary/policy');
  return (
    <>
      <PageHeader title="Salary policy" description="How every salary is worked out: the payroll divisor, half days, PF, ESI, professional tax, company components, payment dates and the monthly approval stages." />
      <ManageTabs active="policy" />
      <PolicyForm data={data} />
    </>
  );
}
