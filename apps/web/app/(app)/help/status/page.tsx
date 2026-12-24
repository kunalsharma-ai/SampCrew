import type { HelpNoticeView } from '@crew/contracts';
import { HelpStatusView } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { WebHelp } from '../help-centre';

export const metadata: Metadata = { title: 'System status' };

export default async function HelpStatusPage() {
  const notices = await load<HelpNoticeView[]>('/help/notices');
  return (
    <WebHelp>
      <HelpStatusView notices={notices} />
    </WebHelp>
  );
}
