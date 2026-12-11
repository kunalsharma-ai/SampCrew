import {
  BLOOD_GROUPS,
  CHOICE_ALIASES,
  createEmployeeInput,
  type CreateEmployeeInput,
  EMPLOYEE_IMPORT_FIELDS,
  employeeCodeInput,
  EMPLOYMENT_TYPES,
  GENDERS,
  type ImportField,
  LEAVE_FIELD_PREFIX,
  MARITAL_STATUSES,
  matchPersonByName,
  MONEY_TEXT,
  type PersonOption,
  SALARY_FIELD_PREFIX,
  salaryBreakupInput,
  type SalaryBreakupInput,
  type CompensationComponent,
  type CompensationSettingsInput,
  parseSheetDate,
  phoneError,
  sheetChoice,
  sheetList,
  AADHAAR,
  compensationTotals,
  MAX_CATALOGUE,
  MAX_ROLE_TAGS,
  normaliseRoleTags,
  PAN,
  PROFILE_SECTION_SCHEMAS,
  roleKindOf,
  type RoleTagCatalogueItem,
  dateOfBirthError,
  resolveEmployeeForm,
} from '@crew/contracts';
import type { AuthzService } from '../../../platform/authz/authz.service';
import { grantsFor } from '../../../platform/authz/policy';
import { requestContext } from '../../../platform/context/request-context';
import type { MongoService as DatabaseService, TenantTx } from '../../../platform/database/mongo.service';
import type { AssetsService } from '../../assets/assets.service';
import { compensationSettingsOf } from '../../employees/compensation.service';
import { EMPLOYEE_FIELDS } from '../../employees/employee-attrs';
import { displayName } from '../../employees/employee-view';
import { employeeFormOf } from '../../employees/employee-form';
import { isSuperWorkspace } from '../../communication/identity';
import { placeOnHierarchy } from '../../org-hierarchy/hierarchy-sync';
import { tagSetup } from '../../org-hierarchy/role-tags';
import type { EmployeesService } from '../../employees/employees.service';
import type { ProfileService } from '../../employees/profile.service';
import { freeListValue, listValue } from './lists';
import { matchAddress } from '../../geo/geo-data';
import { type Checked, type Doc, digits, type ImportAdapter, issue, lc, type ListNeed, type Lookups, type MappedRow, nameParts, phoneKey, sameInFile } from './types';

interface Person { id: string; code: string; label: string; status: string; visible: boolean; workEmail: string | null; personalEmail: string | null; phone: string | null }

interface EmployeeLookups extends Lookups {
  entities: Doc[];
  departments: Doc[];
  byCode: Map<string, Person>;
  byWorkEmail: Map<string, Person>;
  byPersonalEmail: Map<string, Person>;
  byPhone: Map<string, Person[]>;
  leaveTypes: Map<string, Doc>;
  /** Work locations by name (new ones typed in a file are added when the row is written). */
  locations: Doc[];
  mayChangeJob: boolean;
  maySetLeave: boolean;
  assets: Map<string, Doc>;
  /** Current job details of matched people, for updates. */
  jobs: Map<string, Doc>;
  /** Everyone working here, by legal and preferred name, for managers typed by name. */
  people: PersonOption[];
  /** The company's salary components and pay days, for salary columns. */
  salary: CompensationSettingsInput;
  /** The leadership designations (role tags) the Super Workspace keeps. */
  tagCatalogue: RoleTagCatalogueItem[];
  /** An HR Workspace gives only tags from the list (the Super Workspace's setting). */
  tagCatalogueOnly: boolean;
  /** The importer is the Super Workspace (may type a new tag; it joins the list). */
  isSuper: boolean;
  /** The Add Employee form's company email domains, when the Super Workspace enforces them. */
  emailDomains: string[] | null;
  /** The Add Employee fields a new person should have, with the names the Super Workspace gave them. */
  requiredFields: { key: string; label: string }[];
}

/**
 * The Add Employee form's fields as an import row has them: a new person imported without a field the form asks for
 * (because the Super Workspace made it required; the form's own defaults are not applied to imports) is flagged, and still imported.
 */
const FORM_TO_ROW: Record<string, readonly string[]> = {
  lastName: ['lastName'], preferredName: ['preferredName'], dateOfBirth: ['dateOfBirth'], gender: ['gender'], phone: ['phone'], officePhone: ['officePhone'],
  workEmail: ['workEmail'], personalEmail: ['personalEmail'], country: ['country'], state: ['state'], city: ['city'], postalCode: ['postalCode'], address: ['addressLine1'],
  designationId: ['designation'], employmentType: ['employmentType'], employeeCode: ['employeeCode'], grade: ['grade'], departmentId: ['department'],
  locationId: ['location'], managerEmployeeId: ['managerName', 'managerCode'], hrManager: ['hrManagerName'],
};

const today = () => new Date().toISOString().slice(0, 10);
const PLACEMENT = ['department', 'designation', 'location', 'managerCode', 'employmentType', 'grade'] as const;

