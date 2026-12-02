import type { FormSummary } from '@crew/contracts';
import { Badge, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import Link from '@/components/app-link';

/**
 * The forms a workspace uses, with their predefined fields (SampCrew's) and the special fields the company added.
 * Every form opens in Form management, the one place where fields are added, renamed, hidden or required.
 */
export function FormsTable({ forms }: { forms: FormSummary[] }) {
  if (!forms.length) return <p className="text-[0.8125rem] text-fg-muted">No forms here.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1" data-testid="forms-table">
      <Table aria-label="Forms">
        <THead><TR><TH>Form</TH><TH>Predefined fields</TH><TH>Special fields</TH><TH>Hidden</TH><TH>Required</TH><TH><span className="sr-only">Open</span></TH></TR></THead>
        <TBody>
          {forms.map((f) => (
            <TR key={f.key} data-testid={`form-row-${f.key}`}>
              <TD><div className="font-medium">{f.label}</div><div className="text-[0.6875rem] text-fg-subtle">{f.where}</div></TD>
              <TD className="tabular">{f.builtInFields - f.deletedFields}</TD>
              <TD>{f.customFields ? <Badge tone="success">{f.customFields} added</Badge> : <span className="text-fg-subtle">None</span>}</TD>
              <TD className="tabular">{f.hiddenFields || <span className="text-fg-subtle">0</span>}</TD>
              <TD className="tabular">{f.requiredFields}</TD>
              <TD><Link href={`/settings/forms?form=${f.key}`} className="whitespace-nowrap text-[0.75rem] font-medium text-accent hover:underline">Add or change fields</Link></TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

/** The tabs inside one workspace of the permission centre (links, so each tab has its own address). */
export function SectionTabs<T extends string>({ label, tabs, active }: { label: string; tabs: { key: T; label: string; href: string; testId: string }[]; active: T }) {
  return (
    <div className="-mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} role="tab" aria-selected={active === t.key} data-testid={t.testId}
          className={`shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-[0.8125rem] font-medium transition-colors ${active === t.key ? 'border-accent bg-accent-subtle text-accent' : 'border-border text-fg-muted hover:text-fg'}`}>{t.label}</Link>
      ))}
    </div>
  );
}
