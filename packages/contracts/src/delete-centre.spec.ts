import { describe, expect, it } from 'vitest';
import { bulkDeleteInput, clearEmployeeFieldsInput, EMPLOYEE_CLEARABLE_FIELDS } from './delete-centre';
import { deleteActionFor, RECORD_DELETE_KINDS, WORKSPACE_DELETE_ACTIONS } from './delete-permissions';

describe('Delete centre contracts', () => {
  it('a bulk delete takes the delete area of the kind it names', () => {
    expect(deleteActionFor(WORKSPACE_DELETE_ACTIONS, '/api/v1/delete-centre/delete', 'POST', { kind: 'department', ids: ['x'] })).toMatchObject({ area: 'organization', kind: 'department', bulk: true });
    expect(deleteActionFor(WORKSPACE_DELETE_ACTIONS, 'delete-centre/delete', 'POST', { kind: 'learning-module', all: true })).toMatchObject({ area: 'learning' });
    expect(deleteActionFor(WORKSPACE_DELETE_ACTIONS, 'delete-centre/employee-fields/clear', 'POST', {})).toMatchObject({ area: 'people', fields: true });
  });

  it('hierarchy boxes, form fields, request types and Recently deleted need the password', () => {
    for (const path of ['org-hierarchy/nodes/x', 'forms/goal/fields/title', 'requests/types/wfh', 'deleted/x']) expect(deleteActionFor(WORKSPACE_DELETE_ACTIONS, path, 'DELETE'), path).toBeTruthy();
  });

  it('every record kind has a delete route, and learning modules and hierarchy boxes are among them', () => {
    const kinds = RECORD_DELETE_KINDS.map((k) => k.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const k of ['learning-module', 'hierarchy-node', 'department', 'custom-field', 'employee-document', 'announcement', 'asset']) expect(kinds).toContain(k);
    for (const k of kinds) expect(deleteActionFor(WORKSPACE_DELETE_ACTIONS, `records/${k}/x`, 'DELETE')?.kind).toBe(k);
  });

  it('bulk input takes ticked ids or all, never both or neither', () => {
    expect(bulkDeleteInput.safeParse({ kind: 'department', ids: ['a'] }).success).toBe(true);
    expect(bulkDeleteInput.safeParse({ kind: 'department', all: true }).success).toBe(true);
    expect(bulkDeleteInput.safeParse({ kind: 'department' }).success).toBe(false);
    expect(bulkDeleteInput.safeParse({ kind: 'department', ids: ['a'], all: true }).success).toBe(false);
    expect(clearEmployeeFieldsInput.safeParse({ fields: ['phone'], all: true }).success).toBe(true);
  });

  it('the fields SampCrew needs are never clearable', () => {
    const cols = EMPLOYEE_CLEARABLE_FIELDS.flatMap((f) => f.columns);
    for (const c of ['first_name', 'last_name', 'employee_code', 'date_of_joining', 'current_legal_entity_id', 'status', 'membership_id', 'hr_workspace_id']) expect(cols).not.toContain(c);
  });
});