export function employeeAdapter(deps: { db: DatabaseService; authz: AuthzService; employees: EmployeesService; profile: ProfileService; assets: AssetsService }): ImportAdapter<EmployeeLookups> {
  return {
    type: 'employees',
    indexFields: ['employeeCode', 'workEmail', 'personalEmail', 'phone', 'assetCodes', 'personName'],
    fields: () => EMPLOYEE_IMPORT_FIELDS,
    href: (id) => `/employees/${id}`,

    async load(tx: TenantTx, _options, base) {
      const s = await deps.authz.subject(tx);
      const visibleFilter = await deps.authz.filter('employees:read', EMPLOYEE_FIELDS, tx);
      const visible = new Set((await tx.collection('employees').find(visibleFilter, { projection: { _id: 1 } })).map((e) => e.id as string));
      const people = await tx.collection('employees').find({ erased_at: null }, { projection: { employee_code: 1, work_email: 1, personal_email: 1, phone: 1, status: 1, first_name: 1, last_name: 1, preferred_name: 1 } });
      const lk: EmployeeLookups = {
        ...base,
        entities: await tx.collection('legal_entities').find({ archived_at: null }),
        departments: await tx.collection('departments').find({}, { projection: { name: 1, code: 1, legal_entity_id: 1, archived_at: 1 } }),
        byCode: new Map(), byWorkEmail: new Map(), byPersonalEmail: new Map(), byPhone: new Map(),
        leaveTypes: new Map((await tx.collection('leave_types').find({ archived_at: null })).map((t) => [String(t.code).toUpperCase(), t])),
        locations: await tx.collection('locations').find({ archived_at: null }, { projection: { name: 1, code: 1, legal_entity_id: 1 } }),
        mayChangeJob: grantsFor(s, 'employees:lifecycle').length > 0,
        maySetLeave: grantsFor(s, 'leave:approve').length > 0,
        assets: new Map((await tx.collection('assets').find({ archived_at: null }, { projection: { asset_code: 1, status: 1, name: 1 } })).map((a) => [lc(a.asset_code), a])),
        jobs: new Map(),
        people: people.filter((e) => e.status !== 'exited').flatMap((e) => [...new Set([`${e.first_name} ${e.last_name ?? ''}`.trim(), displayName(e as never)])].map((name) => ({ id: e.id as string, name, code: (e.employee_code as string | null) ?? null, email: (e.work_email as string | null) ?? null }))),
        salary: await compensationSettingsOf(tx),
        ...(await (async () => { const t = await tagSetup(tx); return { tagCatalogue: t.catalogue, tagCatalogueOnly: t.settings.hrCatalogueOnly }; })()),
        isSuper: await isSuperWorkspace(tx, s.membershipId),
        emailDomains: await (async () => { const f = await employeeFormOf(tx); return f.enforceWorkEmailDomain && f.workEmailDomains.length ? f.workEmailDomains.map((d) => d.toLowerCase()) : null; })(),
        requiredFields: resolveEmployeeForm(await employeeFormOf(tx), { defaults: false }).filter((f) => f.required && f.visible && FORM_TO_ROW[f.key]).map((f) => ({ key: f.key, label: f.label })),
      };
      // Entities oldest first: the first one is the company's main legal entity.
      lk.entities.sort((a, b) => +new Date(a.created_at ?? 0) - +new Date(b.created_at ?? 0));
      for (const e of people) {
        const p: Person = {
          id: e.id, code: e.employee_code, label: `${e.first_name} ${e.last_name ?? ''}`.trim() + ` (${e.employee_code})`, status: e.status, visible: visible.has(e.id),
          workEmail: e.work_email ?? null, personalEmail: e.personal_email ?? null, phone: e.phone ?? null,
        };
        lk.byCode.set(lc(e.employee_code), p);
        if (e.status !== 'exited') {
          if (e.work_email) lk.byWorkEmail.set(lc(e.work_email), p);
          if (e.personal_email) lk.byPersonalEmail.set(lc(e.personal_email), p);
          if (digits(e.phone).length >= 7) lk.byPhone.set(phoneKey(e.phone), [...(lk.byPhone.get(phoneKey(e.phone)) ?? []), p]);
        }
      }
      const visibleIds = [...visible];
      for (let i = 0; i < visibleIds.length; i += 2000) {
        for (const e of await tx.collection('employees').find({ id: { $in: visibleIds.slice(i, i + 2000) } }, { projection: { current_department_id: 1, current_location_id: 1, current_designation_id: 1, current_manager_employee_id: 1, employment_type: 1, current_grade: 1, current_legal_entity_id: 1, date_of_joining: 1 } })) lk.jobs.set(e.id, e);
      }
      return lk;
    },

    check(r: MappedRow, lk, file, options): Checked {
      const v = r.values;
      const c: Checked = { issues: [], label: null, match: null, uniqueMatch: false, after: [], data: {} };
      const err = (f: string, m: string, s?: string) => c.issues.push(issue(r, f, 'error', m, s));
      const warn = (f: string, m: string, s?: string) => c.issues.push(issue(r, f, 'warning', m, s));
      const needs: ListNeed[] = [];
      const { first, last } = nameParts(v);
      const code = v.employeeCode ?? '';
      c.label = [first, last].filter(Boolean).join(' ') || code || null;
      if (!first) err(v.fullName !== undefined ? 'fullName' : 'firstName', 'Enter the name', 'Fill in the first name or full name');

      // The existing record this row is about, by the fields chosen, in order.
      const finders: Record<string, () => Person | undefined> = {
        employeeCode: () => (code ? lk.byCode.get(lc(code)) : undefined),
        workEmail: () => (v.workEmail ? lk.byWorkEmail.get(lc(v.workEmail)) : undefined),
        personalEmail: () => (v.personalEmail ? lk.byPersonalEmail.get(lc(v.personalEmail)) : undefined),
        phone: () => { const list = v.phone && digits(v.phone).length >= 7 ? lk.byPhone.get(phoneKey(v.phone)) : undefined; return list?.length === 1 ? list[0] : undefined; },
      };
      for (const by of options.matchBy) {
        const p = finders[by]?.();
        if (!p) continue;
        if (!p.visible) {
          if (by === 'employeeCode' || by === 'workEmail') err(by, `${v[by]} already belongs to someone you cannot see`, 'Use another value, or ask the Super Workspace');
          continue;
        }
        if (p.status === 'exited' && by !== 'employeeCode') continue;
        c.match = { recordId: p.id, label: p.label, by };
        c.uniqueMatch = by === 'employeeCode' || by === 'workEmail';
        break;
      }
      // Unique values that belong to someone else (not the matched person) can never be used.
      const owner = (p: Person | undefined) => p && p.id !== c.match?.recordId;
      if (code) {
        const bad = employeeCodeInput.safeParse(code);
        if (!bad.success) err('employeeCode', `${code}: ${bad.error.issues[0]?.message ?? 'not a valid employee ID'}`);
        const p = lk.byCode.get(lc(code));
        if (owner(p)) err('employeeCode', p!.visible ? `${code} is already ${p!.label}` : `${code} already belongs to someone you cannot see`, 'Use another employee ID, or match by employee ID to update them');
        const twin = sameInFile(file, 'employeeCode', lc(code), r.row);
        if (twin.length) err('employeeCode', `${code} is also on row ${twin[0]}`, 'Each employee ID can appear once');
      }
      // Values that cannot be used are left out with a warning, so the person is still imported (2 December 2026, Kunal:
      // "give me an option so I can go ahead"). Only a missing name or joining date, or an ID or work email that belongs
      // to someone else, stops a row.
      const drop = new Set<string>();
      for (const f of ['workEmail', 'personalEmail'] as const) {
        const e = v[f];
        if (!e) continue;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) { warn(f, `${e} is not an email address: left out`, 'Correct it on their profile'); drop.add(f); continue; }
        if (f === 'workEmail' && lk.emailDomains && !lk.emailDomains.includes(e.split('@')[1]!.toLowerCase())) {
          warn(f, `${e} is not on your company email domain (${lk.emailDomains.join(', ')}): left out`, 'Give them a company email on their profile'); drop.add(f); continue;
        }
        const twin = sameInFile(file, f, lc(e), r.row);
        if (twin.length) err(f, `${e} is also on row ${twin[0]}`);
        const p = f === 'workEmail' ? lk.byWorkEmail.get(lc(e)) : lk.byPersonalEmail.get(lc(e));
        if (f === 'workEmail' && owner(p)) err(f, p!.visible ? `${e} already belongs to ${p!.label}` : `${e} already belongs to someone you cannot see`);
        if (f === 'personalEmail' && owner(p) && p!.visible) warn(f, `${p!.label} has the same personal email`);
      }
      if (v.workEmail && v.personalEmail && !drop.has('workEmail') && lc(v.workEmail) === lc(v.personalEmail)) { warn('personalEmail', 'The personal email is the same as the work email: kept only as the work email'); drop.add('personalEmail'); }
      if (v.phone && digits(v.phone).length >= 7) {
        const same = (lk.byPhone.get(phoneKey(v.phone)) ?? []).filter((p) => p.id !== c.match?.recordId && p.visible);
        if (same.length) warn('phone', `${same[0]!.label} has the same phone number`);
      }

      const updating = !!c.match;
      const job = c.match ? lk.jobs.get(c.match.recordId) : undefined;

      // Legal entity, department, location, job title.
      // Work location: one in SampCrew, or a new one added when the row is written (never a reason to stop).
      const locText = (v.location ?? '').replace(/\s+/g, ' ').trim();
      const knownLoc = locText ? lk.locations.find((l) => lc(l.name) === lc(locText) || (l.code && lc(l.code) === lc(locText))) : undefined;
      // Legal entity: the one named, else their location's, else their current one, else the company's main one.
      let entity: Doc | undefined;
      const main = lk.entities[0];
      if (v.legalEntity) {
        entity = lk.entities.find((e) => lc(e.name) === lc(v.legalEntity) || lc(e.legal_name) === lc(v.legalEntity));
        if (!entity) {
          entity = (knownLoc && lk.entities.find((e) => e.id === knownLoc.legal_entity_id)) ?? (job && lk.entities.find((e) => e.id === job.current_legal_entity_id)) ?? main;
          warn('legalEntity', `No legal entity called ${v.legalEntity}: they are added to ${entity?.name ?? 'your company'}`, `Your legal entities: ${lk.entities.map((e) => e.name).join(', ')}`);
        }
      } else entity = (knownLoc && lk.entities.find((e) => e.id === knownLoc.legal_entity_id)) ?? (job && lk.entities.find((e) => e.id === job.current_legal_entity_id)) ?? main;
      if (knownLoc && entity && knownLoc.legal_entity_id && knownLoc.legal_entity_id !== entity.id) warn('location', `${knownLoc.name} belongs to another legal entity: kept anyway`);
      let newLocation: string | undefined;
      if (locText && !knownLoc) {
        newLocation = locText.slice(0, 120);
        warn('location', `${newLocation} is a new work location and will be added`, 'Add its address and attendance area later in Organization > Locations');
      }
      const dept = listValue(r, 'department', 'department', lk, c, needs);
      let deptOk = dept;
      if (dept && dept !== 'new' && entity) {
        const raw = lk.departments.find((d) => d.id === dept.id);
        if (raw?.legal_entity_id && raw.legal_entity_id !== entity.id) { warn('department', `${dept.label} belongs to another legal entity: left out`, 'Choose their department on their profile'); deptOk = null; }
      }
      const desText = (v.designation ?? '').replace(/\s+/g, ' ').trim();
      const des = desText ? (lk.lists.get('job_title') ?? []).find((d) => lc(d.label) === lc(desText)) : undefined;
      if (des?.disabled) warn('designation', `${des.label} is switched off in job titles: left out`, 'Switch it on in Settings > Master data, or use another title');
      else if (desText && !des) warn('designation', `${desText} is a new job title and will be added`);

      // Reporting manager: someone in SampCrew, or another row of this file.
      let managerEmployeeId: string | undefined;
      let managerRow: number | undefined;
      let managerFromCode = false;
      if (v.managerCode) {
        if (lc(v.managerCode) === lc(code)) warn('managerCode', 'Someone cannot report to themselves: left out');
        else {
          const m = lk.byCode.get(lc(v.managerCode));
          const inFile = file.get('employeeCode')?.get(lc(v.managerCode))?.[0];
          if (m && m.status === 'exited') warn('managerCode', `${v.managerCode} has left the organisation: left out`);
          else if (m) { managerEmployeeId = m.id; managerFromCode = true; }
          else if (inFile) { managerRow = inFile; c.after.push(inFile); managerFromCode = true; } else if (!v.managerName) warn('managerCode', `No employee with the ID ${v.managerCode}, in SampCrew or in this file: left out`, 'Add their manager to the file, or choose the manager on their profile later');
        }
      }

      // Reporting manager and HR manager typed by name (Add Employee redesign): linked when the name is someone's,
      // otherwise kept as written.
      const byName = (f: 'managerName' | 'hrManagerName'): { id?: string; name?: string; row?: number } => {
        const typed = (v[f] ?? '').replace(/\s+/g, ' ').trim();
        if (!typed) return {};
        if (lc(typed) === lc([first, last].filter(Boolean).join(' '))) { if (f === 'managerName') warn(f, 'Someone cannot report to themselves: left out'); return f === 'managerName' ? {} : { row: r.row }; }
        const m = matchPersonByName(typed, lk.people);
        if (m.person) return { id: m.person.id };
        if (new Set(m.ambiguous.map((p) => p.id)).size > 1) { warn(f, `More than one person is called ${typed}: the name is kept as written`, `To link the right person, write their employee ID after the name, such as ${m.ambiguous[0]!.name} (${m.ambiguous[0]!.code})`); return { name: typed }; }
        if (m.ambiguous.length) return { id: m.ambiguous[0]!.id };
        // Someone added by another row of this file: linked once that row is imported.
        const rows = (file.get('personName')?.get(lc(typed)) ?? []).filter((n) => n !== r.row);
        if (rows.length === 1) return { row: rows[0] };
        if (rows.length > 1) { warn(f, `More than one row of this file is called ${typed}: the name is kept as written`); return { name: typed }; }
        warn(f, `${typed} is not in SampCrew yet: the name is kept as written`, 'It is linked to their record when they are added later with the same name');
        return { name: typed };
      };
      let managerName: string | undefined;
      if (v.managerName) {
        if (managerFromCode) { /* the employee ID column wins */ }
        else {
          // An employee ID written in the manager column (older files) links like the ID column, in SampCrew or this file.
          const typed = v.managerName.trim();
          const codeOf = lc(/\(([^)]+)\)\s*$/.exec(typed)?.[1] ?? typed);
          const known = lk.byCode.get(codeOf);
          const inFile = file.get('employeeCode')?.get(codeOf)?.[0];
          if (codeOf === lc(code)) warn('managerName', 'Someone cannot report to themselves: left out');
          else if (known && known.status !== 'exited') managerEmployeeId = known.id;
          else if (!known && inFile) { managerRow = inFile; c.after.push(inFile); }
          else {
            const m = byName('managerName');
            if (m.id) managerEmployeeId = m.id;
            else if (m.row !== undefined) { managerRow = m.row; c.after.push(m.row); }
            managerName = m.name;
          }
        }
      }
      const hr = byName('hrManagerName');
      // Their own HR manager in the same file: linked once that row is imported (the row waits for it).
      let hrManagerRow: number | undefined;
      if (hr.row !== undefined && hr.row !== r.row) { hrManagerRow = hr.row; c.after.push(hr.row); }
      let probationMonths: number | undefined;
      if (v.probationMonths) {
        const n = Number(v.probationMonths.replace(/\s*months?$/i, ''));
        if (!Number.isInteger(n) || n < 0 || n > 24) warn('probationMonths', `${v.probationMonths} is not a number of months: 6 months are used`, 'Use a whole number from 0 to 24');
        else probationMonths = n;
      }

      // Dates and choices.
      const date = (f: string) => {
        if (!v[f]) return undefined;
        const d = parseSheetDate(v[f]!);
        // A joining date given but unreadable stops the row (a wrong date would be kept); another date is left out.
        // Issue #147: an empty joining date is fine, the person joins today.
        if (!d) (f === 'dateOfJoining' ? err : warn)(f, `${v[f]} is not a date${f === 'dateOfJoining' ? '' : ': left out'}`, 'Use 2021-04-05 or 05/04/2021 (day first)');
        return d ?? undefined;
      };
      // Issue #147: the date of joining is not needed to add someone; without one they join today.
      const dateOfJoining = date('dateOfJoining') ?? (updating ? undefined : today());
      let dateOfBirth = date('dateOfBirth');
      // A date of birth that cannot be right (after joining, or more than 100 years ago) is left out.
      if (dateOfBirth && dateOfJoining) {
        const bad = dateOfBirthError(dateOfBirth, dateOfJoining);
        if (bad) { warn('dateOfBirth', `${bad}: left out`); dateOfBirth = undefined; }
      }
      const confirmationDate = date('confirmationDate');
      const salaryFrom = date('salaryEffectiveFrom');
      if (dateOfJoining && dateOfJoining > today() && !updating) warn('dateOfJoining', 'The joining date is in the future: they are added as pre-boarding');
      if (updating && v.dateOfJoining && dateOfJoining && job && job.date_of_joining !== dateOfJoining) warn('dateOfJoining', `The joining date in SampCrew (${job.date_of_joining}) is kept`);
      const choice = <T extends string>(f: string, list: readonly T[]) => {
        if (!v[f]) return undefined;
        const hit = sheetChoice(v[f]!, list, (CHOICE_ALIASES[f] ?? {}) as Record<string, T>);
        if (!hit) warn(f, `${v[f]} is not a ${f === 'employmentType' ? 'type of employment' : f.replace(/([A-Z])/g, ' $1').toLowerCase()} SampCrew knows: ${f === 'employmentType' ? 'full time is used' : 'left out'}`, `Use one of: ${list.join(', ')}`);
        return hit ?? undefined;
      };
      const employmentType = choice('employmentType', EMPLOYMENT_TYPES);
      const gender = choice('gender', GENDERS);
      const maritalStatus = choice('maritalStatus', MARITAL_STATUSES);
      const bloodGroup = v.bloodGroup ? (BLOOD_GROUPS.find((b) => b.toLowerCase() === v.bloodGroup!.replace(/\s+/g, '').replace(/ve$/i, '').replace(/positive$/i, '+').replace(/negative$/i, '-').toLowerCase()) ?? undefined) : undefined;
      if (v.bloodGroup && !bloodGroup) warn('bloodGroup', `${v.bloodGroup} is not a blood group: left out`, `Use one of: ${BLOOD_GROUPS.join(', ')}`);
      // Phone numbers: one that cannot be used is left out with a warning.
      const phoneOk = (f: 'phone' | 'officePhone' | 'emergencyPhone') => {
        if (!v[f] || !entity) return;
        const bad = phoneError(v[f]!, entity.country_code ?? null);
        if (bad) { warn(f, `${bad}: left out`); drop.add(f); }
      };
      phoneOk('phone');
      phoneOk('officePhone');
      phoneOk('emergencyPhone');
      if (v.officePhone && v.phone && !drop.has('officePhone') && phoneKey(v.phone) === phoneKey(v.officePhone)) { warn('officePhone', 'The office number is the same as the personal number: kept once'); drop.add('officePhone'); }
      // HR Workspaces are a level of access, not a place: nobody is put in one (2 December 2026, Kunal).
      const hrWorkspaceId = undefined;
      void options;

      // Leave available today, per leave type (new people only).
      const openingLeaveBalances: { leaveTypeId: string; days: string }[] = [];
      for (const [f, val] of Object.entries(v)) {
        if (!f.startsWith(LEAVE_FIELD_PREFIX) || !val) continue;
        const t = lk.leaveTypes.get(f.slice(LEAVE_FIELD_PREFIX.length).toUpperCase());
        if (!t) continue;
        if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(val)) warn(f, `${val} is not a number of days: left out`, 'Use a number such as 12 or 7.5');
        else openingLeaveBalances.push({ leaveTypeId: t.id, days: val });
      }
      if (openingLeaveBalances.length && updating) warn(Object.keys(v).find((k) => k.startsWith(LEAVE_FIELD_PREFIX))!, 'Leave balances are set only for new people: adjust balances from Leave');
      if (openingLeaveBalances.length && !updating && !lk.maySetLeave) warn(Object.keys(v).find((k) => k.startsWith(LEAVE_FIELD_PREFIX))!, 'Leave balances are not imported: you cannot set leave balances');

      // Salary components, each a monthly amount (Add Employee redesign).
      let compensation: Doc | undefined;
      const payCols = Object.entries(v).filter(([f, val]) => f.startsWith(SALARY_FIELD_PREFIX) && val);
      if (payCols.length) {
        const lines: Doc[] = [];
        for (const [f, val] of payCols) {
          const comp = lk.salary.components.find((x: CompensationComponent) => x.key === f.slice(SALARY_FIELD_PREFIX.length));
          if (!comp) continue;
          const amount = val.replace(/[,\s₹$£€]/g, '').replace(/^(inr|rs\.?)/i, '');
          if (!MONEY_TEXT.test(amount)) { warn(f, `${val} is not an amount: left out`, 'Use a monthly amount such as 25000 or 25000.50'); continue; }
          if (Number(amount) > 0) lines.push({ key: comp.key, label: comp.label, kind: comp.kind, monthly: amount });
        }
        // Updating someone already in SampCrew (3 December 2026): the salary in the file corrects the one starting on
        // the same date (their current one when the file gives no date), or starts a new revision from its date.
        if (lines.length) {
          const parsed = salaryBreakupInput.safeParse({ currency: lk.salary.currency, lines, effectiveFrom: salaryFrom ?? dateOfJoining ?? today(), payDayFrom: lk.salary.payDayFrom, payDayTo: lk.salary.payDayTo });
          if (!parsed.success) warn(payCols[0]![0], `${parsed.error.issues[0]?.message ?? 'The salary breakup is not complete'}: the salary is left out`, 'Set it on their profile');
          else if (dateOfJoining && parsed.data.effectiveFrom < dateOfJoining) compensation = { ...parsed.data, effectiveFrom: dateOfJoining };
          else compensation = parsed.data;
          if (compensation && updating && !salaryFrom && !dateOfJoining) compensation = { ...compensation, fromCurrent: true };
          if (compensation) {
            const t = compensationTotals(compensation.lines as never);
            if (t.deductionsMonthly > t.grossMonthly) { warn(payCols[0]![0], 'Deductions are more than the gross salary: the salary is left out', 'Check the amounts, then set it on their profile'); compensation = undefined; }
          }
        }
      }

      // Assets they hold.
      const assetIds: string[] = [];
      for (const a of sheetList(v.assetCodes ?? '')) {
        const found = lk.assets.get(lc(a));
        if (!found) warn('assetCodes', `No asset ${a.toUpperCase()}: left out`);
        else if (found.status !== 'available') warn('assetCodes', `${a.toUpperCase()} is not available (it is ${String(found.status).replace(/_/g, ' ')}): left out`);
        else if (sameInFile(file, 'assetCodes', lc(a), r.row).length && sameInFile(file, 'assetCodes', lc(a), r.row)[0]! < r.row) warn('assetCodes', `${a.toUpperCase()} is also on row ${sameInFile(file, 'assetCodes', lc(a), r.row)[0]}: given to that row`);
        else assetIds.push(found.id);
      }
      if (assetIds.length && updating) warn('assetCodes', 'Assets are handed over only to new people: assign them from Assets');

      // Education and skills: any value is kept (issue #134); a value in master data takes its spelling there.
      const qual = freeListValue(r, 'highestQualification', 'education', lk, c, needs);
      const skills: string[] = [];
      for (const s of sheetList(v.skills ?? '')) {
        const hit = freeListValue(r, 'skills', 'skill', lk, c, needs, s);
        if (hit && !skills.some((x) => x.toLowerCase() === hit.toLowerCase())) skills.push(hit);
      }

      // Profile sections (merged with what the record already has).
      const profile: Doc = {};
      if (v.nationality || maritalStatus || bloodGroup) profile.personal = { ...(v.nationality ? { nationality: v.nationality } : {}), ...(maritalStatus ? { maritalStatus } : {}), ...(bloodGroup ? { bloodGroup } : {}) };
      const addr = { line1: v.addressLine1, line2: v.addressLine2, city: v.city, state: v.state, postalCode: v.postalCode, country: v.country };
      if (Object.values(addr).some(Boolean)) profile.address = { current: Object.fromEntries(Object.entries(addr).filter(([, x]) => x)) };
      if (v.emergencyName || v.emergencyPhone || v.emergencyRelationship) {
        const missing = [!v.emergencyName && 'name', !v.emergencyRelationship && 'relationship', !v.emergencyPhone && 'phone'].filter(Boolean);
        if (missing.length || drop.has('emergencyPhone')) warn(v.emergencyName ? (v.emergencyRelationship ? 'emergencyPhone' : 'emergencyRelationship') : 'emergencyName', `The emergency contact needs a ${missing.length ? missing.join(' and ') : 'valid phone'}: left out`);
        else profile.emergency = { contacts: [{ name: v.emergencyName, relationship: v.emergencyRelationship, phone: v.emergencyPhone, email: null }] };
      }
      if (qual) profile.education = { highestQualification: qual.slice(0, 120) };
      if (skills.length) profile.skills = { skills };
      if (v.addressLine1 && v.addressLine1.length > 200) { warn('addressLine1', 'The address is longer than 200 characters: the first 200 are kept'); profile.address.current.line1 = v.addressLine1.slice(0, 200); }
      if (v.postalCode && v.postalCode.length > 12) { warn('postalCode', 'The postal code is longer than 12 characters: left out'); delete profile.address.current.postalCode; }
      // Country, state, city and PIN code from the predefined list (10 December 2026): spellings are tidied ("Bombay" is
      // Mumbai, "Orissa" is Odisha), a missing state is filled from the city or PIN code, and what does not match is
      // left out with a warning. The import goes ahead either way.
      if (profile.address?.current) {
        const cur = profile.address.current as Doc;
        const m = matchAddress(cur, { countryAs: 'name', defaultCountry: entity?.country_code ?? null });
        for (const ch of m.changes) warn(ch.startsWith('City') ? 'city' : ch.startsWith('Country') ? 'country' : 'state', ch);
        const col: Record<string, string> = { country: 'country', state: 'state', city: 'city', postalCode: 'postalCode' };
        const bad = new Set(m.issues.map((i) => i.field));
        for (const i of m.issues) warn(col[i.field]!, `${i.message}: left out`, 'Choose it from the list on their profile');
        for (const k of ['country', 'state', 'city', 'postalCode'] as const) {
          // A state that is not the country's also drops the city and PIN code checked against it.
          if (bad.has(k) || (bad.has('country') && k !== 'country')) delete cur[k];
          else if (m.value[k]) cur[k] = m.value[k];
        }
        if (!Object.values(cur).some(Boolean)) delete profile.address;
      }

      // Identity numbers and bank details (stored encrypted), each left out with a warning when it cannot be used.
      const pan = (v.pan ?? '').replace(/\s+/g, '').toUpperCase();
      const aadhaar = (v.aadhaar ?? '').replace(/[\s-]+/g, '');
      if (pan && !PAN.test(pan)) warn('pan', `${v.pan} is not a PAN (it looks like ABCDE1234F): left out`);
      if (aadhaar && !AADHAAR.test(aadhaar)) warn('aadhaar', `${v.aadhaar} is not an Aadhaar number (12 digits): left out`);
      if ((pan && PAN.test(pan)) || (aadhaar && AADHAAR.test(aadhaar))) profile.identity = { ...(PAN.test(pan) ? { pan } : {}), ...(AADHAAR.test(aadhaar) ? { aadhaar } : {}) };
      const account = (v.bankAccountNumber ?? '').replace(/[\s-]+/g, '');
      const ifsc = (v.ifsc ?? '').replace(/\s+/g, '').toUpperCase();
      if (account || ifsc) {
        if (!account || !ifsc) warn(account ? 'ifsc' : 'bankAccountNumber', `The bank details need both the account number and the IFSC: left out`);
        else {
          const bank = { accountHolderName: (v.accountHolderName || [first, last].filter(Boolean).join(' ')).slice(0, 120), bankName: (v.bankName || ifsc.slice(0, 4)).slice(0, 120), accountNumber: account, ifsc, branchName: v.bankBranch || null, accountType: 'savings' };
          const ok = PROFILE_SECTION_SCHEMAS.bank.safeParse(bank);
          if (!ok.success) warn('bankAccountNumber', `${ok.error.issues[0]?.message ?? 'The bank details are not valid'}: left out`);
          else profile.bank = bank;
        }
      }

      // Special tags (Founder, CEO, Managing Director...): up to three, shown next to the name and in the hierarchy.
      const roleTags: { label: string; kind: string }[] = [];
      const newTags: string[] = [];
      for (const t of sheetList(v.roleTags ?? '')) {
        const label = t.replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!label || roleTags.some((x) => lc(x.label) === lc(label))) continue;
        if (roleTags.length >= MAX_ROLE_TAGS) { warn('roleTags', `Up to ${MAX_ROLE_TAGS} tags: ${label} is left out`); continue; }
        const listed = lk.tagCatalogue.find((x) => lc(x.label) === lc(label));
        if (listed) { roleTags.push({ label: listed.label, kind: listed.kind }); continue; }
        if (!lk.isSuper && lk.tagCatalogueOnly) { warn('roleTags', `${label} is not one of the tags your Super Workspace allows: left out`, `Use one of: ${lk.tagCatalogue.map((x) => x.label).join(', ')}`); continue; }
        roleTags.push({ label, kind: roleKindOf(label) ?? 'member' });
        newTags.push(label);
      }
      if (newTags.length) warn('roleTags', `${newTags.join(', ')} ${newTags.length === 1 ? 'is a new tag' : 'are new tags'} and will be added to your list of tags`);

      const placement: Doc = {
        departmentId: deptOk === 'new' ? 'new' : deptOk?.id,
        locationId: knownLoc?.id,
        newLocation,
        designationId: des && !des.disabled ? des.id : undefined,
        designationName: !des && desText ? desText : undefined,
        managerEmployeeId,
        managerRow,
        managerName,
        hrManagerEmployeeId: hr.id,
        hrManagerName: hr.name,
        hrManagerRow,
        employmentType,
        grade: v.grade || undefined,
      };
      c.data = { needs, profile, assetIds, placement, entityId: entity?.id, openingLeaveBalances: lk.maySetLeave ? openingLeaveBalances : [], compensation, probationMonths, roleTags, newTags, drop: [...drop] };

      if (updating) {
        const personal: Doc = {};
        if (first) personal.firstName = first;
        if (last) personal.lastName = last;
        if (v.preferredName) personal.preferredName = v.preferredName;
        if (v.workEmail && !drop.has('workEmail')) personal.workEmail = v.workEmail.toLowerCase();
        if (v.personalEmail && !drop.has('personalEmail')) personal.personalEmail = v.personalEmail.toLowerCase();
        if (v.phone && !drop.has('phone')) personal.phone = v.phone;
        if (v.officePhone && !drop.has('officePhone')) personal.officePhone = v.officePhone;
        if (hr.id) Object.assign(personal, { hrManagerEmployeeId: hr.id, hrManagerName: null });
        else if (hr.name) Object.assign(personal, { hrManagerName: hr.name, hrManagerEmployeeId: null });
        if (dateOfBirth) personal.dateOfBirth = dateOfBirth;
        if (gender) personal.gender = gender;
        c.data.personal = personal;
        const changes = job ? PLACEMENT.filter((f) => {
          if (!v[f]) return false;
          if (f === 'department') return placement.departmentId !== job.current_department_id;
          if (f === 'location') return placement.newLocation !== undefined || placement.locationId !== job.current_location_id;
          if (f === 'designation') return placement.designationName !== undefined || placement.designationId !== job.current_designation_id;
          if (f === 'managerCode') return (managerEmployeeId ?? managerRow) !== job.current_manager_employee_id;
          if (f === 'employmentType') return employmentType !== job.employment_type;
          return (v.grade ?? null) !== (job.current_grade ?? null);
        }) : [];
        if (changes.length && !lk.mayChangeJob) warn(changes[0]!, 'Job details are not changed: you cannot make job changes', 'Ask someone who can transfer or promote people');
        c.data.jobChanges = lk.mayChangeJob ? changes : [];
        return c;
      }

      // A new person: the fields Add Employee asks for are flagged when missing (they can be added later).
      for (const { key, label } of lk.requiredFields) {
        const cols = FORM_TO_ROW[key]!;
        const has = key === 'lastName' ? Boolean(last) : cols.some((f) => v[f] && !drop.has(f));
        if (!has) warn(cols[0]!, `Missing mandatory field: ${label}`, 'They are imported without it; add it on their profile later');
      }

      // A new person: the same checks as the hire form.
      if (!c.issues.some((i) => i.level === 'error')) {
        const probe = createEmployeeInput.safeParse(hireInput(c, r, first, last, { dateOfJoining, dateOfBirth, confirmationDate, gender, hrWorkspaceId, probeIds: true }));
        if (!probe.success) {
          for (const i of probe.error.issues) {
            const f = String(i.path[0] ?? 'row');
            if (f === 'minorConfirmed') { err('dateOfBirth', i.message, 'Add people who were under 18 when they joined from the hire form, where you confirm the paperwork'); continue; }
            const field = ({ designationName: 'designation', departmentId: 'department', locationId: 'location', managerEmployeeId: 'managerCode', openingLeaveBalances: 'leave', compensation: 'salaryEffectiveFrom', hrManagerEmployeeId: 'hrManagerName' } as Record<string, string>)[f] ?? f;
            err(field, i.message);
          }
        }
      }
      c.data.hire = { first, last, dateOfJoining, dateOfBirth, confirmationDate, gender, hrWorkspaceId };
      return c;
    },

    async write(c, r, action, lk, w, created) {
      const d = c.data;
      const added = await deps.db.tenant((tx) => w.ensureValues(tx, d.needs));
      const pick = (list: string, label: string | undefined) => (label ? added.get(`${list}:${label.toLowerCase()}`) : undefined);
      const placement = { ...d.placement } as Doc;
      if (placement.departmentId === 'new') placement.departmentId = pick('department', r.values.department)?.id;
      // Managers added by other rows of this file. When that row was not imported, the name is kept as written.
      if (placement.managerRow !== undefined) {
        placement.managerEmployeeId = created.get(placement.managerRow);
        if (!placement.managerEmployeeId) placement.managerName = (r.values.managerName || r.values.managerCode || '').trim() || undefined;
        delete placement.managerRow;
      }
      if (placement.hrManagerRow !== undefined) {
        const id = created.get(placement.hrManagerRow);
        if (id) { placement.hrManagerEmployeeId = id; delete placement.hrManagerName; } else placement.hrManagerName = (r.values.hrManagerName ?? '').trim() || undefined;
        delete placement.hrManagerRow;
      }
      // A work location typed in the file that SampCrew does not have yet: added now, once.
      if (placement.newLocation) {
        placement.locationId = await deps.db.tenant((tx) => locationFor(tx, placement.newLocation, d.entityId, lk));
        delete placement.newLocation;
      }
      const profileParts = { ...d.profile } as Doc;
      // Values added just now take the spelling stored in the list.
      if (profileParts.skills) profileParts.skills = { skills: (profileParts.skills.skills as string[]).map((s) => pick('skill', s)?.label ?? s) };

      if (action === 'update') {
        const id = c.match!.recordId;
        return deps.db.tenant(async (tx) => {
          if (Object.keys(d.personal).length) await deps.employees.updateIn(tx, id, d.personal);
          if (d.roleTags.length) await giveImportTags(tx, id, d.roleTags, d.newTags, lk);
          if (d.jobChanges.length) {
            const job: Doc = { effectiveFrom: today(), reason: 'correction', note: `Data import #${w.jobId.slice(0, 8)}` };
            for (const f of d.jobChanges as string[]) {
              if (f === 'department') job.departmentId = placement.departmentId ?? null;
              if (f === 'location') job.locationId = placement.locationId ?? null;
              if (f === 'designation') { if (placement.designationId) job.designationId = placement.designationId; else job.designationName = placement.designationName; }
              if (f === 'managerCode') job.managerEmployeeId = placement.managerEmployeeId ?? null;
              if (f === 'employmentType') job.employmentType = placement.employmentType;
              if (f === 'grade') job.grade = placement.grade ?? null;
            }
            if (job.designationName) {
              const des = await w.ensureValues(tx, [{ list: 'job_title', label: job.designationName }]);
              job.designationId = des.get(`job_title:${String(job.designationName).toLowerCase()}`)?.id;
              delete job.designationName;
            }
            await deps.employees.changeJobIn(tx, id, job as never);
          }
          await deps.profile.importSections(tx, id, profileParts);
          await w.saveCustom(tx, id, false);
          if (d.compensation) await importSalary(tx, deps.employees, id, d.compensation as Doc, w.jobId);
          return { id, label: c.match!.label, action: 'updated' as const };
        });
      }

      const h = d.hire;
      const input = createEmployeeInput.parse(hireInput(c, r, h.first, h.last, { ...h, placement }));
      const out = await deps.employees.create(input, async (tx, employeeId) => {
        await tx.collection('employees').updateOne({ id: employeeId }, { $set: { source_import_id: w.jobId } });
        // The new person is now one of the importer's people: read their access again before the checks below.
        deps.authz.forget();
        if (d.assetIds.length) await deps.assets.assignAtHire(tx, employeeId, d.assetIds, 'Recorded when the employee was imported');
        await deps.profile.importSections(tx, employeeId, profileParts);
        await w.saveCustom(tx, employeeId, true);
        if (d.newTags.length) await addTagsToCatalogue(tx, d.newTags, d.roleTags, lk);
      });
      const e = out.employee as Doc;
      lk.byCode.set(lc(e.employeeCode), { id: e.id, code: e.employeeCode, label: `${e.displayName} (${e.employeeCode})`, status: e.status, visible: true, workEmail: e.workEmail, personalEmail: e.personalEmail, phone: e.phone });
      return { id: e.id, label: `${e.displayName} (${e.employeeCode})`, action: 'imported' };
    },
  };
}

