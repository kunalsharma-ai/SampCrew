import type { WorkspaceMenuView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load } from '@/lib/api';
import { menuCatalogue } from '@/lib/nav';
import type { Me } from '@/lib/types';
import { superOnly, WorkspacesTabs } from '../guard';
import { MenuEditor } from './menu-editor';

export const metadata: Metadata = { title: 'Menu management' };

/**
 * Menu management (issue #102): the Super Workspace decides which tabs the Employee Workspace and HR Workspace menus
 * show. Built from the menu itself, so a new tab appears here without code changes.
 */
export default async function MenuManagementPage({ searchParams }: { searchParams: Promise<{ level?: string }> }) {
  const me = await load<Me>('/me');
  const blocked = superOnly(me);
  if (blocked) return blocked;
  const [view, sp, names] = await Promise.all([load<WorkspaceMenuView>('/workspace-control/menu'), searchParams, load<{ labels: Record<string, string> }>('/access/flow/menu-labels')]);
  const catalogue = menuCatalogue();
  return (
    <div className="crew-workspaces">
      <PageHeader eyebrow="Super Workspace" title="Menu management"
        description="Choose the menu tabs every Employee Workspace and every HR Workspace sees, and rename any tab with the pencil (your company only). A tab only shows to people whose access and plan allow it: switching it on opens the menu entry, it never gives extra access." />
      <WorkspacesTabs active="menu" />
      <MenuEditor view={view} employeeTabs={catalogue.employee} hrTabs={catalogue.hr} level={sp.level === 'hr' ? 'hr' : 'employee'} labels={names.labels} />
    </div>
  );
}
