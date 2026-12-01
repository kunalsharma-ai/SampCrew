import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import type { TemplateView } from '../../types';
import { ManageTabs } from '../../ui';
import { EmailEditor } from './editor';

export const metadata: Metadata = { title: 'Payslip email' };

/**
 * The payslip email (1 December 2026): what every employee receives with their payslip. The Super Workspace edits it (an
 * HR Workspace only when allowed), previews it with a real payslip, sends a test, and can restore the default.
 */
export default async function PayslipEmailPage() {
  const data = await load<TemplateView>('/salary/email-template');
  return (
    <>
      <PageHeader title="Payslip email" description="The email every employee receives with their payslip. Change the words, colours and sections, preview it with a real payslip, and send yourself a test." />
      <ManageTabs active="email" />
      <EmailEditor data={data} />
    </>
  );
}