function hireInput(c: Checked, r: MappedRow, first: string, last: string, h: Doc): Partial<CreateEmployeeInput> & Doc {
  const v = r.values;
  const p = h.placement ?? c.data.placement;
  const probe = h.probeIds === true;
  const fake = '00000000-0000-4000-8000-000000000000';
  const dropped = new Set<string>((c.data.drop ?? []) as string[]);
  return {
    joinedAs: 'existing',
    ...(v.employeeCode ? { employeeCode: v.employeeCode } : {}),
    firstName: first,
    lastName: last,
    ...(v.preferredName ? { preferredName: v.preferredName } : {}),
    ...(v.workEmail && !dropped.has('workEmail') ? { workEmail: v.workEmail.toLowerCase() } : {}),
    ...(v.personalEmail && !dropped.has('personalEmail') ? { personalEmail: v.personalEmail.toLowerCase() } : {}),
    ...(v.phone && !dropped.has('phone') ? { phone: v.phone } : {}),
    ...(v.officePhone && !dropped.has('officePhone') ? { officePhone: v.officePhone } : {}),
    ...(h.dateOfBirth ? { dateOfBirth: h.dateOfBirth } : {}),
    ...(h.gender ? { gender: h.gender } : {}),
    dateOfJoining: h.dateOfJoining,
    ...(h.confirmationDate ? { confirmationDate: h.confirmationDate } : {}),
    ...(p.employmentType ? { employmentType: p.employmentType } : {}),
    legalEntityId: c.data.entityId ?? fake,
    departmentId: p.departmentId === 'new' ? (probe ? fake : null) : (p.departmentId ?? null),
    locationId: p.locationId ?? (probe && p.newLocation ? fake : null),
    ...(p.designationId ? { designationId: p.designationId } : p.designationName ? { designationName: p.designationName } : {}),
    ...(p.managerEmployeeId ? { managerEmployeeId: p.managerEmployeeId } : p.managerRow !== undefined && probe ? { managerEmployeeId: fake } : {}),
    ...(p.grade ? { grade: p.grade } : {}),
    ...(!p.managerEmployeeId && p.managerRow === undefined && p.managerName ? { managerName: p.managerName } : {}),
    ...(p.hrManagerEmployeeId ? { hrManagerEmployeeId: p.hrManagerEmployeeId } : p.hrManagerRow !== undefined && probe ? { hrManagerEmployeeId: fake } : p.hrManagerName ? { hrManagerName: p.hrManagerName } : {}),
    ...(c.data.roleTags?.length ? { roleTags: c.data.roleTags } : {}),
    ...(c.data.compensation ? { compensation: c.data.compensation } : {}),
    ...(c.data.openingLeaveBalances?.length ? { openingLeaveBalances: c.data.openingLeaveBalances } : {}),
    probationMonths: c.data.probationMonths ?? 6,
    form: 'import',
    loginMode: 'none',
    onboardingTemplateId: null,
  };
}

