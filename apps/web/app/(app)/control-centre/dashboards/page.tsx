import type { DashboardDesignView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import Link from '@/components/app-link';
import { load } from '@/lib/api';
import { DashboardDesigner } from './designer';

export const metadata: Metadata = { title: 'Dashboard cards' };

/**
 * Dashboard cards (1 December 2026, Kunal): the Super Workspace designs the cards of the HR Workspace dashboard and of
 * the Employee Workspace's My Day for the whole company (remove, rename, colour). An HR Workspace it handed "Dashboard
 * cards" to does the same; everyone else sees the design read only.
 */
export default async function DashboardDesignPage({ searchParams }: { searchParams: Promise<{ level?: string }> }) {
  const [view, sp] = await Promise.all([load<DashboardDesignView>('/admin-centre/dashboard-design'), searchParams]);
  return (
    <>
      <PageHeader eyebrow="Admin Control Centre" title="Dashboard cards"
        description="Choose the cards every HR Workspace dashboard and every Employee Workspace My Day shows, what each is called and its colour. People can still hide cards for themselves in Settings > Home dashboard, never bring back one you removed."
        actions={<Link href="/control-centre" className="text-sm font-medium text-accent hover:underline">Back to the Admin Control Centre</Link>} />
      <DashboardDesigner view={view} level={sp.level === 'employee' ? 'employee' : 'hr'} />
    </>
  );
}
