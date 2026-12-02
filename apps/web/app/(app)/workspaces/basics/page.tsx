import { redirect } from 'next/navigation';

/** The Employee Workspace basics now live in the Employee Workspace rules (2 December 2026), with the menu, permissions and fields. */
export default function BasicsPage() {
  redirect('/workspaces/employee-workspace?tab=sections');
}
