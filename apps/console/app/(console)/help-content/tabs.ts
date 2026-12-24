/**
 * The Help content manager's tabs. Kept out of manager.tsx ('use client'): a server page that imports a plain value
 * from a client module gets a client reference, not the array, so MANAGER_TABS.includes failed and the page crashed.
 */
export const MANAGER_TABS = ['articles', 'categories', 'queries', 'notices', 'walkthroughs', 'companies', 'feedback', 'settings', 'insights', 'analytics'] as const;
export type ManagerTab = (typeof MANAGER_TABS)[number];
