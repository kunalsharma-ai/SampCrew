'use client';
import { MAX_ROLE_TAGS, roleKindOf, ROLE_TAG_STYLE, type RoleTagKind } from '@crew/contracts';
import { ADULT_AGE, addYears, ageOn, checkFieldValue, DOCUMENT_CATEGORIES, dateOfBirthError, dateOfBirthRange, designationLibrary, earliestJoining, isMinorOn, MIN_WORKING_AGE,  phoneError, missingEmployeeFields, resolveEmployeeForm, workEmailDomainError, type CustomFieldDefinition, type EmployeeFormFieldKey, type EmployeeFormSettings,
  blankBreakup, compensationTotals, DEFAULT_COMPENSATION_SETTINGS, HIRE_GENDER_OPTIONS, HIRE_SECTIONS, hireSectionOf, INVITE_DELIVERY_LABEL, matchPersonByName, moneyLabel, payWindowLabel, timingLabel, toMinor, weekdaysLabel, WORK_ARRANGEMENT_LABEL,
  type CompensationLineInput, type CompensationSettings, type InviteDelivery, type PersonOption, type WorkArrangement } from '@crew/contracts';
import { Alert, Button, Checkbox, DatePicker, Dialog, Field, FormFieldRules, GeoAddressFields, type GeoPart, Input, type ManagedFieldRule, Select, cn } from '@crew/ui';
import { AlertTriangle, Briefcase, CalendarClock, Camera, Check, FileText, FileUp, KeyRound, Mail, Network, Plus, User, Wallet, X } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import type { Department, Designation, Employee, LegalEntity, Location, OnboardingTemplate } from '@/lib/types';
import { FieldInput } from '@/components/custom-fields-card';
import { DocumentPicker, type PickedDocuments } from '../onboarding-documents/document-picker';
import type { AssignOptions } from '../onboarding-documents/types';
import type { Structure } from '../payroll/types';
import { type DeviceOption, EnrolmentRows, type ShiftOption } from './[id]/profile-extras';
import { breakupError, DeliveryChoice, ReviewCard, SalaryBreakupEditor, WorkWeekPicker } from './hire-parts';
import { completeHireAction, createDepartmentAction, createLocationAction, createShiftAction, type DraftData, duplicateCheckAction, nextEmployeeCodeAction, saveHireDraftAction } from './actions';
import type { HireDone } from './employees-view';
import type { OfferLetterView, OfferTemplateView } from '@crew/contracts';
import { updateOfferLetterAction } from './offer-letters/actions';
import { HireOfferLetter } from './offer-letters/hire-offer-letter';

export interface EmployeeDraft { id: string; step: number; data: DraftData; updatedAt: string }
/** A leave policy that keeps a balance, for an existing employee's opening balances. */
/** An asset that is free to hand over, offered when adding someone who already works here. */
export interface AssetOption { id: string; assetCode: string; name: string; category: string | null }
export interface LeavePolicyOption { leaveTypeId: string; leaveTypeName: string; legalEntityId: string | null; accrualMethod: string; typeArchived: boolean; paid?: boolean; monthlyCredit?: string | null }

export const HIRE_STEPS = HIRE_SECTIONS;

/** Which step holds each field, so a server error can take HR straight to it. */
const FIELD_STEP: Record<string, number> = {
  joinedAs: 0, firstName: 0, lastName: 0, preferredName: 0, workEmail: 0, personalEmail: 0, phone: 0, officePhone: 0, dateOfBirth: 0, gender: 0, minorConfirmed: 0, country: 0, state: 0, city: 0, postalCode: 0, address: 0,
  dateOfJoining: 1, legalEntityId: 1, employmentType: 1, designationId: 1, designationName: 1, grade: 1, probationMonths: 1, employeeCode: 1, confirmationDate: 1, openingLeaveBalances: 1,
  departmentId: 2, departmentName: 2, locationId: 2, managerEmployeeId: 2, managerName: 2, hrManager: 2, hrManagerEmployeeId: 2, hrManagerName: 2,
  compensation: 3, 'compensation.lines': 3, 'compensation.effectiveFrom': 3, structureId: 3, annualCtc: 3, salaryFrom: 3,
  onboardingDocuments: 4,
  inviteToCrew: 5, loginMode: 5, initialPassword: 5, defaultShiftId: 5, attendanceEnrolments: 5, onboardingTemplateId: 5, membershipId: 5, schedule: 5, 'schedule.homeDays': 5, access: 5,
  invitation: 6, deliverTo: 6,
};
const EMPLOYEE_FIELDS = ['firstName', 'lastName', 'preferredName', 'workEmail', 'personalEmail', 'phone', 'officePhone', 'dateOfBirth', 'gender', 'dateOfJoining', 'legalEntityId', 'employmentType', 'designationId', 'grade', 'locationId'];
const CATEGORY_LABEL: Record<string, string> = { id_proof: 'ID proof', address_proof: 'Address proof', contract: 'Contract', offer_letter: 'Offer letter', policy: 'Policy', certificate: 'Certificate', tax: 'Tax', other: 'Other' };
const TYPE_LABEL: Record<string, string> = { full_time: 'Full time', part_time: 'Part time', contract: 'Contract', intern: 'Intern', temporary: 'Temporary' };
const MAX_UPLOAD = 10 * 1024 * 1024;
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,39}$/;
/** Mail providers people use privately: never suggested as the company's domain. */
const PUBLIC_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'rediffmail.com', 'zoho.com', 'gmx.com', 'mail.com']);
const LIBRARY = designationLibrary();
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** date + n months, clamped to the end of a shorter month (as the API works out probation). */
function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}
const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_PHOTO = 5 * 1024 * 1024;
/** welcome: the welcome email with a temporary password (Add Employee redesign); none: the record only, invited later. */
type LoginMode = 'none' | 'welcome';
type Enrolment = { deviceUserId: string; deviceId: string };

type Match = { id: string; displayName: string; employeeCode: string; status: string; departmentName: string | null; reasons: string[] };
/** A match on the name alone: two people may share a name, so it is a note, not a stop. */
const nameOnly = (m: Match) => m.reasons.every((r) => r === 'Same name');
type Doc = { file: File; category: string; title: string; hrOnly: boolean };

type Kind = 'department' | 'location' | 'shift';

