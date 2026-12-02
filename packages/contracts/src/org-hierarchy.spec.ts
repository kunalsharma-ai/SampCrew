import { describe, expect, it } from 'vitest';
import { ADMIN_AREAS, ADMIN_SWITCHES } from './admin-centre';
import { BASIC_SECTION_KEYS, sectionForPath } from './workspace-sections';
import { depthOf, nodeKindFor, normaliseRoleTags, orgNodeInput, roleKindOf, roleTagsInput, suggestRoleTag, wouldCycle, HIERARCHY_SWITCH } from './org-hierarchy';
import { workspacePermissionItems } from './workspace-permissions';

describe('Organization Hierarchy and role tags contracts', () => {
  it('reads the role from a designation and suggests a tag with the department', () => {
    expect(roleKindOf('CEO & Founder')).toBe('founder');
    expect(roleKindOf('Chief Technology Officer')).toBe('ceo');
    expect(roleKindOf('Director of IT')).toBe('director');
    expect(roleKindOf('HR Manager')).toBe('hr_manager');
    expect(roleKindOf('Sales Manager')).toBe('manager');
    expect(roleKindOf('Team Lead')).toBe('lead');
    expect(roleKindOf('Receptionist')).toBeNull();
    expect(suggestRoleTag('Manager', 'Sales')).toEqual({ label: 'Sales Manager', kind: 'manager' });
    expect(suggestRoleTag('Director', 'IT')).toEqual({ label: 'Director of IT', kind: 'director' });
    expect(suggestRoleTag('IT Manager', 'IT')).toEqual({ label: 'IT Manager', kind: 'manager' });
    expect(suggestRoleTag(null, 'IT')).toBeNull();
  });

  it('keeps at most three distinct tags, most senior first, and drops bad stored values', () => {
    expect(roleTagsInput.safeParse({ tags: [{ label: 'A', kind: 'manager' }, { label: 'a', kind: 'lead' }] }).success).toBe(false);
    expect(roleTagsInput.safeParse({ tags: Array.from({ length: 4 }, (_, i) => ({ label: `T${i}`, kind: 'member' })) }).success).toBe(false);
    expect(normaliseRoleTags([{ label: 'Team Lead', kind: 'lead' }, { label: 'Founder', kind: 'founder' }, { label: '', kind: 'x' }, 'junk']).map((t) => t.label)).toEqual(['Founder', 'Team Lead']);
    expect(normaliseRoleTags(null)).toEqual([]);
  });

  it('a box names someone or something, and never sits under its own branch', () => {
    expect(orgNodeInput.safeParse({ parentId: null, kind: 'employee' }).success).toBe(false);
    expect(orgNodeInput.safeParse({ parentId: null, kind: 'department' }).success).toBe(false);
    expect(orgNodeInput.safeParse({ parentId: null, kind: 'founder', name: 'Manish Arora', title: 'CEO & Founder' }).success).toBe(true);
    const tree = [{ id: 'a', parentId: null }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'b' }];
    expect(wouldCycle(tree, 'a', 'c')).toBe(true);
    expect(wouldCycle(tree, 'c', 'a')).toBe(false);
    expect(depthOf(tree, 'c')).toBe(3);
    expect(nodeKindFor('Director of IT', false)).toBe('director');
    expect(nodeKindFor(null, true)).toBe('manager');
    expect(nodeKindFor(null, false)).toBe('employee');
  });

  it('everyone sees the page; the Super Workspace hands building it over with a switch that starts off', () => {
    expect(BASIC_SECTION_KEYS).toContain('hierarchy');
    expect(sectionForPath('/organization-hierarchy')?.key).toBe('hierarchy');
    expect(ADMIN_SWITCHES.hierarchy).toBe(HIERARCHY_SWITCH);
    expect(workspacePermissionItems('hr').find((i) => i.key === HIERARCHY_SWITCH)?.default).toBe(false);
    expect(ADMIN_AREAS.find((a) => a.key === 'hierarchy')?.hrSwitch).toBe(HIERARCHY_SWITCH);
  });
});
