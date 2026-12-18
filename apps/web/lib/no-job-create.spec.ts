import { describe, expect, it } from 'vitest';
import { quickActions, workflowActions } from './nav';
import type { Me } from './types';

/** Issues #177 / #184: no action anywhere in the search or Create menu creates a job, whatever the permissions. */
describe('job creation entry points', () => {
  const me = {
    permissions: new Proxy({}, { get: () => 'all' }),
    features: ['recruitment', 'staffing_bids', 'data_import', 'leave', 'performance', 'expenses', 'helpdesk'],
    levels: { super: true },
  } as unknown as Me;

  it('the command palette and Create menu have no "Create job requisition"', () => {
    const all = [...quickActions(me), ...workflowActions(me)];
    expect(all.length).toBeGreaterThan(0);
    for (const a of all) {
      expect(a.href, a.label).not.toMatch(/create=requisition/);
      expect(a.label, a.href).not.toMatch(/job requisition|create job|new job|post job/i);
    }
  });
});
