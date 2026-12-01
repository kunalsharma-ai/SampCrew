import type { CompensationSettings } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { CompensationSettingsView } from './view';

export const metadata: Metadata = { title: 'Salary components' };

/**
 * Salary components (Add Employee redesign, 1 December 2026): the components of the salary breakup on Add Employee,
 * imports and the profile (Basic, HRA, Special, Internet, KRA and any the company adds), their order, whether each is
 * a fixed earning, variable pay, a benefit or a deduction, the currency and the usual pay days. Changed by the Super
 * Workspace, or an HR Workspace it allowed to (Settings > Workspace Permissions); read-only for others.
 */
export default async function CompensationSettingsPage() {
  const settings = await load<CompensationSettings>('/compensation/settings');
  return (
    <>
      <PageHeader title="Salary components" description="The salary breakup HR fills in on Add Employee, in imports and on profiles: which components there are, in what order, and how each one counts towards the gross, CTC and take-home pay." />
      <CompensationSettingsView initial={settings} />
    </>
  );
}
