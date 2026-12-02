import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = Record<string, any>;

/**
 * Organization Hierarchy, role tags and job details on the profile (Kunal, 1 December 2026).
 *
 * - Everyone sees the company tree; the Super Workspace builds it (founder, CEO, directors, departments, managers and
 *   employees), and an HR Workspace changes it only once the Super Workspace hands it over.
 * - Role tags ("Sales Manager", "Director of IT") show next to a person's name: in the employee list, on the record, on
 *   the profile, and as the reporting manager or HR manager of someone else.
 * - The Super Workspace and HR change job and reporting details (reporting manager, HR manager...) from the profile.
 */
describe('Organization Hierarchy and role tags', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  let hr: string;
  let central: string;
  let hrWsId: string;
  let centralMember: { membershipId: string };
  const people: Record<string, { email: string; membershipId: string; employeeId?: string; token?: string }> = {};
  const ok = (res: { status: number; body: unknown }, status = 200): Any => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Any;
  };
  const refused = (res: { status: number; body: unknown }) => expect([400, 403, 422], JSON.stringify(res.body)).toContain(res.status);

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const h = await addMember(pool, t, { name: 'Hema HR' });
    hrWsId = ok(await api(app, owner).post('/hr-workspaces').send({ name: 'Noida', code: 'NOI', kind: 'branch', features: ['core_hr', 'leave'], adminMembershipIds: [h.membershipId] }), 201).id;
    hr = (await login(app, h.email)).accessToken;
    const c = await addMember(pool, t, { name: 'Chitra Central', roles: ['hr_admin'] });
    central = (await login(app, c.email)).accessToken;
    centralMember = c;
    const hire = async (who: string, first: string, last: string, extra: Record<string, unknown> = {}) => {
      people[who] = await addMember(pool, t, { name: `${first} ${last}` });
      const e = ok(await api(app, owner).post('/employees').send({
        legalEntityId: t.legalEntityId, firstName: first, lastName: last, dateOfJoining: '2024-01-01', probationMonths: 0,
        membershipId: people[who]!.membershipId, onboardingTemplateId: null, ...extra,
      }), 201).employee;
      people[who]!.employeeId = e.id;
      people[who]!.token = (await login(app, people[who]!.email)).accessToken;
    };
    await hire('dir', 'Devashish', 'Roy');
    await hire('mgr', 'Om Prakash', 'Tiwari', { managerEmployeeId: people.dir!.employeeId });
    await hire('emp', 'Kabir', 'Mehta', { managerEmployeeId: people.mgr!.employeeId });
    await hire('hrm', 'Neha', 'Kapoor');
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('everyone sees the hierarchy, only the Super Workspace changes it', async () => {
    const empty = ok(await api(app, people.emp!.token!).get('/org-hierarchy'));
    expect(empty).toMatchObject({ title: 'Organization Hierarchy', nodes: [], canEdit: false });
    expect(ok(await api(app, owner).get('/org-hierarchy')).canEdit).toBe(true);
    refused(await api(app, people.emp!.token!).post('/org-hierarchy/nodes').send({ parentId: null, kind: 'founder', name: 'Someone' }));
    refused(await api(app, hr).post('/org-hierarchy/nodes').send({ parentId: null, kind: 'founder', name: 'Someone' }));
    refused(await api(app, people.emp!.token!).get('/org-hierarchy/candidates'));
  });

  it('the Super Workspace builds founder, director, department, manager and employees', async () => {
    const ceo = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: null, kind: 'founder', name: 'Manish Arora', title: 'CEO & Founder' }), 201).id;
    const dir = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: ceo, kind: 'director', employeeId: people.dir!.employeeId, title: 'Director of IT' }), 201).id;
    const it_ = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: dir, kind: 'department', name: 'IT', tone: 'emerald' }), 201).id;
    const mgr = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: it_, kind: 'manager', employeeId: people.mgr!.employeeId, title: 'IT Manager' }), 201).id;
    ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: mgr, kind: 'employee', employeeId: people.emp!.employeeId }), 201);
    // A person box needs a person, a department box a name.
    refused(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: mgr, kind: 'employee' }));
    refused(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: mgr, kind: 'department' }));
    ok(await api(app, owner).put('/org-hierarchy/settings').send({ title: 'Acme Organization Hierarchy', tagline: 'How Acme works' }));

    const chart = ok(await api(app, people.emp!.token!).get('/org-hierarchy'));
    expect(chart.title).toBe('Acme Organization Hierarchy');
    expect(chart.stats).toEqual({ people: 4, departments: 1, leaders: 2, managers: 1 });
    const byId = new Map<string, Any>(chart.nodes.map((n: Any) => [n.id, n]));
    expect(byId.get(ceo)).toMatchObject({ name: 'Manish Arora', title: 'CEO & Founder', parentId: null, descendants: 4, tone: 'gold' });
    expect(byId.get(dir)).toMatchObject({ name: 'Devashish Roy', title: 'Director of IT', parentId: ceo });
    expect(byId.get(it_)).toMatchObject({ name: 'IT', kind: 'department', descendants: 2 });
    expect(byId.get(mgr)!.person).toMatchObject({ name: 'Om Prakash Tiwari' });
    // The employee finds themselves on the tree.
    expect(byId.get(chart.myNodeId)!.employeeId).toBe(people.emp!.employeeId);
    expect(chart.updatedBy).toBeTruthy();
  });

  it('moves keep the tree a tree, and removing a box moves its people up', async () => {
    const nodes = ok(await api(app, owner).get('/org-hierarchy')).nodes as Any[];
    const find = (name: string) => nodes.find((n) => n.name === name)!;
    // A box cannot go under its own branch.
    refused(await api(app, owner).put(`/org-hierarchy/nodes/${find('Manish Arora').id}/move`).send({ parentId: find('Kabir Mehta').id, position: 0 }));
    // Move the IT manager straight under the director, then remove the IT department box: nothing under it is lost.
    ok(await api(app, owner).put(`/org-hierarchy/nodes/${find('Om Prakash Tiwari').id}/move`).send({ parentId: find('Devashish Roy').id, position: 0 }));
    const it_ = find('IT');
    const sub = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: it_.id, kind: 'lead', name: 'Typed Lead' }), 201).id;
    expect(ok(await api(app, owner).delete(`/org-hierarchy/nodes/${it_.id}`)).removed).toBe(1);
    const after = ok(await api(app, owner).get('/org-hierarchy')).nodes as Any[];
    expect(after.find((n) => n.id === sub)!.parentId).toBe(find('Devashish Roy').id);
    expect(after.find((n) => n.name === 'Om Prakash Tiwari')!.parentId).toBe(find('Devashish Roy').id);
    // branch=1 removes the whole branch.
    const temp = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: sub, kind: 'employee', name: 'Temp Person' }), 201).id;
    expect(ok(await api(app, owner).delete(`/org-hierarchy/nodes/${sub}?branch=1`)).removed).toBe(2);
    const left = ok(await api(app, owner).get('/org-hierarchy')).nodes as Any[];
    expect(left.some((n) => n.id === temp || n.id === sub)).toBe(false);
  });

  it('an HR Workspace changes the hierarchy only while the Super Workspace hands it over', async () => {
    const box = { parentId: null, kind: 'director', name: 'Sales Director' };
    refused(await api(app, hr).post('/org-hierarchy/nodes').send(box));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: hrWsId, on: true }));
    expect(ok(await api(app, hr).get('/org-hierarchy')).canEdit).toBe(true);
    const id = ok(await api(app, hr).post('/org-hierarchy/nodes').send(box), 201).id;
    ok(await api(app, hr).put(`/org-hierarchy/nodes/${id}`).send({ ...box, title: 'Director of Sales' }));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: hrWsId, on: false }));
    refused(await api(app, hr).delete(`/org-hierarchy/nodes/${id}`));
    ok(await api(app, owner).delete(`/org-hierarchy/nodes/${id}`));
  });

  it('role tags show next to the name everywhere, and the person is told', async () => {
    const tags = { tags: [{ label: 'IT Manager', kind: 'manager' }, { label: 'Team Lead', kind: 'lead' }] };
    refused(await api(app, people.emp!.token!).put(`/org-hierarchy/role-tags/${people.mgr!.employeeId}`).send(tags));
    refused(await api(app, owner).put(`/org-hierarchy/role-tags/${people.mgr!.employeeId}`).send({ tags: [...tags.tags, { label: 'A', kind: 'member' }, { label: 'B', kind: 'member' }] }));
    refused(await api(app, owner).put(`/org-hierarchy/role-tags/${people.mgr!.employeeId}`).send({ tags: [{ label: 'X', kind: 'manager' }, { label: 'x', kind: 'lead' }] }));
    expect(ok(await api(app, owner).put(`/org-hierarchy/role-tags/${people.mgr!.employeeId}`).send(tags)).roleTags.map((x: Any) => x.label)).toEqual(['IT Manager', 'Team Lead']);
    ok(await api(app, owner).put(`/org-hierarchy/role-tags/${people.dir!.employeeId}`).send({ tags: [{ label: 'Director of IT', kind: 'director' }] }));
    ok(await api(app, owner).put(`/org-hierarchy/role-tags/${people.hrm!.employeeId}`).send({ tags: [{ label: 'HR Manager', kind: 'hr_manager' }] }));

    // On the record, in the list, as someone's manager.
    expect(ok(await api(app, owner).get(`/employees/${people.mgr!.employeeId}`)).roleTags).toEqual([{ label: 'IT Manager', kind: 'manager' }, { label: 'Team Lead', kind: 'lead' }]);
    const list = ok(await api(app, owner).get('/employees?limit=50')).items as Any[];
    // Devashish has someone reporting to him, so SampCrew adds Reporting Manager after the tag he was given.
    expect(list.find((e) => e.id === people.dir!.employeeId)!.roleTags).toEqual([{ label: 'Director of IT', kind: 'director' }, { label: 'Reporting Manager', kind: 'manager', auto: 'reporting_manager' }]);
    expect(list.find((e) => e.id === people.emp!.employeeId)!.managerRoleTags[0].label).toBe('IT Manager');
    // On the hierarchy and on the employee's own profile.
    const chart = ok(await api(app, people.emp!.token!).get('/org-hierarchy'));
    expect(chart.nodes.find((n: Any) => n.employeeId === people.mgr!.employeeId).person.roleTags[0].label).toBe('IT Manager');
    const mine = ok(await api(app, people.emp!.token!).get('/profile/me'));
    expect(mine.professional.managerRoleTags[0].label).toBe('IT Manager');
    expect(mine.can.editTags).toBe(false);
    // The tagged person hears about it.
    const notes = ok(await api(app, people.mgr!.token!).get('/notifications?limit=20'));
    expect(JSON.stringify(notes)).toMatch(/IT Manager/);
    // Handed over, an HR Workspace tags people too.
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: 'central', on: true }));
    // ... from the Super Workspace's list of leadership designations only.
    refused(await api(app, central).put(`/org-hierarchy/role-tags/${people.emp!.employeeId}`).send({ tags: [{ label: 'Software Engineer', kind: 'specialist' }] }));
    ok(await api(app, central).put(`/org-hierarchy/role-tags/${people.emp!.employeeId}`).send({ tags: [{ label: 'Team Leader', kind: 'lead' }] }));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: 'central', on: false }));
    refused(await api(app, central).put(`/org-hierarchy/role-tags/${people.emp!.employeeId}`).send({ tags: [] }));
  });

  it('leadership tags come from one place: the Super Workspace list, the hierarchy, no self-tagging, with history', async () => {
    // Everyone reads the one central list of tagged people.
    const dirOf = async (token: string) => ok(await api(app, token).get('/org-hierarchy/role-tags'));
    const d0 = await dirOf(people.emp!.token!);
    const person = (d: Any, id: string) => d.people.find((p: Any) => p.employeeId === id);
    expect(person(d0, people.dir!.employeeId!).tags.map((x: Any) => x.label)).toEqual(['Director of IT', 'Reporting Manager']);
    expect(person(d0, people.dir!.employeeId!)).toMatchObject({ name: 'Devashish Roy', nameUnique: true, membershipId: people.dir!.membershipId });
    // Om Prakash was given "IT Manager", which already says manager: no automatic Reporting Manager next to it.
    expect(person(d0, people.mgr!.employeeId!).tags.map((x: Any) => x.label)).toEqual(['IT Manager', 'Team Lead']);

    // The list of designations: everyone signed in may read it, only the Super Workspace changes it.
    const setup = ok(await api(app, owner).get('/org-hierarchy/role-tags/setup'));
    expect(setup.canConfigure).toBe(true);
    expect(setup.catalogue.map((c: Any) => c.label)).toContain('IT Head');
    expect(ok(await api(app, people.emp!.token!).get('/org-hierarchy/role-tags/setup'))).toMatchObject({ canConfigure: false, canAssign: false });
    const items = [...setup.catalogue, { label: 'Project Management Head', kind: 'head' }, { label: 'Plant Head', kind: 'head', description: 'Runs a plant' }]
      .filter((c: Any, i: number, a: Any[]) => a.findIndex((x) => x.label === c.label) === i);
    refused(await api(app, central).put('/org-hierarchy/role-tags/catalogue').send({ items }));
    refused(await api(app, owner).put('/org-hierarchy/role-tags/catalogue').send({ items: [{ label: 'Head', kind: 'head' }, { label: 'head', kind: 'head' }] }));
    expect(ok(await api(app, owner).put('/org-hierarchy/role-tags/catalogue').send({ items })).catalogue.map((c: Any) => c.label)).toContain('Plant Head');

    // An HR Workspace given the hierarchy tags others from the list, never itself.
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: 'central', on: true }));
    const self = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Chitra', lastName: 'Central', dateOfJoining: '2024-01-01', probationMonths: 0, membershipId: centralMember.membershipId, onboardingTemplateId: null }), 201).employee;
    refused(await api(app, central).put(`/org-hierarchy/role-tags/${self.id}`).send({ tags: [{ label: 'HR Head', kind: 'hr_manager' }] }));
    ok(await api(app, central).put(`/org-hierarchy/role-tags/${people.hrm!.employeeId}`).send({ tags: [{ label: 'Plant Head', kind: 'head' }] }));
    // The Super Workspace may also type a designation that is not on the list, and may tag itself.
    ok(await api(app, owner).put(`/org-hierarchy/role-tags/${self.id}`).send({ tags: [{ label: 'People Partner', kind: 'hr_manager' }] }));
    ok(await api(app, owner).put('/admin-centre/hand-over').send({ area: 'hierarchy', groupId: 'central', on: false }));

    // Automatic tags follow the records: Neha becomes Kabir's HR manager, so she is an HR Manager everywhere at once.
    ok(await api(app, owner).put(`/profile/${people.emp!.employeeId}/professional`).send({ hrManagerEmployeeId: people.hrm!.employeeId }));
    expect(person(await dirOf(people.emp!.token!), people.hrm!.employeeId!).tags.map((x: Any) => x.label)).toEqual(['Plant Head', 'HR Manager']);
    const kabir = ok(await api(app, people.emp!.token!).get('/profile/me'));
    expect(kabir.professional.hrManagerRoleTags.map((x: Any) => x.label)).toEqual(['Plant Head', 'HR Manager']);
    // The Super Workspace switches an automatic tag off; it goes from every screen.
    refused(await api(app, central).put('/org-hierarchy/role-tags/settings').send({ reportingManager: false, departmentHead: true, hrManager: true, hrCatalogueOnly: true }));
    ok(await api(app, owner).put('/org-hierarchy/role-tags/settings').send({ reportingManager: false, departmentHead: true, hrManager: true, hrCatalogueOnly: true }));
    expect(person(await dirOf(people.emp!.token!), people.dir!.employeeId!).tags.map((x: Any) => x.label)).toEqual(['Director of IT']);
    ok(await api(app, owner).put('/org-hierarchy/role-tags/settings').send({ reportingManager: true, departmentHead: true, hrManager: true, hrCatalogueOnly: true }));
    ok(await api(app, owner).put(`/profile/${people.emp!.employeeId}/professional`).send({ hrManagerEmployeeId: null }));

    // Who changed whose tags, and when.
    const history = ok(await api(app, owner).get(`/org-hierarchy/role-tags/${people.hrm!.employeeId}/history`)) as Any[];
    expect(history[0]).toMatchObject({ from: ['HR Manager'], to: ['Plant Head'] });
    expect(history[0].by).toBeTruthy();
    refused(await api(app, people.emp!.token!).get(`/org-hierarchy/role-tags/${people.hrm!.employeeId}/history`));
  });

  it('job and reporting details change straight from the profile', async () => {
    const id = people.emp!.employeeId!;
    // The person never changes their own job details.
    refused(await api(app, people.emp!.token!).put(`/profile/${id}/professional`).send({ managerEmployeeId: people.dir!.employeeId }));
    const p0 = ok(await api(app, owner).get(`/profile/${id}`));
    expect(p0.can).toMatchObject({ editJob: true, editContact: true, editTags: true });
    // The Super Workspace changes the reporting manager, the HR manager and the work email in one save.
    const r = ok(await api(app, owner).put(`/profile/${id}/professional`).send({ managerEmployeeId: people.dir!.employeeId, hrManagerEmployeeId: people.hrm!.employeeId, workEmail: 'kabir.mehta@acme.example' }));
    expect(r.updated.sort()).toEqual(['hrManagerEmployeeId', 'managerEmployeeId', 'workEmail']);
    const p1 = ok(await api(app, people.emp!.token!).get('/profile/me'));
    expect(p1.professional).toMatchObject({ manager: 'Devashish Roy', hrManager: 'Neha Kapoor', workEmail: 'kabir.mehta@acme.example' });
    // Neha was tagged Plant Head; being someone's HR manager adds HR Manager by itself.
    expect(p1.professional.hrManagerRoleTags).toEqual([{ label: 'Plant Head', kind: 'head' }, { label: 'HR Manager', kind: 'hr_manager', auto: 'hr_manager' }]);
    // It is a job change in the history, not a silent edit.
    const history = ok(await api(app, owner).get(`/employees/${id}/history`));
    expect(JSON.stringify(history.events)).toMatch(/manager/);
    // Company HR changes it too; sending the same values again is "nothing changes".
    ok(await api(app, central).put(`/profile/${id}/professional`).send({ hrManagerEmployeeId: null, hrManagerName: 'Outside HR Partner' }));
    expect(ok(await api(app, owner).get(`/profile/${id}`)).professional.hrManager).toBe('Outside HR Partner');
    refused(await api(app, central).put(`/profile/${id}/professional`).send({ hrManagerName: 'Outside HR Partner' }));
    refused(await api(app, owner).put(`/profile/${id}/professional`).send({ managerEmployeeId: id }));
  });

  it('starts the hierarchy from reporting lines and departments', async () => {
    refused(await api(app, owner).post('/org-hierarchy/generate').send({ groupByDepartment: true }));
    const r = ok(await api(app, owner).post('/org-hierarchy/generate').send({ groupByDepartment: true, replace: true }), 201);
    expect(r.boxes).toBeGreaterThanOrEqual(4);
    const nodes = ok(await api(app, owner).get('/org-hierarchy')).nodes as Any[];
    const box = (employeeId: string) => nodes.find((n) => n.employeeId === employeeId)!;
    // Kabir now reports to Devashish (changed on the profile above); Om Prakash still reports to Devashish.
    expect(box(people.emp!.employeeId!).parentId).toBe(box(people.dir!.employeeId!).id);
    expect(box(people.mgr!.employeeId!).parentId).toBe(box(people.dir!.employeeId!).id);
    // Devashish was tagged Director of IT above: a special tag decides the box before the designation (2 December 2026).
    expect(box(people.dir!.employeeId!).kind).toBe('director');
    // Everyone on the company is on the tree exactly once.
    const ids = nodes.filter((n) => n.employeeId).map((n) => n.employeeId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of Object.values(people)) expect(ids).toContain(p.employeeId);

    // A founder added at the top heads the whole tree: the boxes at the top move under it, in their order.
    const tops = nodes.filter((n) => n.parentId === null).sort((a, b) => a.order - b.order).map((n) => n.id);
    const f = ok(await api(app, owner).post('/org-hierarchy/nodes').send({ parentId: null, kind: 'founder', name: 'Manish Arora', title: 'CEO & Founder', adoptTop: true }), 201);
    const after = ok(await api(app, owner).get('/org-hierarchy')).nodes as Any[];
    expect(after.filter((n) => n.parentId === null).map((n) => n.id)).toEqual([f.id]);
    expect(after.filter((n) => n.parentId === f.id).sort((a, b) => a.order - b.order).map((n) => n.id)).toEqual(tops);
  });
});
