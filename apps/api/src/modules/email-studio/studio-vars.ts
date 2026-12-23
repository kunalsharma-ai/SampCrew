import type { StudioBrand, StudioVars } from '@crew/contracts';
import { usersTable, type PlatformTx } from '../../platform/database/mongo.service';
import type { Doc } from './studio-core';

const fmtDate = (d: unknown, tz: string) => {
  if (!d) return null;
  const s = String(d);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`) : new Date(s);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: /^\d{4}-\d{2}-\d{2}$/.test(s) ? 'UTC' : tz, day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
};
export const fmtDateTime = (d: unknown, tz: string) => {
  if (!d) return null;
  const date = new Date(String(d));
  if (Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  } catch {
    return date.toISOString().replace('T', ' ').slice(0, 16);
  }
};
export const fmtTime = (d: unknown, tz: string) => {
  if (!d) return null;
  const date = new Date(String(d));
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
};

/** "Chrome on Windows" from a user agent, for sign-in emails. */
export function deviceOf(ua: string | null | undefined, client?: string | null): string | null {
  if (client === 'mobile') return 'SampCrew phone app';
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  return os ? `${browser} on ${os}` : browser;
}

const full = (e: Doc | undefined) => (e ? [e.preferred_name || e.first_name, e.last_name].filter(Boolean).join(' ').trim() : '');

export interface PersonVars {
  vars: StudioVars;
  membershipId: string | null;
  employeeId: string | null;
  hrGroup: string | null;
  email: string | null;
}

/** Everything SampCrew knows about one person, as variables with a prefix (recipient_ / employee_). */
export async function personVars(tx: PlatformTx, tenantId: string, tz: string, ref: { membershipId?: string | null; employeeId?: string | null; email?: string | null }): Promise<PersonVars> {
  let emp: Doc | undefined;
  let membershipId = ref.membershipId ?? null;
  if (ref.employeeId) emp = await tx.collection('employees').findOne({ tenant_id: tenantId, id: ref.employeeId });
  if (!emp && membershipId) emp = await tx.collection('employees').findOne({ tenant_id: tenantId, membership_id: membershipId });
  if (!emp && !membershipId && ref.email) {
    const users = await usersTable(tx);
    const u = await users.findOne({ email: ref.email.toLowerCase() }, { projection: { id: 1 } });
    const m = u ? await tx.collection('memberships').findOne({ tenant_id: tenantId, user_id: u.id }, { projection: { id: 1 } }) : undefined;
    membershipId = (m?.id as string | undefined) ?? null;
    if (membershipId) emp = await tx.collection('employees').findOne({ tenant_id: tenantId, membership_id: membershipId });
    if (!emp) emp = await tx.collection('employees').findOne({ tenant_id: tenantId, work_email: ref.email.toLowerCase() });
  }
  membershipId ??= (emp?.membership_id as string | undefined) ?? null;
  let name = full(emp);
  let email = (emp?.work_email as string | undefined) ?? null;
  if (membershipId && (!name || !email)) {
    const m = await tx.collection('memberships').findOne({ id: membershipId }, { projection: { user_id: 1 } });
    const u = m ? await (await usersTable(tx)).findOne({ id: m.user_id }, { projection: { full_name: 1, email: 1 } }) : undefined;
    name ||= (u?.full_name as string | undefined) ?? '';
    email ||= (u?.email as string | undefined) ?? null;
  }
  const [dept, desig, loc, hrws, manager, hrMgr] = emp
    ? await Promise.all([
        emp.current_department_id ? tx.collection('departments').findOne({ tenant_id: tenantId, id: emp.current_department_id }, { projection: { name: 1 } }) : undefined,
        emp.current_designation_id ? tx.collection('designations').findOne({ tenant_id: tenantId, id: emp.current_designation_id }, { projection: { name: 1 } }) : undefined,
        emp.current_location_id ? tx.collection('locations').findOne({ tenant_id: tenantId, id: emp.current_location_id }, { projection: { name: 1 } }) : undefined,
        emp.hr_workspace_id ? tx.collection('hr_workspaces').findOne({ tenant_id: tenantId, id: emp.hr_workspace_id }, { projection: { name: 1 } }) : undefined,
        emp.current_manager_employee_id
          ? tx.collection('employees').findOne({ tenant_id: tenantId, id: emp.current_manager_employee_id }, { projection: { first_name: 1, last_name: 1, preferred_name: 1 } })
          : undefined,
        emp.hr_manager_employee_id
          ? tx.collection('employees').findOne({ tenant_id: tenantId, id: emp.hr_manager_employee_id }, { projection: { first_name: 1, last_name: 1, preferred_name: 1 } })
          : undefined,
      ])
    : [];
  const doj = emp?.date_of_joining as string | undefined;
  const years = doj ? Math.floor((Date.now() - new Date(`${doj}T00:00:00Z`).getTime()) / (365.25 * 86_400_000)) : null;
  return {
    membershipId,
    employeeId: (emp?.id as string | undefined) ?? null,
    hrGroup: (emp?.hr_workspace_id as string | undefined) ?? (emp ? 'central' : null),
    email,
    vars: {
      name: name || null,
      first_name: name ? name.split(/\s+/)[0] : null,
      email,
      id: (emp?.employee_code as string | undefined) ?? null,
      department_name: (dept?.name as string | undefined) ?? null,
      designation: (desig?.name as string | undefined) ?? null,
      manager_name: full(manager) || (emp?.manager_name as string | undefined) || null,
      hr_name: full(hrMgr) || (emp?.hr_manager_name as string | undefined) || null,
      hr_workspace_name: (hrws?.name as string | undefined) ?? null,
      joining_date: fmtDate(doj, tz),
      work_location: (loc?.name as string | undefined) ?? null,
      years_of_service: years != null && years > 0 ? String(years) : null,
      last_working_day: fmtDate(emp?.last_working_day, tz),
    },
  };
}

/** recipient_* from one person's vars. */
export function asRecipient(p: PersonVars['vars']): StudioVars {
  return { recipient_name: p.name, recipient_first_name: p.first_name, recipient_email: p.email };
}

/** employee_* (and work details) from one person's vars. */
export function asEmployee(p: PersonVars['vars']): StudioVars {
  return {
    employee_name: p.name,
    employee_first_name: p.first_name,
    employee_email: p.email,
    employee_id: p.id,
    department_name: p.department_name,
    designation: p.designation,
    manager_name: p.manager_name,
    hr_name: p.hr_name,
    hr_workspace_name: p.hr_workspace_name,
    joining_date: p.joining_date,
    work_location: p.work_location,
    years_of_service: p.years_of_service,
    last_working_day: p.last_working_day,
  };
}

/** Details of the record an email is about (leave, request, task, course...). */
export async function resourceVars(
  tx: PlatformTx,
  tenantId: string,
  tz: string,
  type: string | null | undefined,
  id: string | null | undefined,
): Promise<StudioVars & { _employeeId?: string | null }> {
  if (!type || !id) return {};
  try {
    if (type === 'leave_request') {
      const l = await tx.collection('leave_requests').findOne({ tenant_id: tenantId, id });
      if (!l) return {};
      const t = await tx.collection('leave_types').findOne({ tenant_id: tenantId, id: l.leave_type_id }, { projection: { name: 1 } });
      return {
        leave_type: (t?.name as string | undefined) ?? null,
        leave_start_date: fmtDate(l.start_date, tz),
        leave_end_date: fmtDate(l.end_date, tz),
        leave_days: l.days != null ? String(l.days) : null,
        leave_status: String(l.status ?? ''),
        leave_reason: (l.reason as string | undefined) ?? null,
        _employeeId: l.employee_id as string,
      };
    }
    if (type === 'staff_request') {
      const r = await tx.collection('staff_requests').findOne({ tenant_id: tenantId, id });
      if (!r) return {};
      return {
        request_type: (r.title as string | undefined) ?? String(r.kind ?? ''),
        request_status: String(r.status ?? ''),
        leave_start_date: fmtDate(r.start_date, tz),
        leave_end_date: fmtDate(r.end_date, tz),
        leave_reason: (r.reason as string | undefined) ?? null,
        _employeeId: (r.employee_id as string | undefined) ?? null,
      };
    }
    if (type === 'employee_task' || type === 'task') {
      const t = await tx.collection('employee_tasks').findOne({ tenant_id: tenantId, id });
      if (!t) return {};
      return { task_name: t.title as string, task_deadline: fmtDate(t.due_on, tz), task_status: String(t.status ?? ''), _employeeId: t.employee_id as string };
    }
    if (type === 'course_assignment') {
      const a = await tx.collection('course_assignments').findOne({ tenant_id: tenantId, id });
      if (!a) return {};
      const c = await tx.collection('courses').findOne({ tenant_id: tenantId, id: a.course_id }, { projection: { title: 1 } });
      return {
        training_name: (c?.title as string | undefined) ?? null,
        training_status: String(a.status ?? ''),
        training_due_date: fmtDate(a.due_on, tz),
        score: a.score_percent != null ? String(a.score_percent) : null,
        progress: a.progress_percent != null ? String(a.progress_percent) : null,
        _employeeId: a.employee_id as string,
      };
    }
    if (type === 'employee') return { _employeeId: id };
  } catch {
    // A record deleted meanwhile: the email goes out with the fallbacks.
  }
  return {};
}

export function companyVars(tenant: Doc | undefined, brand: StudioBrand, tz: string, webUrl: string): StudioVars {
  const now = new Date();
  return {
    company_name: brand.companyName || ((tenant?.name as string | undefined) ?? null),
    company_logo: brand.logoUrl,
    company_tagline: brand.tagline || null,
    company_website: brand.website || null,
    company_email: brand.email || null,
    company_phone: brand.phone || null,
    company_address: brand.address || null,
    workspace_name: (tenant?.name as string | undefined) ?? null,
    support_email: brand.email || null,
    support_contact: brand.phone || brand.email || null,
    app_url: webUrl,
    current_date: fmtDate(now.toISOString(), tz),
    current_time: fmtTime(now, tz),
    current_year: String(now.getUTCFullYear()),
  };
}