/** The employee fields plus a column per leave type (balance today) and per salary component (monthly amount). */
export const employeeFieldsWithExtras = (fields: ImportField[], leaveTypes: Doc[], salary?: Pick<CompensationSettingsInput, 'components'>): ImportField[] => [
  ...fields.filter((f) => f.key !== 'salaryEffectiveFrom'),
  ...(salary?.components ?? []).filter((c) => c.enabled).map((c): ImportField => ({
    key: `${SALARY_FIELD_PREFIX}${c.key}`, label: `${c.label} (monthly)`, group: 'Compensation', kind: 'number',
    synonyms: [c.label, `${c.label} monthly`, `${c.label} per month`, `${c.label} amount`, c.key, ...(c.key === 'hra' ? ['house rent allowance'] : c.key === 'basic' ? ['basic salary', 'basic pay'] : c.key === 'special' ? ['special allowance'] : c.key === 'kra' ? ['kra', 'performance pay', 'variable pay'] : [])],
    example: c.key === 'basic' ? '25000' : c.key === 'hra' ? '10000' : '', help: `${c.kind === 'deduction' ? 'Deducted' : 'Paid'} each month. Set the components in Settings > Salary components.`,
  })),
  ...fields.filter((f) => f.key === 'salaryEffectiveFrom'),
  ...leaveTypes.map((t) => ({ key: `${LEAVE_FIELD_PREFIX}${String(t.code).toUpperCase()}`, label: `Leave balance: ${t.name as string} (${String(t.code).toUpperCase()})`, group: 'Leave balances today', kind: 'number' as const, synonyms: [`${t.code} balance`, `${t.name} balance`, `leave ${t.code}`, String(t.code), String(t.name)], help: 'Days available today' })),
];

