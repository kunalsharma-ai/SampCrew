import { describe, expect, it } from 'vitest';
import { BASIC_SECTION_KEYS, effectiveSections, EMPLOYEE_SECTION_KEYS, employeeDefaults, hrefsOffFor, partsOffFor, personSectionsInput, sectionForPath, workspaceFieldRules } from './workspace-sections';
import { removedSectionsFor } from './page-access';

describe('Employee Workspace sections', () => {
  it('the SampCrew basics are every section, and basics never leave a custom set', () => {
    expect(employeeDefaults(null)).toEqual([...EMPLOYEE_SECTION_KEYS]);
    expect(employeeDefaults(['payslips'])).toEqual(EMPLOYEE_SECTION_KEYS.filter((k) => BASIC_SECTION_KEYS.includes(k) || k === 'payslips'));
  });
  it('added and removed apply on top of the predefined set; basics cannot be removed', () => {
    const on = effectiveSections(['dashboard', 'payslips'], ['expenses'], ['payslips', 'dashboard']);
    expect(on).toEqual(['dashboard', 'expenses']);
  });
  it('sections that are off take their pages away, shared pages stay', () => {
    const all = employeeDefaults(null);
    expect(partsOffFor(all)).toEqual([]);
    expect(partsOffFor(all.filter((k) => k !== 'payslips'))).toEqual(['payroll.payslips']);
    expect(hrefsOffFor(all.filter((k) => k !== 'documents'))).toEqual(['/documents']);
  });
  it('finds the section of a page and refuses removing a basic', () => {
    expect(sectionForPath('/leave/apply')?.key).toBe('leave');
    expect(sectionForPath('/requests/approvals')?.key).toBe('approvals');
    expect(personSectionsInput.safeParse({ add: [], remove: ['dashboard'], version: 0 }).success).toBe(false);
  });
  it('page access choices map to sections, and HR Workspace field rules win over the company form', () => {
    expect(removedSectionsFor(['leave'])).toContain('payslips');
    expect(removedSectionsFor(['leave'])).not.toContain('leave');
    expect(workspaceFieldRules({ phone: 'optional', firstName: 'required' }, { phone: 'required', firstName: 'hidden' })).toEqual({ phone: 'required', firstName: 'required' });
  });
});
