import type { HelpWalkthroughView } from '@crew/contracts';
import { HelpWalkthroughListView } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { WebHelp } from '../help-centre';

export const metadata: Metadata = { title: 'Interactive tutorials' };

export default async function HelpWalkthroughsPage() {
  const items = await load<(HelpWalkthroughView & { seen: boolean })[]>('/help/walkthroughs');
  return (
    <WebHelp>
      <HelpWalkthroughListView items={items} />
    </WebHelp>
  );
}
