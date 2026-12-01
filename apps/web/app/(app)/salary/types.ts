import type { SalaryPermissionKey, SalaryPolicy, SalaryProfile, SalaryStatement, PayslipEmailTemplate } from '@crew/contracts';

export type Can = Record<SalaryPermissionKey, boolean>;
export interface SalaryAccessView { level: 'super' | 'hr' | 'employee'; employeeId: string | null; can: Can }

export interface EmailState { status: string; to: string | null; sentAt: string | null; error: string | null; history: { at: string; to: string | null; status: string; resend?: boolean; reason?: string | null; error?: string }[] }

export interface MonthView {
  id: string | null; live: boolean; month: string; monthLabel: string; statement: SalaryStatement | null; exceptions: string[]; payDate: string | null; category: string | null;
  status: string; holdReason?: string | null; cycleStatus: string | null; cycleStatusLabel: string | null; final?: boolean; paymentStatus: string; paymentStatusLabel: string;
  paidOn?: string | null; paymentReference?: string | null; payslipNumber: string | null; payslipGeneratedAt?: string | null; email: EmailState | null; calculatesOn?: string;
}

export interface PersonSalary {
  employee: { id: string; name: string; code: string | null; department: string | null; designation: string | null; dateOfJoining: string | null; status: string; category: string; categoryLabel: string; hasPersonalEmail: boolean; emailMasked: string | null };
  months: { month: string; label: string; calculated: boolean }[];
  selected: MonthView;
  history: { id: string; month: string; monthLabel: string; gross: string; deductions: string; net: string; currency: string; payDate: string; status: string; cycleStatus: string | null; paymentStatus: string; paidOn: string | null }[];
  structure: { effectiveFrom: string; currency: string; lines: { key: string; label: string; kind: string; kindLabel: string; monthly: string }[]; totals: { grossMonthly: string; ctcMonthly: string; deductionsMonthly: string; takeHomeMonthly: string } } | null;
  nextPayment: { month: string; date: string; day: number; source: string };
  adjustments: { id: string; kind: string; label: string; amount: string; reason: string }[];
  self: boolean;
}

export interface PayslipRow {
  id: string; month: string; monthLabel: string; employeeId: string; name: string; code: string; payslipNumber: string | null; generatedAt: string | null; gross: string; deductions: string; net: string;
  currency: string; payDate: string; paymentStatus: string; paymentStatusLabel: string; paidOn: string | null; email: EmailState;
}

export interface CycleStatement {
  id: string; employeeId: string; name: string; code: string; department: string | null; designation: string | null; category: string; categoryLabel: string; status: string; holdReason: string | null;
  payDate: string; gross: string; deductions: string; net: string; employer: string; pf: string; esi: string; leaveDeduction: string; paidDays: string; deductibleDays: string; pfApplies: boolean; esiApplies: boolean;
  currency: string; paymentStatus: string; paymentStatusLabel: string; paymentReference: string | null; paidOn: string | null; payslipNumber: string | null; emailStatus: string; emailTo: string | null;
  emailSentAt: string | null; emailError: string | null; exceptions: string[]; warnings: string[];
}

export interface CycleView {
  month: string; monthLabel: string; canGenerate: boolean; autoDate: string;
  cycle: null | { id: string; status: string; statusLabel: string; employees: number; exceptionCount: number; totals: Record<string, string>; generatedAt: string | null; automatic: boolean; finalisedAt: string | null; history: { at: string; byName?: string; action: string; from?: string; to?: string; note: string | null }[]; policyEffectiveFrom: string };
  stages: { key: string; label: string; state: 'waiting' | 'current' | 'done'; by?: string | null; at?: string | null }[];
  statements: CycleStatement[];
  can?: { recalculate: boolean; next: { to: string; label: string; allowed: boolean } | null; sendBack: boolean; hold: boolean; adjust: boolean; pay: boolean; email: boolean; export: boolean };
}

export interface CycleRow { id: string; month: string; monthLabel: string; status: string; statusLabel: string; employees: number; exceptions: number; totals: Record<string, string>; generatedAt: string | null; finalisedAt: string | null }

export interface EmployeesView {
  month: string; monthLabel: string; cycleStatus: string | null; cycleStatusLabel: string | null; departments: { id: string; name: string }[]; designations: { id: string; name: string }[]; can: Can;
  rows: { id: string; name: string; code: string | null; department: string | null; designation: string | null; category: string; categoryLabel: string; currency: string; grossMonthly: string | null; effectiveFrom: string | null; pfApplies: boolean; esiApplies: boolean; payDate: string; statement: { id: string; status: string; net: string; gross: string; deductions: string; paymentStatus: string; emailStatus: string } | null; payrollStatus: string }[];
}

export interface PolicyView {
  id: string | null; effectiveFrom: string; policy: SalaryPolicy; updatedAt: string | null; updatedBy: string | null; isDefault: boolean;
  versions: { id: string; effectiveFrom: string; note: string | null; updatedAt: string | null; updatedBy: string | null }[];
  components: { key: string; label: string; kind: string; enabled: boolean }[]; departments: { id: string; name: string }[]; categories: { key: string; label: string }[]; can: Can;
}

export interface ProfileView {
  profile: SalaryProfile;
  revisions: { id: string; effectiveFrom: string; currency: string; lines: { key: string; label: string; kind: string; monthly: string }[]; note: string | null; totals: { grossMonthly: string; ctcMonthly: string; takeHomeMonthly: string }; createdBy: string | null; createdAt: string | null }[];
  audit: { action: string; by: string; at: string | null; changes: Record<string, unknown>; metadata: Record<string, unknown> }[];
  can: { edit: boolean; revise: boolean; adjust: boolean; hold: boolean };
}

export interface TemplateView { template: PayslipEmailTemplate; updatedAt: string | null; defaults: PayslipEmailTemplate; canEdit: boolean }

export interface ReportRow {
  id: string; month: string; monthLabel: string; employeeId: string; code: string; name: string; department: string | null; category: string; categoryLabel: string; currency: string;
  gross: string; net: string; deductions: string; pf: string; esi: string; leaveDeduction: string; allowances: string; employer: string; paidDays: string; revision: boolean; payrollStatus: string; paymentStatus: string; paidOn: string | null;
}
