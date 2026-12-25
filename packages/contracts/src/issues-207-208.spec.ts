import { describe, expect, it } from 'vitest';
import { resolveEmployeeForm, updateEmployeeInput } from './index';

describe('issue #208: only the first name is mandatory', () => {
  it('Edit details accepts no last name (null or empty) but never an empty first name', () => {
    expect(updateEmployeeInput.safeParse({ firstName: 'Madhu', lastName: null }).success).toBe(true);
    expect(updateEmployeeInput.safeParse({ firstName: 'Madhu', lastName: '' }).success).toBe(true);
    expect(updateEmployeeInput.safeParse({ firstName: '  ', lastName: 'Rao' }).success).toBe(false);
  });

  it('Add Employee does not ask for the last name unless the Super Workspace makes it required', () => {
    expect(resolveEmployeeForm({ fields: {} }).find((f) => f.key === 'lastName')?.required).toBe(false);
    const made = resolveEmployeeForm({ fields: { lastName: { visible: true, required: true } } } as never);
    expect(made.find((f) => f.key === 'lastName')?.required).toBe(true);
  });
});
