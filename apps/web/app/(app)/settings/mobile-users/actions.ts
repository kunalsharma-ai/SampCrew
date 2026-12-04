'use server';
import type { MobileUsersView } from '@crew/contracts';
import { act, api } from '@/lib/api';

export async function mobileUsersAction() {
  return act(() => api<MobileUsersView>('/mobile-app/users'));
}
