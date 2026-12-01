import type { LoginInfo } from '@crew/contracts';

// Shared by server pages and the client LoginCard, so it must not live in the 'use client' ui.tsx: a server page
// cannot call a function exported from a client module.
const LOGIN_TONE: Record<LoginInfo['status'], 'success' | 'warning' | 'danger' | 'neutral'> = { active: 'success', invited: 'warning', suspended: 'danger', deactivated: 'danger', none: 'neutral' };
const LOGIN_LABEL: Record<LoginInfo['status'], string> = { active: 'Active', invited: 'Invited, not accepted yet', suspended: 'Suspended', deactivated: 'Deactivated', none: 'No login' };
export const loginLabel = (s: LoginInfo['status']) => LOGIN_LABEL[s];
export const loginTone = (s: LoginInfo['status']) => LOGIN_TONE[s];
