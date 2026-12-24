import type { HelpNoticeView } from '@crew/contracts';
import { HelpStatusView } from '@crew/ui';
import type { Metadata } from 'next';
import { ConsoleHelp } from '@/components/help-centre';
import { load } from '@/lib/api';

export const metadata: Metadata = { title: 'System status' };

export default async function ConsoleHelpStatusPage() {
  const notices = await load<HelpNoticeView[]>('/platform/help/notices');
  return (
    <ConsoleHelp>
      <HelpStatusView notices={notices} />
    </ConsoleHelp>
  );
}
