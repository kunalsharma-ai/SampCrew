'use client';
import type { ImportJobView, MissingTemplateColumn } from '@crew/contracts';
import { Alert, Button, Dialog } from '@crew/ui';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useState, useTransition } from 'react';
import { cancelImportAction } from './actions';

/** Optional columns listed before "and N more". */
const SHOWN = 12;

/**
 * The popup right after an upload when the file lacks columns of the template (3 December 2026, Kunal: "pop-up alert
 * while uploading if any column seems missing, give option to check and re-upload the sheet"). "Check and upload
 * again" cancels this upload, so nothing of it is kept, and lets the person attach the corrected file; "Continue"
 * goes on to matching the columns with what the file has.
 */
export function MissingColumnsDialog({ job, onReupload, onContinue }: { job: ImportJobView; onReupload: () => void; onContinue: () => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const missing = job.missingColumns ?? [];
  const required = missing.filter((c) => c.required);
  const optional = missing.filter((c) => !c.required);
  const shown = all ? optional : optional.slice(0, SHOWN);
  const reupload = () => start(async () => {
    setError(null);
    const r = await cancelImportAction(job.id);
    if (!r.ok) { setError(r.message); return; }
    onReupload();
  });
  return (
    <Dialog open onClose={reupload} size="lg" title={required.length ? 'Required columns are missing from your sheet' : 'Some template columns are missing from your sheet'}
      description={`${job.fileName}: ${missing.length} column${missing.length === 1 ? '' : 's'} of the template ${missing.length === 1 ? 'was' : 'were'} not found. Check the sheet and upload it again, or continue with the columns it has.`}
      footer={<>
        <Button variant="secondary" onClick={reupload} loading={pending} data-testid="missing-columns-reupload"><RefreshCw className="size-4" aria-hidden /> Check and upload again</Button>
        <Button onClick={onContinue} disabled={pending} data-testid="missing-columns-continue">Continue without them <ArrowRight className="size-4" aria-hidden /></Button>
      </>}>
      <div className="grid gap-4" data-testid="missing-columns">
        {error && <Alert tone="danger">{error}</Alert>}
        {required.length > 0 && (
          <Alert tone="danger" title="Required">
            <ColumnList columns={required} testId="missing-required" />
            <p className="mt-1.5">Without {required.length === 1 ? 'it' : 'them'} the rows cannot be imported unless another column of your sheet holds the same information (you can match it in the next step).</p>
          </Alert>
        )}
        {optional.length > 0 && (
          <div className="grid gap-1.5">
            <p className="text-[0.8125rem] font-medium">Optional columns not in your sheet</p>
            <ColumnList columns={shown} testId="missing-optional" />
            {optional.length > SHOWN && !all && <button type="button" className="justify-self-start text-xs font-medium text-accent hover:underline" onClick={() => setAll(true)}>Show all {optional.length}</button>}
            <p className="text-xs text-fg-muted">These are left empty for everyone in this file. A heading spelt differently is usually still recognised; you can match columns by hand in the next step.</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function ColumnList({ columns, testId }: { columns: MissingTemplateColumn[]; testId: string }) {
  return (
    <ul className="flex flex-wrap gap-1.5" data-testid={testId}>
      {columns.map((c) => <li key={c.key} className="rounded-full border border-current/20 px-2.5 py-0.5 text-xs">{c.label}</li>)}
    </ul>
  );
}