interface Props {
  open: boolean;
  draft: EmployeeDraft | null;
  onClose: () => void;
  onDone: (r: HireDone) => void;
  entities: LegalEntity[];
  departments: Department[];
  locations: Location[];
  designations: Designation[];
  managers: Employee[];
  templates: OnboardingTemplate[];
  structures: Structure[];
  canPay: boolean;
  canDocs: boolean;
  shifts: ShiftOption[] | null;
  /** The weekdays the company gives off every week, and its weekly off in words (the Saturday / Sunday WO switches). */
  companyWeeklyOff?: { days: number[]; description: string } | null;
  devices: DeviceOption[] | null;
  canManageOrg: boolean;
  canAttendance: boolean;
  canConfigureShifts: boolean;
  /** Leave policies that keep balances, when this person may set balances; null hides opening balances. */
  leavePolicies?: LeavePolicyOption[] | null;
  /** Available assets, when this person may hand them over; null hides the picker. */
  availableAssets?: AssetOption[] | null;
  /**
   * The HR Workspace whose own field rules apply to the person adding (an HR Workspace admin's), or null for the
   * company form. Nobody is asked which HR Workspace a new person belongs to (2 December 2026, Kunal): every HR and
   * Super Workspace sees every employee.
   */
  formPlace?: string | null;
  /** Special tags (Founder, CEO, Managing Director...): the company's list, and whether only listed tags may be given. */
  tagSetup?: { catalogue: { label: string; kind: RoleTagKind }[]; listOnly: boolean } | null;
  /** Giving workspace access with the login; null: the login gets Employee Workspace access. */
  accessChoice?: { canGiveSuper: boolean; hrWorkspaces: { id: string; name: string }[] } | null;
  /** Set when the plan's Employee Workspaces are all in use: why a login cannot be made now. */
  loginsFull?: string | null;
  /** How the Super Workspace set up this form: work email domains and each field's rule; null uses the defaults. */
  employeeForm?: EmployeeFormSettings | null;
  /** The level of the person adding, for each field's HR Workspace view and edit (issue #173 item 6). */
  viewerLevel?: 'super' | 'hr' | 'employee';
  /** Custom employee fields set up in Form management (issue #91), asked for in Personal details. */
  hireFields?: CustomFieldDefinition[];
  /** The onboarding document library and templates to assign from; null hides the choice. */
  onboardingOptions?: AssignOptions | null;
  /** Whether this person may import employees from a spreadsheet (Data import). */
  canImport?: boolean;
  /** The company's salary components and pay days (Compensation); null hides the breakup. */
  salary?: CompensationSettings | null;
  /** Offer letter templates (3 December 2026), when this person may make offer letters; null hides the offer letter. */
  offerTemplates?: OfferTemplateView[] | null;
  /** The company's name, for the offer letter when the legal entity has no legal name. */
  companyName?: string;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * The guided hire: seven steps, saved on the server as a draft each time HR moves on (so a hire can be finished
 * later, on another device), with a duplicate check before anything is created. Completing it creates the
 * employee, job record and onboarding checklist, then assigns the salary and uploads the documents.
 */
export function HireWizard(p: Props) {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const blank = (): DraftData => ({
    dateOfJoining: today, legalEntityId: p.entities[0]?.id ?? '', employmentType: 'full_time', probationMonths: 6, roleTags: [],
    onboardingTemplateId: p.templates.find((t) => t.isDefault)?.id ?? '', loginMode: p.loginsFull ? 'none' : 'welcome', deliverTo: 'work', joinedAs: 'new_joiner',
    payDayFrom: (p.salary ?? DEFAULT_COMPENSATION_SETTINGS).payDayFrom, payDayTo: (p.salary ?? DEFAULT_COMPENSATION_SETTINGS).payDayTo, arrangement: 'office',
  });
  const [v, setV] = useState<DraftData>(blank);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  // Designations and departments added from inside the wizard join the lists straight away.
  const [designations, setDesignations] = useState(p.designations);
  const [departments, setDepartments] = useState(p.departments);
  const [locations, setLocations] = useState(p.locations);
  const [shifts, setShifts] = useState(p.shifts);
  const [adding, setAdding] = useState<null | Kind>(null);
  const [newName, setNewName] = useState('');
  const [shiftTimes, setShiftTimes] = useState({ start: '09:00', end: '18:00', flex: 0 });
  const [handOver, setHandOver] = useState<string[]>([]);
  const [assetQuery, setAssetQuery] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  // The employee ID the hire gets when the box is left empty, shown beside it so nobody types one by guesswork.
  const [nextCode, setNextCode] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const idem = useRef(crypto.randomUUID());
  // The offer letter made on the Review step, linked to the employee once the hire completes.
  const offerLetterId = useRef<string | null>(null);
  // Attached as a PDF to the welcome email of the hire (4 December 2026), unless HR unticks it.
  const [offerLetter, setOfferLetter] = useState<OfferLetterView | null>(null);
  const [attachOffer, setAttachOffer] = useState(true);

  // Each time the wizard opens: a fresh hire, or the chosen draft.
  useEffect(() => {
    if (!p.open) return;
    const d = p.draft;
    // Drafts saved before login choices existed carry inviteToCrew instead of loginMode.
    const restored = d ? { ...blank(), ...d.data } : blank();
    if (d && d.data.loginMode !== 'none' && d.data.loginMode !== 'welcome') restored.loginMode = d.data.inviteToCrew || d.data.loginMode === 'invite' || d.data.loginMode === 'password' ? 'welcome' : 'none';
    // Drafts saved before departments and managers could be typed carry only the chosen ids.
    if (d && d.data.department === undefined && d.data.departmentId) restored.department = p.departments.find((x) => x.id === d.data.departmentId)?.name ?? '';
    if (d && d.data.manager === undefined && d.data.managerEmployeeId) { const m = p.managers.find((x) => x.id === d.data.managerEmployeeId); restored.manager = m ? `${m.firstName} ${m.lastName ?? ''}`.trim() : ''; }
    // Drafts saved before the designation could be typed carry only the chosen id.
    if (d && d.data.designation === undefined && d.data.designationId) restored.designation = p.designations.find((x) => x.id === d.data.designationId)?.name ?? '';
    setV(restored);
    setStep(d ? Math.min(d.step, HIRE_STEPS.length - 1) : 0);
    setReached(d ? Math.min(d.step, HIRE_STEPS.length - 1) : 0);
    setDraftId(d?.id ?? null);
    setSavedAt(d ? d.updatedAt : null);
    setDocs([]);
    setPhoto(null);
    setPhotoPreview(null);
    setHandOver([]);
    setAssetQuery('');
    setDesignations(p.designations);
    setDepartments(p.departments);
    setAdding(null);
    setErrors({});
    setError(null);
    setMatches(null);
    setCheckedKey(null);
    setNextCode(null);
    offerLetterId.current = null;
    setOfferLetter(null);
    void nextEmployeeCodeAction().then((r) => { if (r.ok && r.data) setNextCode(r.data.code); });
    idem.current = crypto.randomUUID();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open, p.draft]);

  // The Super Workspace's rules for this form: which fields show, which are required, and their labels.
  const rules = useMemo(() => new Map((p.employeeForm?.resolved ?? resolveEmployeeForm({ fields: {} })).map((r) => [r.key, r])), [p.employeeForm]);
  // Field rules of the HR Workspace the person joins (Workspaces > Field management, 30 November 2026): hidden, required
  // or locked there. A locked field is filled by the Super Workspace only, so an HR Workspace does not see it here.
  const place = (p.formPlace ? p.employeeForm?.workspaceRules?.[p.formPlace] : undefined) ?? p.employeeForm?.workspaceRules?.all;
  const superFills = Boolean(p.accessChoice?.canGiveSuper);
  const stateOf = (k: EmployeeFormFieldKey) => place?.[k];
  const show = (k: EmployeeFormFieldKey) => (stateOf(k) ? stateOf(k) !== 'hidden' && (stateOf(k) !== 'locked' || superFills) : (rules.get(k)?.visible ?? true));
  const req = (k: EmployeeFormFieldKey) => (stateOf(k) ? stateOf(k) === 'required' : (rules.get(k)?.required ?? false));
  const lab = (k: EmployeeFormFieldKey, builtIn: string) => { const r = rules.get(k); return r && r.label !== r.builtInLabel ? r.label : builtIn; };
  const ruleHint = (k: EmployeeFormFieldKey) => rules.get(k)?.hint ?? undefined;
  const ph = (k: EmployeeFormFieldKey, builtIn?: string) => rules.get(k)?.placeholder || builtIn;
  // Where a field sits within its step, once Form management saves an order for it (CSS order in the grid; 0 keeps the
  // built-in order until then).
  // The "i" text set in Form management (1 December 2026); otherwise SampCrew's own help for the field.
  const info = (k: EmployeeFormFieldKey) => { const r = rules.get(k); return r?.info ? { title: r.label, what: r.info } : undefined; };
  const ord = (k: EmployeeFormFieldKey) => ({ order: (rules.get(k) as { order?: number | null } | undefined)?.order ?? 0 });
  // Issues #167 / #173 item 6: each field's type, default, validation and HR Workspace view and edit, given to the
  // fields below (by key). Label, required, help and order stay as worked out above.
  const managed = useMemo<Record<string, ManagedFieldRule>>(() => Object.fromEntries([...rules.values()].map((r) => {
    const access = p.viewerLevel === 'hr' ? r.settings?.permissions.hr : undefined;
    return [r.key, {
      label: null, visible: (access?.view ?? true), required: (stateOf(r.key) ? stateOf(r.key) === 'required' : r.required) && (access?.edit ?? true), hint: null, info: null, placeholder: null, order: null,
      settings: r.settings ?? null, readOnly: access ? !access.edit : false,
    }];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [rules, place, p.viewerLevel]);
  // Custom employee fields (Form management): their values go with the hire and are checked like on the profile.
  const extraFields = useMemo(() => (p.hireFields ?? []).filter((f) => f.enabled && !f.archivedAt && f.type !== 'file' && f.showOnAdd !== false), [p.hireFields]);
  const extraValues: Record<string, unknown> = (() => { try { return JSON.parse(str(v.customFields) || '{}') as Record<string, unknown>; } catch { return {}; } })();
  const setExtra = (key: string, val: unknown) => { set('customFields', JSON.stringify({ ...extraValues, [key]: val })); setErrors((e) => (e[`customFields.${key}`] ? { ...e, [`customFields.${key}`]: '' } : e)); };
  const set = (k: string, val: DraftData[string]) => {
    setV((cur) => {
      const next = { ...cur, [k]: val };
      // Someone already working here usually needs no joining checklist; a new joiner gets the default again.
      if (k === 'joinedAs' && val !== cur.joinedAs) {
        const def = p.templates.find((t) => t.isDefault)?.id ?? '';
        if (val === 'existing' && str(cur.onboardingTemplateId) === def) next.onboardingTemplateId = 'none';
        if (val !== 'existing' && str(cur.onboardingTemplateId) === 'none') next.onboardingTemplateId = def;
      }
      // Department and location belong to a legal entity; clear them when the entity changes.
      if (k === 'legalEntityId') {
        if (next.departmentId && !departments.some((d) => d.id === next.departmentId && (!d.legalEntityId || d.legalEntityId === val))) next.departmentId = '';
        if (next.locationId && !locations.some((l) => l.id === next.locationId && l.legalEntityId === val)) next.locationId = '';
      }
      return next;
    });
    setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));
  };
  /** Several address parts at once (a city picked first also fills its state and country). */
  const setMany = (patch: Record<string, string>) => {
    setV((cur) => ({ ...cur, ...patch }));
    setErrors((e) => (Object.keys(patch).some((k) => e[k]) ? { ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, ''])) } : e));
  };
  const [geoProblems, setGeoProblems] = useState<Partial<Record<GeoPart, string>>>({});
  const entity = str(v.legalEntityId);
  const country = p.entities.find((x) => x.id === entity)?.countryCode ?? null;
  const existing = v.joinedAs === 'existing';
  const joining = str(v.dateOfJoining);
  const dob = str(v.dateOfBirth);
  const minor = isMinorOn(dob, joining) && !dateOfBirthError(dob, joining);
  const dobRange = joining ? dateOfBirthRange(joining) : null;
  // The designation is typed or picked from the suggestions: one already in the workspace is used, any other is added.
  const designationText = str(v.designation).trim().replace(/\s+/g, ' ');
  const designationMatch = designations.find((d) => d.name.toLowerCase() === designationText.toLowerCase());
  const designationIsNew = !!designationText && !designationMatch;
  const designationSuggestions = useMemo(() => {
    const have = new Set(designations.map((d) => d.name.toLowerCase()));
    return [...designations.map((d) => ({ name: d.name, note: 'In use' })), ...LIBRARY.filter((x) => !have.has(x.name.toLowerCase())).map((x) => ({ name: x.name, note: 'Suggested' }))];
  }, [designations]);
  // The company's email domain, from the work emails already in SampCrew, to suggest one for this person.
  const companyDomain = useMemo(() => {
    if (p.employeeForm?.workEmailDomains[0]) return p.employeeForm.workEmailDomains[0];
    const counts = new Map<string, number>();
    for (const m of p.managers) {
      const dom = m.workEmail?.split('@')[1]?.toLowerCase();
      if (dom && !PUBLIC_MAIL.has(dom)) counts.set(dom, (counts.get(dom) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [p.managers, p.employeeForm]);
  const slugName = (x: unknown) => str(x).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const suggestedWorkEmail = companyDomain && slugName(v.firstName) ? `${[slugName(v.firstName), slugName(v.lastName)].filter(Boolean).join('.')}@${companyDomain}` : null;
  // What an existing employee's status will be: confirmed on the date given, or when their probation ended.
  const probationEnd = joining && Number(v.probationMonths) > 0 ? addDays(addMonths(joining, Number(v.probationMonths)), -1) : null;
  const confirmedOn = existing ? (str(v.confirmationDate) || (probationEnd === null ? joining : probationEnd < today ? addDays(probationEnd, 1) : '')) : '';
  const loginMode = (str(v.loginMode) || 'none') as LoginMode;
  const enrolments: Enrolment[] = (() => { try { return JSON.parse(str(v.enrolments) || '[]') as Enrolment[]; } catch { return []; } })();
  const setEnrolments = (rows: Enrolment[]) => set('enrolments', JSON.stringify(rows));
  // Onboarding documents: the template that fits the employment type and department, until HR changes the choice.
  const docsPicked: PickedDocuments = (() => {
    try { if (str(v.onboardingDocs)) return JSON.parse(str(v.onboardingDocs)) as PickedDocuments; } catch { /* a draft from before: start again */ }
    const o = p.onboardingOptions;
    // Add Employee (1 December 2026): no templates, ticks from the library; the mandatory ones start ticked for a new joiner.
    return !o || existing ? { templateId: null, itemIds: [] } : { templateId: null, itemIds: o.items.filter((i) => i.requirement === 'mandatory').map((i) => i.id) };
  })();
  const setDocsPicked = (x: PickedDocuments) => set('onboardingDocs', JSON.stringify(x));
  const name = [str(v.firstName), str(v.lastName)].filter(Boolean).join(' ');
  const dupKey = JSON.stringify([v.firstName, v.lastName, v.workEmail, v.personalEmail, v.phone, v.dateOfBirth].map((x) => str(x).trim().toLowerCase()));
  const docBytes = docs.reduce((n, d) => n + d.file.size, 0);

  // Department and managers are typed (Add Employee redesign): an existing one is matched by name, any other is kept as
  // written (a new department is added; a manager not in SampCrew yet keeps their name).
  const people: PersonOption[] = useMemo(() => p.managers.filter((m) => m.status !== 'exited').flatMap((m) => [...new Set([`${m.firstName} ${m.lastName ?? ''}`.trim(), m.displayName])].map((n) => ({ id: m.id, name: n, code: m.employeeCode, email: m.workEmail }))), [p.managers]);
  const personFor = (text: unknown) => matchPersonByName(str(text), people);
  const managerPick = personFor(v.manager);
  const hrPick = personFor(v.hrManager);
  const legalOf = (id: string | undefined) => { const m = p.managers.find((x) => x.id === id); return m ? `${m.firstName} ${m.lastName ?? ''}`.trim() : ''; };
  const departmentText = str(v.department).trim().replace(/\s+/g, ' ');
  // Salary breakup: the company's components, with what HR typed.
  const salary = p.salary ?? { ...DEFAULT_COMPENSATION_SETTINGS, updatedAt: null, updatedBy: null, canChange: false };
  const salaryLines: CompensationLineInput[] = (() => { try { if (str(v.salaryLines)) return JSON.parse(str(v.salaryLines)) as CompensationLineInput[]; } catch { /* start again */ } return blankBreakup(salary.components); })();
  const setSalaryLines = (l: CompensationLineInput[]) => { set('salaryLines', JSON.stringify(l)); setErrors((e) => ({ ...e, compensation: '' })); };
  const salaryTotals = compensationTotals(salaryLines);
  const hasSalary = salaryLines.some((l) => toMinor(l.monthly) > 0);
  // Working week.
  const days = (k: string) => { try { return JSON.parse(str(v[k]) || '[]') as number[]; } catch { return []; } };
  const arrangement = (str(v.arrangement) || 'office') as WorkArrangement;
  const workingDays = days('workingDays');
  const homeDays = days('homeDays');
  const deliverTo = (str(v.deliverTo) || 'work') as InviteDelivery;
  // Custom fields show in the section the Super Workspace put them in.
  const extrasIn = (section: string) => extraFields.filter((f) => hireSectionOf(f.section) === section);
  const extraBlock = (section: string) => extrasIn(section).length > 0 && (
    <fieldset className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2" data-testid={`hire-custom-fields${section === 'Personal details' ? '' : `-${section.toLowerCase().replace(/[^a-z]+/g, '-')}`}`}>
      <legend className="mb-1 text-[0.8125rem] font-medium">More details</legend>
      {extrasIn(section).map((f) => (
        <FieldInput key={f.id} r={{ field: f, value: extraValues[f.key] ?? null, text: '', editable: true, fits: true }} value={extraValues[f.key] ?? null} onChange={(x) => setExtra(f.key, x)} error={errors[`customFields.${f.key}`] || undefined} entity="employee" recordId="" />
      ))}
    </fieldset>
  );

  // A resumed draft (or details edited since) is checked again for duplicates on the review step.
  useEffect(() => {
    if (!p.open || step !== HIRE_STEPS.length - 1 || checkedKey === dupKey) return;
    let live = true;
    const body: Record<string, string> = {};
    for (const k of ['firstName', 'lastName', 'workEmail', 'personalEmail', 'phone', 'dateOfBirth']) if (str(v[k]).trim()) body[k] = str(v[k]).trim();
    void duplicateCheckAction(body).then((r) => {
      if (!live) return;
      setCheckedKey(dupKey);
      setMatches(r.ok && r.data && r.data.matches.length ? r.data.matches : null);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open, step, dupKey, checkedKey]);


  function validate(s: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (p.employeeForm) {
      const filled = { ...v, designationId: designationText || str(v.designationId), departmentId: departmentText, managerEmployeeId: str(v.manager).trim(), hrManager: str(v.hrManager).trim(), compensation: hasSalary ? 'yes' : '' };
      for (const [k, m] of Object.entries(missingEmployeeFields(filled, p.employeeForm))) if ((FIELD_STEP[k] ?? -1) === s && !(k in e)) e[k] = m;
      const dom = s === 0 ? workEmailDomainError(str(v.workEmail).trim(), p.employeeForm) : null;
      if (dom) e.workEmail = dom;
    }
    if (s === 0) {
      if (!str(v.firstName).trim()) e.firstName = 'Enter a first name';
      for (const f of extraFields) {
        const c = checkFieldValue(f, extraValues[f.key] ?? null, { country });
        if (!c.ok) e[`customFields.${f.key}`] = c.error;
      }
      for (const k of ['workEmail', 'personalEmail']) if (str(v[k]) && !EMAIL.test(str(v[k]))) e[k] = 'Enter a valid email address';
      if (!e.workEmail && str(v.workEmail) && str(v.workEmail).trim().toLowerCase() === str(v.personalEmail).trim().toLowerCase()) e.workEmail = 'Use their work email here, not their personal email';
      const ph = phoneError(str(v.phone), country);
      if (ph) e.phone = ph;
      for (const [k, m] of Object.entries(geoProblems)) if (m && !(k in e)) e[k] = m;
      const office = phoneError(str(v.officePhone), country);
      if (office) e.officePhone = office;
      else if (str(v.officePhone).trim() && str(v.officePhone).replace(/\D/g, '').slice(-10) === str(v.phone).replace(/\D/g, '').slice(-10)) e.officePhone = 'The office number is the same as the personal number';
      const born = dateOfBirthError(dob, joining);
      if (born) e.dateOfBirth = born;
      else if (minor && v.minorConfirmed !== true) e.minorConfirmed = `They are ${ageOn(dob, joining)} on the joining date: confirm they may be employed`;
    }
    if (s === 1) {
      // No field is compulsory unless the Super Workspace made it so (issue #91): an empty joining date means today.
      if (!joining) { if (req('dateOfJoining')) e.dateOfJoining = 'Choose the joining date'; }
      else if (existing && joining > today) e.dateOfJoining = 'Someone already working here joined on or before today';
      else if (dob && joining < earliestJoining(dob)) e.dateOfJoining = `They turn ${MIN_WORKING_AGE} on ${earliestJoining(dob)}; the joining date cannot be earlier`;
      if (!entity && req('legalEntityId')) e.legalEntityId = 'Choose the legal entity';
      const pm = Number(v.probationMonths);
      if (!Number.isInteger(pm) || pm < 0 || pm > 24) e.probationMonths = 'Use 0 to 24 months';
      if (designationText.length > 120) e.designationName = 'Use up to 120 characters';
      if (str(v.employeeCode).trim() && !CODE.test(str(v.employeeCode).trim())) e.employeeCode = 'Use up to 40 letters, digits, -, _, / or .';
      if (existing && str(v.confirmationDate)) {
        if (str(v.confirmationDate) < joining) e.confirmationDate = 'The confirmation date cannot be before the joining date';
        else if (str(v.confirmationDate) > today) e.confirmationDate = 'Use a date up to today. A future confirmation is done from the profile on that day';
      }
      }
    if (s === 2) {
      for (const [k, pick, label] of [['manager', managerPick, 'reporting manager'], ['hrManager', hrPick, 'HR manager']] as const) {
        if (!pick.person && new Set(pick.ambiguous.map((x) => x.id)).size > 1) e[k === 'manager' ? 'managerName' : 'hrManagerName'] = `More than one person is called ${str(v[k]).trim()}: pick the ${label} from the list (with their employee ID)`;
      }
    }
    if (s === 3) Object.assign(e, breakupError(salaryLines, str(v.salaryFrom), joining || today));
    if (s === 3 && str(v.structureId) && !(hasSalary && !str(v.annualCtc).trim())) {
      if (!MONEY.test(str(v.annualCtc).replace(/,/g, ''))) e.annualCtc = 'Enter the annual CTC, such as 600000';
    }
    if (s === 4 && docBytes > MAX_UPLOAD) e.documents = 'Attach up to 10 MB here; add larger files from the profile after the hire';
    if (s === 5 && loginMode !== 'none' && !str(v.workEmail)) e.workEmail = 'A work email is needed for the invitation: it is their sign-in name';
    if (s === 5 && arrangement === 'hybrid' && !homeDays.length) e.schedule = 'Choose the days they work from home';
    if (s === 5 && arrangement === 'hybrid' && homeDays.length && homeDays.length >= (workingDays.length || 5)) e.schedule = 'A hybrid week has at least one office day';
    if (s === 6 && loginMode === 'welcome' && deliverTo !== 'work' && !str(v.personalEmail).trim()) e.deliverTo = 'Add a personal email first, or send it to the work email';
    if (s === 5 && enrolments.some((x) => x.deviceUserId.trim() && !/^[A-Za-z0-9_-]{1,32}$/.test(x.deviceUserId.trim()))) e.attendanceEnrolments = 'Enrolment numbers use up to 32 letters, digits, - or _';
    return e;
  }

  const saveDraft = (nextStep: number) => {
    if (!str(v.firstName).trim()) return Promise.resolve();
    return saveHireDraftAction(draftId, nextStep, v).then((r) => {
      if (r.ok && r.data) { setDraftId(r.data.id); setSavedAt(r.data.updatedAt); }
    });
  };

  const go = (to: number) => {
    setError(null);
    if (to <= step) { setStep(to); return; }
    for (let s = step; s < to; s++) {
      const e = validate(s);
      if (Object.keys(e).length) {
        setErrors(e);
        setStep(Object.keys(e).map((k) => FIELD_STEP[k] ?? s).reduce((a, b) => Math.min(a, b), s));
        return;
      }
    }
    start(async () => {
      // Before leaving the personal details, look for an existing record of the same person.
      if (step === 0 && checkedKey !== dupKey) {
        const body: Record<string, string> = {};
        for (const k of ['firstName', 'lastName', 'workEmail', 'personalEmail', 'phone', 'dateOfBirth']) if (str(v[k]).trim()) body[k] = str(v[k]).trim();
        const r = await duplicateCheckAction(body);
        setCheckedKey(dupKey);
        const found = r.ok && r.data ? r.data.matches : [];
        setMatches(found.length ? found : null);
        // Two people may share a name: each gets their own employee ID. Only a matching email, phone or name with the
        // same date of birth stops here so HR can check; a name alone is shown as a note and the form moves on.
        if (found.some((m) => !nameOnly(m))) return;
      }
      setStep(to);
      setReached((x) => Math.max(x, to));
      await saveDraft(to);
    });
  };

  const close = (save: boolean) => {
    if (save) start(async () => { await saveDraft(step); router.refresh(); p.onClose(); });
    else { p.onClose(); if (draftId) router.refresh(); }
  };

  const submit = () => {
    for (let s = 0; s < HIRE_STEPS.length - 1; s++) {
      const e = validate(s);
      if (Object.keys(e).length) { setErrors(e); setStep(Math.min(...Object.keys(e).map((k) => FIELD_STEP[k] ?? s))); return; }
    }
    const employee: Record<string, unknown> = { form: 'add_employee', loginMode: 'none', probationMonths: Number(v.probationMonths ?? 6) };
    if (loginMode === 'welcome') employee.invitation = { deliverTo, ...(attachOffer && offerLetter ? { offerLetterId: offerLetter.id } : {}) };
    const addr = { country: str(v.country).trim(), state: str(v.state).trim(), city: str(v.city).trim(), postalCode: str(v.postalCode).trim(), line1: str(v.address).trim() };
    if (Object.values(addr).some(Boolean)) employee.address = Object.fromEntries(Object.entries(addr).filter(([, x]) => x));
    // Department, reporting manager and HR manager: the one on the list when the name is theirs, otherwise as typed.
    const dept = departments.find((d) => d.name.trim().toLowerCase() === departmentText.toLowerCase() && (!d.legalEntityId || d.legalEntityId === entity));
    if (dept) employee.departmentId = dept.id; else if (departmentText) employee.departmentName = departmentText;
    if (managerPick.person) employee.managerEmployeeId = managerPick.person.id; else if (str(v.manager).trim()) employee.managerName = str(v.manager).trim();
    if (hrPick.person) employee.hrManagerEmployeeId = hrPick.person.id; else if (str(v.hrManager).trim()) employee.hrManagerName = str(v.hrManager).trim();
    const tags = tagsOf(v.roleTags);
    if (tags.length) employee.roleTags = tags;
    if (hasSalary) {
      employee.compensation = {
        currency: salary.currency, effectiveFrom: str(v.salaryFrom) || str(v.dateOfJoining) || today, payDayFrom: Number(v.payDayFrom) || salary.payDayFrom, payDayTo: Number(v.payDayTo) || salary.payDayTo,
        lines: salaryLines.filter((l) => toMinor(l.monthly) > 0).map((l) => ({ ...l, monthly: l.monthly.replace(/[,\s]/g, '') })),
      };
    }
    if (arrangement !== 'office' || workingDays.length) employee.schedule = { arrangement, workingDays, homeDays: arrangement === 'hybrid' ? homeDays : [] };
    if (str(v.defaultShiftId)) employee.defaultShiftId = str(v.defaultShiftId);
    const enrol = enrolments.filter((x) => x.deviceUserId.trim()).map((x) => ({ deviceUserId: x.deviceUserId.trim(), deviceId: x.deviceId || null }));
    if (enrol.length) employee.attendanceEnrolments = enrol;
    for (const k of EMPLOYEE_FIELDS) { const x = str(v[k]).trim(); if (x) employee[k] = x; }
    // A hidden or empty joining date, legal entity or employment type takes today, the first legal entity, full time.
    if (!employee.dateOfJoining) employee.dateOfJoining = today;
    if (!employee.legalEntityId && p.entities[0]) employee.legalEntityId = p.entities[0].id;
    if (!show('employmentType') && !employee.employmentType) employee.employmentType = 'full_time';
    const extras = Object.fromEntries(extraFields.map((f) => [f.key, extraValues[f.key]]).filter(([, x]) => x !== undefined && x !== null && x !== ''));
    if (extraFields.length) employee.customFields = extras;
    delete employee.designationId;
    if (designationMatch) employee.designationId = designationMatch.id;
    else if (designationText) employee.designationName = designationText;
    if (minor) employee.minorConfirmed = true;
    employee.joinedAs = existing ? 'existing' : 'new_joiner';
    // Any hire may get the employee ID HR types; left empty, the next ID in the series is used.
    // Leave for a new joiner comes from the leave rules (none on probation, credited on confirmation), never typed here.
    // Leave is never typed in at registration (27 Nov feedback, leave point 1): quantities are set in Leave management.
    if (str(v.employeeCode).trim()) employee.employeeCode = str(v.employeeCode).trim();
    if (existing) {
      if (str(v.confirmationDate)) employee.confirmationDate = str(v.confirmationDate);
      if (p.availableAssets && handOver.length) employee.assetIds = handOver;
    }
    if (p.onboardingOptions && docsPicked.itemIds.length) employee.onboardingDocuments = { templateId: docsPicked.templateId, itemIds: docsPicked.itemIds };
    const tpl = str(v.onboardingTemplateId);
    employee.onboardingTemplateId = tpl === 'none' ? null : tpl || undefined;
    const payroll = p.canPay && str(v.structureId)
      ? { structureId: str(v.structureId), annualCtc: str(v.annualCtc).replace(/,/g, '') || String(Math.round(salaryTotals.ctcAnnual / 100)), effectiveFrom: str(v.salaryFrom) || str(v.dateOfJoining) }
      : null;
    const fd = new FormData();
    fd.set('payload', JSON.stringify({ employee, salary: payroll, draftId, documents: docs.map((d) => ({ category: d.category, title: d.title.trim() || d.file.name, visibility: d.hrOnly ? 'hr_only' : 'employee' })) }));
    fd.set('idempotencyKey', idem.current);
    for (const d of docs) fd.append('documents', d.file, d.file.name);
    if (photo) fd.set('photo', photo, photo.name);
    setError(null);
    start(async () => {
      const r = await completeHireAction(fd);
      if (!r.ok) {
        setError(r.message);
        const fe = ('fieldErrors' in r && r.fieldErrors) || {};
        setErrors(fe);
        const steps = Object.keys(fe).map((k) => (k.startsWith('customFields.') ? 0 : FIELD_STEP[k])).filter((s): s is number => s !== undefined);
        if (steps.length) setStep(Math.min(...steps));
        return;
      }
      const { employeeId, inviteUrl, warnings, login, invitation } = r.data;
      // The offer letter made while adding them now belongs to the new employee.
      if (offerLetterId.current) await updateOfferLetterAction(offerLetterId.current, { employeeId }, 'Offer letter linked to the employee.');
      p.onClose();
      // With an invitation sent, a temporary password to hand over, or something left to finish, stay here; otherwise open the new profile.
      if (inviteUrl || login || invitation || warnings.length) { p.onDone({ inviteUrl, warnings, name, login, invitation, employeeId }); router.refresh(); }
      else router.push(`/employees/${employeeId}`);
    });
  };

  const last = step === HIRE_STEPS.length - 1;
  const deptOptions = departments.filter((d) => !d.legalEntityId || d.legalEntityId === entity);
  const locOptions = locations.filter((l) => l.legalEntityId === entity);
  const lookup = <T extends { id: string; name: string }>(list: T[], id: unknown) => list.find((x) => x.id === id)?.name ?? '—';
  const structure = p.structures.find((s) => s.id === v.structureId);
  const shift = shifts?.find((x) => x.id === v.defaultShiftId);
  const FIELD_OF: Record<Kind, string> = { department: 'departmentId', location: 'locationId', shift: 'defaultShiftId' };
  const addOption = (kind: Kind) => {
    const n = newName.trim();
    if (!n) return;
    // A name already on the list is simply chosen, not added twice.
    const list: { id: string; name: string }[] = kind === 'department' ? deptOptions : kind === 'location' ? locOptions : (shifts ?? []);
    const same = list.find((x) => x.name.trim().toLowerCase() === n.toLowerCase());
    if (same) { set(FIELD_OF[kind], same.id); setErrors((e) => ({ ...e, [FIELD_OF[kind]]: '' })); setAdding(null); setNewName(''); return; }
    start(async () => {
      const ent = p.entities.find((x) => x.id === entity);
      const r = kind === 'department' ? await createDepartmentAction(n, null)
          : kind === 'location' ? await createLocationAction(n, entity, ent?.countryCode ?? 'IN', ent?.timezone ?? 'Asia/Kolkata')
            : await createShiftAction(n, shiftTimes.start, shiftTimes.end, shiftTimes.flex);
      if (!r.ok || !r.data) { setErrors((e) => ({ ...e, [FIELD_OF[kind]]: r.ok ? 'Could not add it' : (Object.values(r.fieldErrors ?? {})[0] ?? r.message) })); return; }
      const row = r.data as { id: string; name: string; code?: string; startTime?: string; endTime?: string };
      if (kind === 'department') setDepartments((d) => [...d, { id: row.id, name: row.name, code: null, parentId: null, legalEntityId: null, businessUnitId: null, headMembershipId: null, memberCount: 0 }]);
      else if (kind === 'location') setLocations((l) => [...l, { id: row.id, name: row.name, code: null, kind: 'office', legalEntityId: entity, timezone: ent?.timezone ?? '', city: null, region: null, countryCode: ent?.countryCode ?? '', latitude: null, longitude: null, geofenceRadiusM: null, addressLine: null, postalCode: null }]);
      else setShifts((x) => [...(x ?? []), { id: row.id, name: row.name, code: row.code ?? '', startTime: row.startTime ?? shiftTimes.start, endTime: row.endTime ?? shiftTimes.end, flexMinutes: shiftTimes.flex }]);
      set(FIELD_OF[kind], row.id);
      setErrors((e) => ({ ...e, [FIELD_OF[kind]]: '' }));
      setAdding(null);
      setNewName('');
    });
  };
  const PLACEHOLDER: Record<Kind, string> = { department: 'Customer Success', location: 'Pune plant', shift: 'Morning shift' };
  const mayAdd = (kind: Kind) => (kind === 'shift' ? p.canConfigureShifts : p.canManageOrg);
  const addInline = (kind: Kind) => mayAdd(kind) && (adding === kind ? (
    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
      <Input aria-label={`New ${kind} name`} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={kind === 'shift' ? 80 : 120} placeholder={PLACEHOLDER[kind]} autoFocus className="min-w-40 flex-1"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addOption(kind); } }} />
      {kind === 'shift' && (
        <>
          <Input aria-label="Shift starts" type="time" value={shiftTimes.start} onChange={(e) => setShiftTimes((t) => ({ ...t, start: e.target.value }))} className="w-28" />
          <span className="text-xs text-fg-subtle">to</span>
          <Input aria-label="Shift ends" type="time" value={shiftTimes.end} onChange={(e) => setShiftTimes((t) => ({ ...t, end: e.target.value }))} className="w-28" />
          <Select aria-label="Fixed or flexible" value={String(shiftTimes.flex)} onChange={(e) => setShiftTimes((t) => ({ ...t, flex: Number(e.target.value) }))} className="w-auto" data-testid="new-shift-flex">
            <option value="0">Fixed start</option>
            {[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>Flexible: start within {m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}
          </Select>
        </>
      )}
      <Button size="sm" onClick={() => addOption(kind)} loading={pending}>Add</Button>
      <Button size="sm" variant="ghost" onClick={() => { setAdding(null); setNewName(''); }}>Cancel</Button>
    </div>
  ) : (
    <button type="button" className="inline-flex items-center gap-1 justify-self-start text-xs font-medium text-accent hover:underline sm:col-span-2" onClick={() => { setAdding(kind); setNewName(''); }}>
      <Plus className="size-3.5" /> New {kind}
    </button>
  ));

  return (
    <FormFieldRules rules={managed}>
    <Dialog
      open={p.open}
      onClose={() => close(false)}
      size="lg"
      title={name ? `Add employee: ${name}` : 'Add employee'}
      description={savedAt ? `Draft saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. You can close this and finish later.` : 'Creates the employee record, their first job record and onboarding checklist. A SampCrew login is optional.'}
      footer={
        <div className="flex w-full items-center gap-2">
          {str(v.firstName).trim() && <Button variant="ghost" onClick={() => close(true)} disabled={pending}>Save and finish later</Button>}
          <span className="flex-1" />
          {step > 0 && <Button variant="secondary" onClick={() => go(step - 1)} disabled={pending}>Back</Button>}
          {last ? (
            <Button type="submit" form="hire-form" loading={pending} data-testid="hire-submit">{loginMode === 'welcome' ? <><Mail className="size-4" /> Send invitation</> : 'Add employee'}</Button>
          ) : (
            <Button onClick={() => go(step + 1)} loading={pending}>{step === 0 && matches && checkedKey === dupKey && matches.some((m) => !nameOnly(m)) ? 'This is a different person' : `Next: ${HIRE_STEPS[step + 1]}`}</Button>
          )}
        </div>
      }
    >
      <ol className="mb-5 flex flex-wrap gap-1.5" aria-label="Steps">
        {HIRE_STEPS.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => go(i)}
              disabled={i > reached || pending}
              aria-current={i === step ? 'step' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors',
                i === step ? 'border-accent bg-accent text-accent-fg' : i < step || i <= reached ? 'border-border bg-surface text-fg hover:bg-bg-subtle' : 'border-border text-fg-subtle',
              )}
            >
              <span className="font-mono">{i < step ? <Check className="size-3" /> : i + 1}</span> {label}
            </button>
          </li>
        ))}
      </ol>
      <form
        id="hire-form"
        noValidate
        onSubmit={(e) => { e.preventDefault(); if (last) submit(); else go(step + 1); }}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <h3 className="text-sm font-semibold sm:col-span-2">{HIRE_STEPS[step]}</h3>
        {error && <Alert tone="danger" className="sm:col-span-2">{error}</Alert>}

        {step === 0 && (
          <>
            {matches && matches.every(nameOnly) && (
              <Alert tone="info" title="Someone with this name already works here" className="sm:col-span-2">
                {matches.map((m) => `${m.displayName} (${m.employeeCode})`).join(', ')}. Names do not have to be unique: this person gets their own employee ID, so you can carry on.
              </Alert>
            )}
            {matches && !matches.every(nameOnly) && (
              <Alert tone="warning" title="This person may already have a record" className="sm:col-span-2">
                <ul className="mt-1 space-y-1">
                  {matches.map((m) => (
                    <li key={m.id}>
                      <Link href={`/employees/${m.id}`} target="_blank" className="font-medium text-accent hover:underline">{m.displayName}</Link>{' '}
                      <span className="font-mono text-xs">{m.employeeCode}</span> · {m.departmentName ?? 'No department'} · {m.status.replace('_', ' ')} · {m.reasons.join(', ')}
                    </li>
                  ))}
                </ul>
                <p className="mt-2">Check before going on. If this is someone new, continue.</p>
              </Alert>
            )}
            {p.canImport && <p className="text-xs text-fg-muted sm:col-span-2" data-testid="hire-import-link">
              Adding many people at once?{' '}
              <Link href="/imports/new?type=employees" className="font-medium text-accent hover:underline">Import employees from a spreadsheet</Link>
            </p>}
            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-[0.8125rem] font-medium">Who are you adding?</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {([['new_joiner', 'A new joiner', 'Joining now or on a date ahead. Gets the joining checklist.'], ['existing', 'Someone already working here', 'Add their record with their real joining date, employee code and leave balances.']] as const).map(([val, label, help]) => (
                  <label key={val} className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[0.8125rem]', (existing ? 'existing' : 'new_joiner') === val ? 'border-accent bg-accent/5' : 'border-border hover:bg-bg-subtle')}>
                    <input type="radio" name="joinedAs" value={val} checked={(existing ? 'existing' : 'new_joiner') === val} onChange={() => set('joinedAs', val)} className="mt-0.5 accent-[var(--accent)]" />
                    <span><span className="block font-medium text-fg">{label}</span><span className="block text-xs text-fg-subtle">{help}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field fieldKey="firstName" style={ord('firstName')} help={info('firstName')} label={lab('firstName', 'First name')} required hint={ruleHint('firstName')} error={errors.firstName}>{(f) => <Input {...f} name="firstName" placeholder={ph('firstName')} value={str(v.firstName)} onChange={(e) => set('firstName', e.target.value)} maxLength={80} autoFocus />}</Field>
            {show('lastName') && <Field fieldKey="lastName" style={ord('lastName')} help={info('lastName')} label={lab('lastName', 'Last name')} required={req('lastName')} hint={ruleHint('lastName')} error={errors.lastName}>{(f) => <Input {...f} name="lastName" placeholder={ph('lastName')} value={str(v.lastName)} onChange={(e) => set('lastName', e.target.value)} maxLength={80} />}</Field>}
            {show('preferredName') && <Field fieldKey="preferredName" style={ord('preferredName')} help={info('preferredName')} label={lab('preferredName', 'Preferred name')} required={req('preferredName')} error={errors.preferredName} hint={ruleHint('preferredName') ?? 'Shown across SampCrew instead of the first name'}>{(f) => <Input {...f} name="preferredName" placeholder={ph('preferredName')} value={str(v.preferredName)} onChange={(e) => set('preferredName', e.target.value)} maxLength={80} />}</Field>}
            {show('dateOfBirth') && <Field fieldKey="dateOfBirth" style={ord('dateOfBirth')} help={info('dateOfBirth')}
              label={lab('dateOfBirth', 'Date of birth')}
              required={req('dateOfBirth')}
              error={errors.dateOfBirth}
              hint={dobRange ? `With joining on ${joining}: born ${dobRange.min.slice(0, 4)} to ${dobRange.max} (at least ${MIN_WORKING_AGE} on joining)` : undefined}
            >
              {(f) => (
                <DatePicker
                  {...f}
                  name="dateOfBirth"
                  value={dob}
                  onChange={(x) => { set('dateOfBirth', x); setErrors((er) => ({ ...er, minorConfirmed: '' })); }}
                  min={dobRange?.min}
                  max={dobRange?.max ?? today}
                  openTo={joining ? addYears(joining, -25) : undefined}
                  calendarLabel="Choose date of birth"
                  autoComplete="off"
                />
              )}
            </Field>}
            {show('phone') && <Field fieldKey="phone" style={ord('phone')} help={info('phone')} label={lab('phone', 'Personal phone number')} required={req('phone')} error={errors.phone} hint={errors.phone ? undefined : ruleHint('phone') ?? (country === 'IN' || !country ? 'With the country code, such as +91 98201 23456' : `With the country code, or a local ${country} number`)}>
              {(f) => <Input {...f} name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} placeholder={ph('phone')} value={str(v.phone)} onChange={(e) => set('phone', e.target.value)} onBlur={() => { const m = phoneError(str(v.phone), country); if (m) setErrors((er) => ({ ...er, phone: m })); }} />}
            </Field>}
            {show('officePhone') && <Field fieldKey="officePhone" style={ord('officePhone')} help={info('officePhone')} label={lab('officePhone', 'Office phone number')} required={req('officePhone')} error={errors.officePhone} hint={errors.officePhone ? undefined : ruleHint('officePhone') ?? 'Optional. A desk or office mobile, different from the personal number'}>
              {(f) => <Input {...f} name="officePhone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} placeholder={ph('officePhone')} value={str(v.officePhone)} onChange={(e) => set('officePhone', e.target.value)} />}
            </Field>}
            {minor && (
              <div className="sm:col-span-2">
                <Alert tone="warning" title={`Under ${ADULT_AGE} on the joining date (age ${ageOn(dob, joining)})`}>
                  <p className="mb-2">Employing a minor is restricted by law: hours, kinds of work and paperwork. Check what applies before you go on.</p>
                  <Checkbox
                    name="minorConfirmed"
                    checked={v.minorConfirmed === true}
                    onChange={(e) => set('minorConfirmed', e.target.checked)}
                    label="I confirm they may be employed here, and their guardian's consent or work permit is on file"
                  />
                </Alert>
                {errors.minorConfirmed && <p className="mt-1 text-xs text-danger">{errors.minorConfirmed}</p>}
              </div>
            )}
            {show('workEmail') && <Field fieldKey="workEmail" style={ord('workEmail')} help={info('workEmail')}
              label={lab('workEmail', 'Work email')}
              required={req('workEmail')}
              error={errors.workEmail}
              hint={errors.workEmail ? undefined : ruleHint('workEmail') ?? (p.employeeForm?.enforceWorkEmailDomain && p.employeeForm.workEmailDomains.length ? `A company address ending in ${p.employeeForm.workEmailDomains.map((d) => `@${d}`).join(' or ')}. It is their SampCrew sign-in.` : 'Their company address, used to sign in to SampCrew. Not their personal email.')}
            >
              {(f) => (
                <Input {...f} name="workEmail" type="email" inputMode="email" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
                  placeholder={ph('workEmail', companyDomain ? `name@${companyDomain}` : 'name@yourcompany.com')} value={str(v.workEmail)} onChange={(e) => set('workEmail', e.target.value)} />
              )}
            </Field>}
            {show('personalEmail') && <Field fieldKey="personalEmail" style={ord('personalEmail')} help={info('personalEmail')} label={lab('personalEmail', 'Personal email')} required={req('personalEmail')} error={errors.personalEmail} hint={ruleHint('personalEmail') ?? 'Their own address, for contact outside work'}>
              {(f) => <Input {...f} name="personalEmail" type="email" inputMode="email" autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false} placeholder={ph('personalEmail')} value={str(v.personalEmail)} onChange={(e) => set('personalEmail', e.target.value)} />}
            </Field>}
            {show('workEmail') && !str(v.workEmail) && suggestedWorkEmail && (
              <p className="-mt-2 text-xs text-fg-muted sm:col-span-2">
                Work email like your colleagues&apos;?{' '}
                <button type="button" className="font-medium text-accent hover:underline" onClick={() => set('workEmail', suggestedWorkEmail)}>Use {suggestedWorkEmail}</button>
              </p>
            )}
            {show('gender') && <Field fieldKey="gender" style={ord('gender')} help={info('gender')} label={lab('gender', 'Gender')} required={req('gender')} hint={ruleHint('gender')} error={errors.gender}>
              {(f) => (
                <Select {...f} name="gender" value={str(v.gender)} onChange={(e) => set('gender', e.target.value)}>
                  <option value="">Not recorded</option>{HIRE_GENDER_OPTIONS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                </Select>
              )}
            </Field>}
            {(show('country') || show('state') || show('city') || show('postalCode') || show('address')) && (
              <fieldset className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-3" data-testid="hire-address">
                <legend className="mb-1 text-[0.8125rem] font-medium">Where they live</legend>
                {/* Country > State > City > PIN code from the predefined list (10 December 2026): a city picked first fills its state and country. */}
                <GeoAddressFields
                  countryAs="name" testId="hire-geo"
                  value={{ country: str(v.country), state: str(v.state), city: str(v.city), postalCode: str(v.postalCode) }}
                  onChange={(g) => setMany({ country: g.country, state: g.state, city: g.city, postalCode: g.postalCode })}
                  onProblems={setGeoProblems}
                  errors={{ country: errors.country, state: errors.state, city: errors.city, postalCode: errors.postalCode }}
                  fields={Object.fromEntries((['country', 'state', 'city', 'postalCode'] as const).map((k) => [k, show(k) ? { style: ord(k), help: info(k), label: lab(k, k === 'postalCode' ? 'PIN / postal code' : k === 'country' ? 'Country' : k === 'state' ? 'State' : 'City'), required: req(k), placeholder: ph(k) } : false]))}
                />
                {show('address') && <Field fieldKey="address" style={ord('address')} help={info('address')} label={lab('address', 'Full address')} required={req('address')} error={errors.address} className="sm:col-span-3">{(f) => <Input {...f} name="address" autoComplete="off" maxLength={200} placeholder={ph('address', 'House, street and area')} value={str(v.address)} onChange={(e) => set('address', e.target.value)} />}</Field>}
              </fieldset>
            )}
            {extraBlock('Personal details')}
            <div className="flex items-center gap-3 sm:col-span-2">
              {photoPreview
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={photoPreview} alt="" className="size-14 rounded-full object-cover" />
                : <span className="flex size-14 items-center justify-center rounded-full border border-dashed border-border text-fg-subtle"><Camera className="size-5" /></span>}
              <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-[0.8125rem] hover:bg-bg-subtle">
                {photo ? 'Change photo' : 'Add photo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  aria-label="Employee photo"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    if (!PHOTO_TYPES.includes(file.type) || file.size > MAX_PHOTO) { setErrors((x) => ({ ...x, photo: 'Use a PNG, JPEG or WebP image up to 5 MB' })); return; }
                    setErrors((x) => ({ ...x, photo: '' }));
                    setPhoto(file);
                    setPhotoPreview(URL.createObjectURL(file));
                  }}
                />
              </label>
              {photo && <button type="button" className="text-xs text-fg-subtle hover:text-danger" onClick={() => { setPhoto(null); setPhotoPreview(null); }}>Remove</button>}
              <span className="text-xs text-fg-subtle">{errors.photo ? <span className="text-danger">{errors.photo}</span> : 'Optional. PNG, JPEG or WebP up to 5 MB. Saved when the hire is completed.'}</span>
            </div>
          </>
        )}

        {step === 1 && (
          <>
            {show('dateOfJoining') && <Field fieldKey="dateOfJoining" style={ord('dateOfJoining')} help={info('dateOfJoining')}
              label={lab('dateOfJoining', 'Joining date')}
              required={req('dateOfJoining')}
              error={errors.dateOfJoining}
              hint={ruleHint('dateOfJoining') ?? (existing ? 'The day they first joined the company, on or before today' : dob ? `On or after ${earliestJoining(dob)}, when they turn ${MIN_WORKING_AGE}` : req('dateOfJoining') ? undefined : 'Left empty: today')}
            >
              {(f) => (
                <DatePicker
                  {...f}
                  name="dateOfJoining"
                  value={joining}
                  onChange={(x) => { set('dateOfJoining', x); setErrors((er) => ({ ...er, dateOfBirth: '' })); }}
                  min={dob ? earliestJoining(dob) : undefined}
                  max={existing ? today : undefined}
                  calendarLabel="Choose joining date"
                />
              )}
            </Field>}
            {show('legalEntityId') && <Field fieldKey="legalEntityId" style={ord('legalEntityId')} help={info('legalEntityId')} label={lab('legalEntityId', 'Legal entity')} required={req('legalEntityId')} hint={ruleHint('legalEntityId')} error={errors.legalEntityId}>
              {(f) => <Select {...f} name="legalEntityId" value={entity} onChange={(e) => set('legalEntityId', e.target.value)}>{p.entities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
            </Field>}
            {show('designationId') && <Field fieldKey="designationId" style={ord('designationId')} help={info('designationId')}
              label={lab('designationId', 'Designation')}
              required={req('designationId')}
              error={errors.designationName || errors.designationId}
              hint={designationIsNew ? `"${designationText}" is new: it is added to your designations with this hire` : ruleHint('designationId') ?? (designationMatch ? undefined : 'Pick from the list or type any title')}
            >
              {(f) => (
                <>
                  <Input {...f} name="designation" list="hire-designations" autoComplete="off" maxLength={120} placeholder={ph('designationId', 'e.g. Senior Accountant')} value={str(v.designation)}
                    onChange={(e) => { set('designation', e.target.value); setErrors((er) => ({ ...er, designationName: '', designationId: '' })); }} />
                  <datalist id="hire-designations">
                    {designationSuggestions.map((x) => <option key={x.name} value={x.name} label={x.note} />)}
                  </datalist>
                </>
              )}
            </Field>}
            {show('employmentType') && <Field fieldKey="employmentType" style={ord('employmentType')} help={info('employmentType')} label={lab('employmentType', 'Employment type')} required={req('employmentType')} hint={ruleHint('employmentType')} error={errors.employmentType}>
              {(f) => <Select {...f} name="employmentType" value={str(v.employmentType)} onChange={(e) => set('employmentType', e.target.value)}>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
            </Field>}
            {show('grade') && <Field fieldKey="grade" style={ord('grade')} help={info('grade')} label={lab('grade', 'Grade')} required={req('grade')} hint={ruleHint('grade')} error={errors.grade}>{(f) => <Input {...f} name="grade" placeholder={ph('grade')} value={str(v.grade)} onChange={(e) => set('grade', e.target.value)} maxLength={20} />}</Field>}
            <Field fieldKey="probationMonths" style={ord('probationMonths')} help={info('probationMonths')} label="Probation (months)" error={errors.probationMonths} hint="0 confirms them straight away">{(f) => <Input {...f} name="probationMonths" type="number" min={0} max={24} value={str(v.probationMonths)} onChange={(e) => set('probationMonths', e.target.value === '' ? '' : Number(e.target.value))} />}</Field>
            <Field fieldKey="employeeCode" style={ord('employeeCode')} help={info('employeeCode')}
              label="Employee ID"
              error={errors.employeeCode}
              hint={existing ? `The ID they already have.${nextCode ? ` Leave empty to give them ${nextCode}.` : ' Leave empty for the next ID in your series.'}` : nextCode ? `Leave empty to give them ${nextCode}, the next ID in your series, or type your own.` : 'Leave empty for the next ID in your series, or type your own.'}
            >
              {(f) => <Input {...f} name="employeeCode" autoComplete="off" maxLength={40} placeholder={nextCode ?? 'e.g. EMP-0042'} value={str(v.employeeCode)} onChange={(e) => set('employeeCode', e.target.value)} />}
            </Field>
            {p.leavePolicies && !existing && (
              <p className="text-xs text-fg-subtle sm:col-span-2" data-testid="hire-leave-rules">
                Leave is not entered for a new joiner. It follows the leave rules: none while on probation where a type says so, and the year&apos;s days credited when they are confirmed.{' '}
                <Link href="/leave/manage?tab=rules" target="_blank" className="font-medium text-accent hover:underline">Leave rules</Link>
              </p>
            )}
            {p.leavePolicies && existing && (
              <p className="text-xs text-fg-subtle sm:col-span-2" data-testid="hire-leave-later">
                Leave is not entered here. After the hire, set the days they have today in Leave management &gt; Quantities, or let the leave rules credit them.{' '}
                <Link href="/leave/manage?tab=quantities" target="_blank" className="font-medium text-accent hover:underline">Leave quantities</Link>
              </p>
            )}
            {existing && (
              <>
                <h4 className="mt-1 text-xs font-semibold uppercase tracking-wide text-fg-subtle sm:col-span-2">Already working here</h4>
                {Number(v.probationMonths) > 0 && (
                  <Field
                    label="Confirmed on"
                    error={errors.confirmationDate}
                    hint={str(v.confirmationDate) ? undefined : confirmedOn ? `Empty uses ${confirmedOn}, when their probation ended` : `Empty keeps them on probation until ${probationEnd}`}
                  >
                    {(f) => <DatePicker {...f} name="confirmationDate" value={str(v.confirmationDate)} onChange={(x) => set('confirmationDate', x)} min={joining || undefined} max={today} openTo={probationEnd ?? undefined} calendarLabel="Choose confirmation date" />}
                  </Field>
                )}
                <p className="text-[0.8125rem] text-fg-muted sm:col-span-2" data-testid="existing-status">
                  {joining ? (confirmedOn && confirmedOn <= today ? `Added as a confirmed employee (confirmed ${confirmedOn}).` : `Added as on probation until ${probationEnd ?? joining}.`) : 'Choose the joining date.'}
                  {' '}No joining checklist is started unless you pick one in Attendance &amp; access.
                </p>
                {p.availableAssets && (
                  <fieldset className="sm:col-span-2" data-testid="hire-assets">
                    <legend className="text-[0.8125rem] font-medium">Assets they already hold</legend>
                    <p className="mb-2 text-xs text-fg-subtle">Pick the company assets this person has today. Each is recorded as assigned to them from today and they are asked to acknowledge it.</p>
                    {p.availableAssets.length === 0 ? (
                      <p className="text-xs text-fg-muted">No assets are available to assign. Add them in Assets first, or assign them later from the asset.</p>
                    ) : (
                      <>
                        {p.availableAssets.length > 8 && <Input aria-label="Search available assets" placeholder="Search by code or name" value={assetQuery} onChange={(e) => setAssetQuery(e.target.value)} className="mb-2" />}
                        <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
                          {p.availableAssets
                            .filter((a) => handOver.includes(a.id) || !assetQuery.trim() || `${a.assetCode} ${a.name} ${a.category ?? ''}`.toLowerCase().includes(assetQuery.trim().toLowerCase()))
                            .slice(0, 60)
                            .map((a) => (
                              <Checkbox
                                key={a.id}
                                label={`${a.assetCode} · ${a.name}`}
                                description={a.category ?? undefined}
                                checked={handOver.includes(a.id)}
                                disabled={!handOver.includes(a.id) && handOver.length >= 20}
                                onChange={(e) => setHandOver((cur) => (e.target.checked ? [...cur, a.id] : cur.filter((x) => x !== a.id)))}
                              />
                            ))}
                        </div>
                        {handOver.length > 0 && <p className="mt-1 text-xs text-fg-muted">{handOver.length} selected{handOver.length >= 20 ? ' (20 at most here)' : ''}.</p>}
                      </>
                    )}
                  </fieldset>
                )}
              </>
            )}
            {extraBlock('Employment')}
          </>
        )}

        {step === 2 && (
          <>
            {show('departmentId') && <Field fieldKey="departmentId" style={ord('departmentId')} help={info('departmentId')} label={lab('departmentId', 'Department')} required={req('departmentId')} error={errors.departmentId || errors.departmentName}
              hint={departmentText && !deptOptions.some((d) => d.name.toLowerCase() === departmentText.toLowerCase()) ? `"${departmentText}" is new: it is added to your departments with this hire` : ruleHint('departmentId') ?? 'Pick from the list or type a new one'}>
              {(f) => (
                <>
                  <Input {...f} name="department" list="hire-departments" autoComplete="off" maxLength={120} placeholder={ph('departmentId', 'e.g. Market Research')} value={str(v.department)} onChange={(e) => { set('department', e.target.value); setErrors((er) => ({ ...er, departmentName: '' })); }} />
                  <datalist id="hire-departments">{deptOptions.map((d) => <option key={d.id} value={d.name} />)}</datalist>
                </>
              )}
            </Field>}
            {show('locationId') && <Field fieldKey="locationId" style={ord('locationId')} help={info('locationId')} label={lab('locationId', 'Location')} required={req('locationId')} hint={ruleHint('locationId')} error={errors.locationId}>
              {(f) => <Select {...f} name="locationId" value={str(v.locationId)} onChange={(e) => set('locationId', e.target.value)}><option value="">None</option>{locOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}
            </Field>}
            {show('locationId') && addInline('location')}
            <datalist id="hire-people">{p.managers.filter((m) => m.status !== 'exited').map((m) => <option key={m.id} value={`${m.firstName} ${m.lastName ?? ''}`.trim()} label={`${m.employeeCode}${m.workEmail ? ` · ${m.workEmail}` : ''}`} />)}</datalist>
            {show('managerEmployeeId') && <Field fieldKey="managerEmployeeId" style={ord('managerEmployeeId')} help={info('managerEmployeeId')} label={lab('managerEmployeeId', 'Reporting manager')} required={req('managerEmployeeId')} error={errors.managerEmployeeId || errors.managerName}
              hint={managerPick.person ? `Linked to ${legalOf(managerPick.person.id)} (${managerPick.person.code}): they will see this person on their team and approve their leave and attendance` : str(v.manager).trim() ? (managerPick.ambiguous.length > 1 ? 'More than one person has this name: add their employee ID, such as Name (EMP-001)' : 'Not in SampCrew yet: the name is kept as written') : ruleHint('managerEmployeeId') ?? 'Type their name, or pick someone from the list'}>
              {(f) => <Input {...f} name="manager" list="hire-people" autoComplete="off" maxLength={160} placeholder={ph('managerEmployeeId', 'e.g. Priya Nair')} value={str(v.manager)} onChange={(e) => { set('manager', e.target.value); setErrors((er) => ({ ...er, managerName: '' })); }} data-testid="hire-manager" />}
            </Field>}
            {show('hrManager') && <Field fieldKey="hrManager" style={ord('hrManager')} help={info('hrManager')} label={lab('hrManager', 'HR manager')} required={req('hrManager')} error={errors.hrManager || errors.hrManagerName}
              hint={hrPick.person ? `Linked to ${legalOf(hrPick.person.id)} (${hrPick.person.code}). Questions from the welcome email go to them` : str(v.hrManager).trim() ? (hrPick.ambiguous.length > 1 ? 'More than one person has this name: add their employee ID' : 'Not in SampCrew yet: the name is kept as written') : ruleHint('hrManager') ?? 'The HR person who looks after them'}>
              {(f) => <Input {...f} name="hrManager" list="hire-people" autoComplete="off" maxLength={160} placeholder={ph('hrManager', 'e.g. Meera Iyer')} value={str(v.hrManager)} onChange={(e) => { set('hrManager', e.target.value); setErrors((er) => ({ ...er, hrManagerName: '' })); }} data-testid="hire-hr-manager" />}
            </Field>}
            {p.tagSetup && <TagPicker setup={p.tagSetup} value={tagsOf(v.roleTags)} error={errors.roleTags} onChange={(t) => { set('roleTags', t); setErrors((er) => ({ ...er, roleTags: '' })); }} />}
            {extraBlock('Department & reporting')}
          </>
        )}

        {step === 3 && (
          <>
            {show('compensation') ? (
              <SalaryBreakupEditor
                components={salary.components}
                currency={salary.currency}
                lines={salaryLines}
                onLines={setSalaryLines}
                effectiveFrom={str(v.salaryFrom)}
                onEffectiveFrom={(d) => { set('salaryFrom', d); setErrors((e) => ({ ...e, 'compensation.effectiveFrom': '' })); }}
                payDayFrom={Number(v.payDayFrom) || salary.payDayFrom}
                payDayTo={Number(v.payDayTo) || salary.payDayTo}
                onPayDays={(from, to) => { set('payDayFrom', from); set('payDayTo', to); }}
                joining={joining || today}
                errors={errors}
                canSetUp={salary.canChange}
              />
            ) : (
              <p className="text-[0.8125rem] text-fg-muted sm:col-span-2">The salary breakup is not asked on this form. It can be added on the profile after the hire.</p>
            )}
            {p.canPay && p.structures.length > 0 && (
              <details className="rounded-xl border border-border p-3 sm:col-span-2" open={Boolean(str(v.structureId))}>
                <summary className="cursor-pointer text-[0.8125rem] font-medium">Payroll salary structure (optional)</summary>
                <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Salary structure" error={errors.structureId} hint="For payroll runs. The breakup above stays the HR record.">
                    {(f) => <Select {...f} name="structureId" value={str(v.structureId)} onChange={(e) => set('structureId', e.target.value)}><option value="">Set in Payroll later</option>{p.structures.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}
                  </Field>
                  {str(v.structureId) && (
                    <Field label="Annual CTC for payroll" error={errors.annualCtc} hint={hasSalary ? `Left empty: ${moneyLabel(salaryTotals.ctcAnnual, salary.currency)} from the breakup` : undefined}>
                      {(f) => <Input {...f} name="annualCtc" inputMode="decimal" value={str(v.annualCtc)} onChange={(e) => set('annualCtc', e.target.value)} />}
                    </Field>
                  )}
                  {structure && <p className="text-xs text-fg-muted sm:col-span-2">Splits into {structure.lines.map((l) => l.name).join(', ')}. Statutory deductions follow the structure&apos;s rules.</p>}
                </div>
              </details>
            )}
            {extraBlock('Compensation')}
          </>
        )}

        {step === 4 && p.onboardingOptions && (
          <div className="space-y-2 sm:col-span-2" data-testid="hire-onboarding-documents">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Documents {str(v.firstName).trim() || 'they'} should upload</h4>
            <p className="text-xs text-fg-subtle">Tick the documents to ask for. They are listed in the welcome email and in {str(v.firstName).trim() || 'their'}&apos;s portal; each upload comes back to HR to approve, and onboarding is complete when all are approved.</p>
            <DocumentPicker options={p.onboardingOptions} value={docsPicked} onChange={setDocsPicked} plain />
            <h4 className="pt-2 text-xs font-semibold uppercase tracking-wide text-fg-subtle">Files you already have</h4>
          </div>
        )}
        {step === 4 && (p.canDocs ? (
          <div className="space-y-3 sm:col-span-2">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-[0.8125rem] text-fg-muted hover:bg-bg-subtle">
              <FileUp className="size-4" /> Choose files (PDF, images, Word or text; up to 10 MB in total here)
              <input
                type="file"
                multiple
                className="sr-only"
                aria-label="Attach documents"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.docx"
                onChange={(e) => {
                  const add = [...(e.target.files ?? [])].map((file) => ({ file, category: /offer/i.test(file.name) ? 'offer_letter' : /contract/i.test(file.name) ? 'contract' : 'id_proof', title: file.name.replace(/\.[^.]+$/, ''), hrOnly: false }));
                  setDocs((d) => [...d, ...add].slice(0, 10));
                  e.target.value = '';
                }}
              />
            </label>
            {errors.documents && <p className="text-xs text-danger">{errors.documents}</p>}
            {docs.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {docs.map((d, i) => (
                  <li key={`${d.file.name}-${i}`} className="grid grid-cols-1 items-center gap-2 p-2 sm:grid-cols-[1fr_9rem_auto_auto]">
                    <Input value={d.title} onChange={(e) => setDocs((all) => all.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} aria-label={`Title for ${d.file.name}`} maxLength={200} />
                    <Select value={d.category} onChange={(e) => setDocs((all) => all.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))} aria-label={`Category for ${d.file.name}`}>
                      {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </Select>
                    <label className="flex items-center gap-1.5 text-xs text-fg-muted"><input type="checkbox" checked={d.hrOnly} onChange={(e) => setDocs((all) => all.map((x, j) => (j === i ? { ...x, hrOnly: e.target.checked } : x)))} /> HR only</label>
                    <button type="button" className="justify-self-end rounded p-1 text-fg-subtle hover:text-danger" onClick={() => setDocs((all) => all.filter((_, j) => j !== i))} aria-label={`Remove ${d.file.name}`}><X className="size-4" /></button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-fg-subtle">Files upload when the hire is completed. They are not kept in a saved draft, so attach them again if you finish later.</p>
          </div>
        ) : (
          <p className="text-[0.8125rem] text-fg-muted sm:col-span-2">Documents are added by HR from the profile after the hire.</p>
        ))}

        {step === 5 && (
          <>
            {p.canAttendance && (
              <>
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-subtle sm:col-span-2"><CalendarClock className="size-3.5" /> Working timing</h4>
                {shifts ? (
                  <Field label="Timing" error={errors.defaultShiftId} className="sm:col-span-2" hint={shift ? timingLabel(shift) : 'Rosters and day-by-day assignments still take priority'}>
                    {(f) => <Select {...f} name="defaultShiftId" value={str(v.defaultShiftId)} onChange={(e) => set('defaultShiftId', e.target.value)}><option value="">Location default</option>{shifts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.flexMinutes ? 'flexible, ' : ''}{x.startTime} to {x.endTime})</option>)}</Select>}
                  </Field>
                ) : null}
                {shifts && addInline('shift')}
              </>
            )}
            <WorkWeekPicker arrangement={arrangement} workingDays={workingDays} homeDays={homeDays} error={errors.schedule} companyOff={p.companyWeeklyOff?.days ?? null} companyLabel={p.companyWeeklyOff?.description ?? null}
              onChange={(x) => { set('arrangement', x.arrangement); set('workingDays', JSON.stringify(x.workingDays)); set('homeDays', JSON.stringify(x.homeDays)); setErrors((e) => ({ ...e, schedule: '' })); }} />
            {p.canAttendance && (p.devices ? (
              <>
                <EnrolmentRows rows={enrolments} setRows={setEnrolments} devices={p.devices} />
                {errors.attendanceEnrolments && <p className="text-xs text-danger sm:col-span-2">{errors.attendanceEnrolments}</p>}
              </>
            ) : (
              <p className="text-xs text-fg-muted sm:col-span-2">Web and mobile punching work from the joining date. Attendance machine enrolment numbers are added by someone who manages the machines.</p>
            ))}
            <h4 className="mt-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-fg-subtle sm:col-span-2"><KeyRound className="size-3.5" /> SampCrew access</h4>
            <fieldset className="grid grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-2" data-testid="hire-login">
              <legend className="sr-only">SampCrew login</legend>
              {p.loginsFull && <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-fg sm:col-span-2" data-testid="login-limit-reached">{p.loginsFull}</p>}
              {([['welcome', 'Send an invitation', 'A welcome email with their sign-in name (the work email) and a temporary password. They choose their own password at first sign-in.', Mail], ['none', 'Add without inviting', 'Keep the employee record only. Send the invitation later from their profile.', X]] as const).map(([key, title, body, Icon]) => {
                const off = key === 'welcome' && !!p.loginsFull;
                return (
                  <label key={key} className={cn('flex items-start gap-3 rounded-xl border p-3 text-[0.8125rem]', off ? 'cursor-not-allowed opacity-50' : 'cursor-pointer', loginMode === key ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-border hover:bg-bg-subtle')}>
                    <input type="radio" name="loginMode" value={key} checked={loginMode === key} disabled={off} onChange={() => set('loginMode', key)} className="mt-0.5 accent-[var(--accent)]" />
                    <Icon className="mt-0.5 size-4 text-fg-muted" aria-hidden />
                    <span><span className="block font-medium text-fg">{title}</span><span className="block text-xs text-fg-muted">{body}</span></span>
                  </label>
                );
              })}
              {errors.workEmail && <p className="text-xs text-danger sm:col-span-2">{errors.workEmail} <button type="button" className="text-accent hover:underline" onClick={() => setStep(0)}>Add it</button></p>}
            </fieldset>
            {/* Issue #147 (4 December 2026, Kunal): workspace access is not asked here. The login gets Employee Workspace
                access; more is given later from the profile (Logins & access). */}
            <p className="text-xs text-fg-muted sm:col-span-2" data-testid="hire-access-later">{loginMode === 'none' ? 'Workspace access comes with a login. Without one, they are an employee record only.' : 'Their login gets Employee Workspace access (attendance, leave, requests, payslips and the rest). Give more later from their profile, under Logins & access.'}</p>
            {extraBlock('Attendance & access')}
          </>
        )}

        {step === 6 && (
          <div className="grid gap-3 sm:col-span-2" data-testid="hire-review">
            <ReviewCard title="Personal details" icon={User} onEdit={() => setStep(0)} testId="review-personal" rows={[
              ['Name', name || null], ['Preferred name', str(v.preferredName) || null], ['Date of birth', dob ? `${dob} (${ageOn(dob, joining || today)} on joining)` : null],
              ['Gender', HIRE_GENDER_OPTIONS.find((g) => g.value === v.gender)?.label ?? null], ['Personal phone', str(v.phone) || null], ['Office phone', str(v.officePhone) || null],
              ['Work email (sign-in)', str(v.workEmail) || null], ['Personal email', str(v.personalEmail) || null],
              ['Address', [str(v.address), str(v.city), str(v.state), str(v.postalCode), str(v.country)].filter(Boolean).join(', ') || null], ['Photo', photo ? photo.name : null],
            ]} />
            <ReviewCard title="Employment" icon={Briefcase} onEdit={() => setStep(1)} rows={[
              ['Joining date', existing ? `${joining} (already working here)` : joining || today], ['Designation', designationMatch?.name ?? (designationText ? `${designationText} (new)` : null)],
              ['Employment type', TYPE_LABEL[str(v.employmentType)] ?? null], ['Probation', Number(v.probationMonths) ? `${v.probationMonths} months, until ${probationEnd}` : 'None: confirmed on joining'],
              ['Employee ID', str(v.employeeCode).trim() || (nextCode ? `${nextCode} (next in series)` : 'Next in series')], ['Legal entity', p.entities.length > 1 ? lookup(p.entities, v.legalEntityId) : null],
              ['Grade', str(v.grade) || null], ['Assets they hold', existing && handOver.length ? handOver.map((id) => p.availableAssets?.find((a) => a.id === id)?.assetCode ?? id).join(', ') : null],
            ]} />
            <ReviewCard title="Department & reporting" icon={Network} onEdit={() => setStep(2)} rows={[
              ['Department', departmentText ? `${departmentText}${deptOptions.some((d) => d.name.toLowerCase() === departmentText.toLowerCase()) ? '' : ' (new)'}` : null],
              ['Location', str(v.locationId) ? lookup(locations, v.locationId) : null],
              ['Reporting manager', str(v.manager).trim() ? (managerPick.person ? `${legalOf(managerPick.person.id)} (${managerPick.person.code})` : `${str(v.manager).trim()} (as written)`) : null],
              ['HR manager', str(v.hrManager).trim() ? (hrPick.person ? `${legalOf(hrPick.person.id)} (${hrPick.person.code})` : `${str(v.hrManager).trim()} (as written)`) : null],
              ['Special tags', tagsOf(v.roleTags).map((t) => t.label).join(', ') || null],
            ]} />
            <ReviewCard title="Compensation" icon={Wallet} onEdit={() => setStep(3)} testId="review-compensation" rows={hasSalary ? [
              ['Annual CTC', moneyLabel(salaryTotals.ctcAnnual, salary.currency)], ['Gross a month', moneyLabel(salaryTotals.grossMonthly, salary.currency)],
              ['Breakup', salaryLines.filter((l) => toMinor(l.monthly) > 0).map((l) => `${l.label} ${moneyLabel(toMinor(l.monthly), salary.currency)}`).join(' · ')],
              ['Effective from', str(v.salaryFrom) || joining || today], ['Paid', payWindowLabel(Number(v.payDayFrom) || salary.payDayFrom, Number(v.payDayTo) || salary.payDayTo).toLowerCase()],
              ['Payroll structure', structure ? structure.name : null],
            ] : [['Salary', 'Not entered: add it on the profile later']]} />
            <ReviewCard title="Documentation" icon={FileText} onEdit={() => setStep(4)} rows={[
              ['To upload', p.onboardingOptions ? (docsPicked.itemIds.length ? `${docsPicked.itemIds.length}: ${docsPicked.itemIds.map((id) => p.onboardingOptions!.items.find((i) => i.id === id)?.name).filter(Boolean).slice(0, 6).join(', ')}${docsPicked.itemIds.length > 6 ? ` and ${docsPicked.itemIds.length - 6} more` : ''}` : 'None asked for') : null],
              ['Files attached now', docs.length ? docs.map((d) => d.title || d.file.name).join(', ') : null],
            ]} />
            <ReviewCard title="Attendance & access" icon={CalendarClock} onEdit={() => setStep(5)} rows={[
              ['Timing', p.canAttendance ? (shift ? `${shift.name}: ${timingLabel(shift)}` : 'Location default') : null],
              ['Works', `${WORK_ARRANGEMENT_LABEL[arrangement]}${workingDays.length ? `, ${weekdaysLabel(workingDays)}` : ''}${arrangement === 'hybrid' && homeDays.length ? ` (home on ${weekdaysLabel(homeDays)})` : ''}`],
              ['Machine enrolment', enrolments.filter((x) => x.deviceUserId.trim()).map((x) => x.deviceUserId.trim()).join(', ') || null],
              ['SampCrew login', loginMode === 'welcome' ? `Invitation with a temporary password, sign-in ${str(v.workEmail) || '(work email)'}` : 'Not invited yet'],
            ]} />
            {p.offerTemplates && p.offerTemplates.length > 0 && (
              <HireOfferLetter templates={p.offerTemplates} hireDraftId={draftId} currency={salary.currency} onLetter={(l) => { offerLetterId.current = l?.id ?? null; setOfferLetter(l); }}
                prefillSalary={hasSalary ? salaryLines.filter((l) => toMinor(l.monthly) > 0).map((l) => ({ label: l.label, kind: l.kind, monthly: String(toMinor(l.monthly) / 100) })) : []} prefill={{
                letter_date: today, employee_name: name, first_name: str(v.firstName).trim(),
                address: [str(v.address), str(v.city), str(v.state), str(v.country)].map((x) => x.trim()).filter(Boolean).join(', '),
                designation: designationMatch?.name ?? designationText, department: departmentText,
                location: locations.find((l) => l.id === v.locationId)?.name ?? '', employment_type: TYPE_LABEL[str(v.employmentType)] ?? '',
                date_of_joining: joining || today,
                annual_ctc: hasSalary ? String(Math.round(salaryTotals.ctcAnnual / 100)) : str(v.annualCtc).replace(/[,\s]/g, ''),
                probation_months: String(Number(v.probationMonths ?? 0)),
                reporting_manager: managerPick.person ? legalOf(managerPick.person.id) : str(v.manager).trim(),
                acceptance_by: addDays(today, 7),
                company_name: p.entities.find((x) => x.id === entity)?.legalName || p.entities.find((x) => x.id === entity)?.name || p.companyName || '',
              }} />
            )}
            {extraFields.length > 0 && <ReviewCard title="More details" onEdit={() => setStep(0)} rows={extraFields.map((f) => [f.label, extraValues[f.key] === undefined || extraValues[f.key] === null || extraValues[f.key] === '' ? null : Array.isArray(extraValues[f.key]) ? (extraValues[f.key] as unknown[]).join(', ') : String(extraValues[f.key])])} />}
            {loginMode === 'welcome' && (
              <div className="rounded-xl border border-accent/30 bg-accent/5 p-4">
                <DeliveryChoice value={deliverTo} onChange={(d) => { set('deliverTo', d); setErrors((e) => ({ ...e, deliverTo: '' })); }} workEmail={str(v.workEmail)} personalEmail={str(v.personalEmail)} error={errors.deliverTo} />
                {offerLetter && (
                  <label className="mt-3 flex items-start gap-2.5 rounded-lg border border-border bg-surface p-3 text-[0.8125rem]" data-testid="hire-attach-offer">
                    <input type="checkbox" checked={attachOffer} onChange={(e) => setAttachOffer(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
                    <span>
                      <span className="block font-medium">Attach offer letter {offerLetter.code} as a PDF</span>
                      <span className="block text-xs text-fg-muted">{offerLetter.missing.length ? `Fill in ${offerLetter.missing.map((m) => m.label).join(', ')} in the letter first, or untick this.` : `On your letterhead, exactly as previewed. ${offerLetter.status === 'draft' ? 'It is made final as it is sent.' : ''}`}</span>
                    </span>
                  </label>
                )}
                <p className="mt-2 text-xs text-fg-muted">{attachOffer && offerLetter ? 'One email with the offer letter attached. ' : ''}The email welcomes {str(v.firstName).trim() || 'them'} to the company and gives their sign-in name ({str(v.workEmail) || 'the work email'}), a temporary password, how to sign in and set a new password, {docsPicked.itemIds.length ? `the ${docsPicked.itemIds.length} documents to upload` : 'what happens next'} and who to contact. {deliverTo === 'both' ? 'Each address gets its own copy.' : ''}</p>
              </div>
            )}
            {checkedKey === dupKey && matches === null && <p className="flex items-center gap-1.5 text-[0.8125rem] text-success"><Check className="size-3.5" /> No existing record matches this person.</p>}
            {checkedKey === dupKey && matches && (
              <p className="flex items-center gap-1.5 text-[0.8125rem] text-warning">
                <AlertTriangle className="size-3.5" /> May match {matches.map((m) => `${m.displayName} (${m.employeeCode})`).join(', ')}.{' '}
                <button type="button" className="text-accent hover:underline" onClick={() => setStep(0)}>Review</button>
              </p>
            )}
            {checkedKey !== dupKey && <p className="text-[0.8125rem] text-fg-subtle">Checking for an existing record…</p>}
          </div>
        )}
      </form>
    </Dialog>
    </FormFieldRules>
  );
}

type HireTag = { label: string; kind: RoleTagKind };
/** The tags kept in a draft, as tags (older drafts have none). */
const tagsOf = (raw: unknown): HireTag[] => (Array.isArray(raw) ? (raw as HireTag[]).filter((t) => t && typeof t.label === 'string' && t.label.trim()) : []);

/**
 * Special tags while adding someone (2 December 2026, Kunal): Founder, CEO, Managing Director, Director... Up to three,
 * shown next to their name everywhere and used for their box in the Organization Hierarchy. Pick from the company's
 * list or type a new one (the Super Workspace; it joins the list).
 */
function TagPicker({ setup, value, error, onChange }: { setup: NonNullable<Props['tagSetup']>; value: HireTag[]; error?: string; onChange: (t: HireTag[]) => void }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const add = (raw: string) => {
    const label = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!label) return;
    if (value.some((t) => t.label.toLowerCase() === label.toLowerCase())) { setText(''); return; }
    if (value.length >= MAX_ROLE_TAGS) { setNote(`Up to ${MAX_ROLE_TAGS} tags`); return; }
    const listed = setup.catalogue.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (!listed && setup.listOnly) { setNote('Pick a tag from your Super Workspace’s list'); return; }
    onChange([...value, listed ? { label: listed.label, kind: listed.kind } : { label, kind: roleKindOf(label) ?? 'member' }]);
    setText('');
    setNote(null);
  };
  const quick = setup.catalogue.filter((c) => !value.some((t) => t.label.toLowerCase() === c.label.toLowerCase())).slice(0, 8);
  return (
    <Field label="Special tag / designation" error={error || note || undefined}
      hint="For leaders and key people: Founder, CEO, Managing Director, Director. Up to three; they show next to the name everywhere and place them in the Organization Hierarchy.">
      {(f) => (
        <div className="grid gap-2" data-testid="hire-tags">
          {value.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Tags given">
              {value.map((t) => (
                <li key={t.label} className="inline-flex max-w-full items-center gap-1 rounded-full border border-accent/40 bg-accent-subtle px-2.5 py-0.5 text-xs font-medium text-accent">
                  <span className="truncate">{t.label}</span>
                  <span className="text-[0.625rem] text-fg-muted">{ROLE_TAG_STYLE[t.kind]?.label}</span>
                  <button type="button" className="ml-0.5 rounded-full p-0.5 hover:bg-accent/10" aria-label={`Remove ${t.label}`} onClick={() => onChange(value.filter((x) => x.label !== t.label))}><X className="size-3" aria-hidden /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex min-w-0 gap-2">
            <Input {...f} className="min-w-0 flex-1" list="hire-tag-list" autoComplete="off" maxLength={40} placeholder="e.g. Founder" value={text} disabled={value.length >= MAX_ROLE_TAGS} data-testid="hire-tag-input"
              onChange={(e) => { setText(e.target.value); setNote(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); } }} />
            <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={() => add(text)} disabled={!text.trim() || value.length >= MAX_ROLE_TAGS} data-testid="hire-tag-add"><Plus className="size-3.5" aria-hidden /> Add</Button>
          </div>
          <datalist id="hire-tag-list">{setup.catalogue.map((c) => <option key={c.label} value={c.label} />)}</datalist>
          {quick.length > 0 && value.length < MAX_ROLE_TAGS && (
            <div className="flex flex-wrap gap-1.5" aria-label="Quick picks">
              {quick.map((c) => <button key={c.label} type="button" onClick={() => add(c.label)} className="rounded-full border border-border px-2.5 py-0.5 text-xs text-fg-muted hover:border-accent hover:text-accent">+ {c.label}</button>)}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}
