import 'server-only';
import { loadOptional } from '@/lib/api';
import { canSwitchWorkView } from '@/lib/nav';
import type { MemberPreferences } from '@crew/contracts';
import type { Me } from '@/lib/types';

/**
 * Which view the person is in (issue #86 / #93): 'myday' for their own work as an employee, 'workforce' for the people
 * they look after. Only Super and HR Workspace people with a workforce can switch; everyone else is always in their
 * own view ('own').
 */
export async function currentWorkView(me: Me): Promise<'myday' | 'workforce' | 'own'> {
  if (!canSwitchWorkView(me)) return 'own';
  const prefs = await loadOptional<MemberPreferences>('/me/preferences');
  return prefs?.experience?.workView === 'myday' ? 'myday' : 'workforce';
}