/** A work location by name, added under the person's legal entity when the company does not have it yet. */
async function locationFor(tx: TenantTx, name: string, entityId: string | undefined, lk: EmployeeLookups): Promise<string | null> {
  const known = lk.locations.find((l) => lc(l.name) === lc(name)) ?? (await tx.collection('locations').findOne({ archived_at: null, name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } }));
  if (known) return known.id as string;
  const entity = lk.entities.find((e) => e.id === entityId) ?? lk.entities[0];
  if (!entity) return null;
  const row = await tx.collection('locations').insert({
    // No address or attendance area yet: the geofence stays off until someone completes the location.
    name, legal_entity_id: entity.id, kind: 'office', timezone: entity.timezone ?? 'Asia/Kolkata', country_code: entity.country_code ?? 'IN', geofence_active: false,
  });
  lk.locations.push(row);
  return row.id as string;
}

/** Tags the importer typed that are not on the list yet: added to the leadership list (the Super Workspace only). */
async function addTagsToCatalogue(tx: TenantTx, labels: string[], tags: { label: string; kind: string }[], lk: EmployeeLookups) {
  if (!lk.isSuper) return;
  const fresh = labels.filter((l) => !lk.tagCatalogue.some((x) => lc(x.label) === lc(l)));
  if (!fresh.length || lk.tagCatalogue.length >= MAX_CATALOGUE) return;
  const items = [...lk.tagCatalogue, ...fresh.map((label) => ({ label, kind: (tags.find((t) => t.label === label)?.kind ?? 'member') as RoleTagCatalogueItem['kind'], description: null }))].slice(0, MAX_CATALOGUE);
  const chart = await tx.collection('org_charts').findOne({}, { projection: { id: 1 } });
  if (chart) await tx.collection('org_charts').updateOne({ id: chart.id }, { $set: { role_tag_catalogue: items } });
  else await tx.collection('org_charts').insert({ role_tag_catalogue: items });
  lk.tagCatalogue = items;
}

