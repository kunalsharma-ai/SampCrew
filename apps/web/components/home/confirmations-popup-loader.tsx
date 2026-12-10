import { loadOptional } from '@/lib/api';
import { can } from '@/lib/nav';
import type { Me } from '@/lib/types';
import type { PendingConfirmations } from '@/app/(app)/employees/actions';
import { ConfirmationsPopup } from './confirmations-popup';

/** Loads the confirmations pop-up for HR and the Super Workspace (people who may change employee records). */
export async function ConfirmationsPopupLoader({ me }: { me: Me }) {
  if (!can(me, 'employees:update') || me.permissions['employees:update'] === 'own') return null;
  const data = await loadOptional<PendingConfirmations>('/employees/confirmations/pending');
  if (!data || (!data.due.length && !data.permanent.length)) return null;
  return <ConfirmationsPopup initial={data} />;
}
