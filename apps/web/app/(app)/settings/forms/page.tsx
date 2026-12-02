import { FORM_KEYS, type FormKey, type FormManagersView, type FormSummary, type FormView } from '@crew/contracts';
import { PageHeader } from '@crew/ui';
import type { Metadata } from 'next';
import { load, loadOptional } from '@/lib/api';
import type { Role } from '@/lib/types';
import { FieldsView } from './fields-view';
import { FormEditor } from './form-editor';
import { FormPicker } from './form-picker';
import { ManagersCard } from './managers-card';
import type { FieldHistory } from './types';

export const metadata: Metadata = { title: 'Form management' };

/**
 * Form management (issue #91, full control since 1 December 2026): one page for every form in SampCrew, at every
 * level. Pick a form, then rename, hide, delete, bring back, reorder and require its fields, write each field's help
 * line, placeholder and "i" text, and add new fields. Changes save at once and every form shows them straight away.
 * The Super Workspace manages forms and can hand Form management to any HR Workspace; others see the forms read-only.
 */
export default async function FormsPage({ searchParams }: { searchParams: Promise<{ form?: string }> }) {
  const { form } = await searchParams;
  const key: FormKey = (FORM_KEYS as readonly string[]).includes(form ?? '') ? (form as FormKey) : 'add_employee';
  const [forms, view, roles, managers] = await Promise.all([
    load<FormSummary[]>('/forms'),
    load<FormView>(`/forms/${key}`),
    loadOptional<Role[]>('/roles'),
    loadOptional<FormManagersView>('/forms/managers'),
  ]);
  const history = view.canChange && view.form.entity ? ((await loadOptional<FieldHistory[]>('/custom-fields/history')) ?? []) : [];
  return (
    <>
      <PageHeader
        title="Form management"
        description="Every form in SampCrew, for the Super Workspace, HR Workspaces and Employee Workspaces, in one place. Choose a form, then decide which fields it has, what they are called, which are required, their order and their “i” help. Changes save as you make them and show on the form straight away."
      />
      <div className="grid gap-6">
        {managers?.canChange && <ManagersCard view={managers} />}
        <div className="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <FormPicker forms={forms} current={key} />
          <div className="grid min-w-0 content-start gap-6" data-testid="form-manager" data-form={key}>
            {/* Keyed by form only: a save keeps the editor (and its "All changes saved" badge) in place. */}
            <FormEditor key={key} view={view} />
            {view.form.entity && (
              <FieldsView
                key={`${key}:fields`}
                fields={view.customFields}
                roles={(roles ?? []).map((r) => ({ key: r.key, name: r.name }))}
                history={history}
                entity={view.form.entity}
                formKey={key}
                readOnly={!view.canChange}
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