/** Role tags from the file on someone already in SampCrew. */
async function giveImportTags(tx: TenantTx, employeeId: string, tags: { label: string; kind: string }[], newTags: string[], lk: EmployeeLookups) {
  await tx.collection('employees').updateOne({ id: employeeId }, { $set: { role_tags: normaliseRoleTags(tags), role_tags_updated_at: new Date(), role_tags_updated_by: requestContext.tenantActor().membershipId } });
  if (newTags.length) await addTagsToCatalogue(tx, newTags, tags, lk);
  await placeOnHierarchy(tx, employeeId);
}

/**
 * A salary in a file that updates someone (3 December 2026, Kunal: a salary entered wrongly must be correctable): the
 * revision starting on the same date is corrected in place; with no date in the file, their current salary is; any
 * other date starts a new revision.
 */
async function importSalary(tx: TenantTx, employees: EmployeesService, employeeId: string, comp: Doc, jobId: string) {
  const { fromCurrent, ...input } = comp;
  const pay = employees.compensation;
  let on = input.effectiveFrom as string;
  if (fromCurrent) {
    const current = (await pay.historyIn(tx, employeeId)).current;
    if (current) on = current.effectiveFrom;
  }
  const breakup = { ...input, effectiveFrom: on } as SalaryBreakupInput;
  const existing = await pay.revisionOn(tx, employeeId, on);
  if (existing) await pay.correctIn(tx, employeeId, existing.id as string, { ...breakup, note: `Corrected by data import #${jobId.slice(0, 8)}` });
  else await pay.setIn(tx, employeeId, breakup);
}
