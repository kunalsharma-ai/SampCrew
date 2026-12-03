'use client';
import { IMPORT_MAX_FILE_BYTES, IMPORT_JOB_MAX_ROWS, type ImportJobView } from '@crew/contracts';
import { Alert, Button, buttonClass, Dialog, cn } from '@crew/ui';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { uploadImportAction } from '../imports/actions';
import { MissingColumnsDialog } from '../imports/missing-columns';

const MAX_MB = IMPORT_MAX_FILE_BYTES / 1024 / 1024;
const STEPS = ['Attach your Excel or CSV', 'Match the columns', 'Check and preview', 'Import', 'Send invitations'];

/**
 * Import employees from the Employees page, beside Add employee (Kunal, 1 December 2026): attach an Excel or CSV file
 * here (drop it or choose it), download the template, then continue to matching the columns, the check and the import.
 */
export function ImportEmployeesButton({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // An upload missing columns of the template waits here for the person to re-upload or go on (3 December 2026).
  const [uploaded, setUploaded] = useState<ImportJobView | null>(null);
  const pick = (f: File | null | undefined) => {
    setError(null);
    if (!f) return;
    if (/\.xls$/i.test(f.name)) { setError('This is an old Excel 97-2003 file (.xls). In Excel choose File > Save As > Excel Workbook (.xlsx), or CSV, and attach that.'); return; }
    if (!/\.(xlsx|csv)$/i.test(f.name)) { setError('Attach an Excel workbook (.xlsx) or a CSV file'); return; }
    if (f.size > IMPORT_MAX_FILE_BYTES) { setError(`The file is over ${MAX_MB} MB. Split it into smaller files.`); return; }
    setFile(f);
  };
  const send = () => {
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    start(async () => {
      const r = await uploadImportAction(form, 'employees', null);
      if (r.ok && r.data) { if (r.data.missingColumns?.length) setUploaded(r.data); else router.push(`/imports/${r.data.id}`); }
      else if (!r.ok) setError(r.message);
    });
  };
  const close = () => { setOpen(false); setFile(null); setError(null); };
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)} data-testid="import-employees" className="border-accent/40 text-accent">
        <FileSpreadsheet className="size-4" aria-hidden /> Import from Excel
      </Button>
      <Dialog open={open} onClose={close} size="lg" title="Import employees from Excel"
        description="Add many people at once: attach an Excel (.xlsx) or CSV file with one person per row. Nothing is saved until you check and confirm."
        footer={<>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button onClick={send} disabled={!file} loading={pending} data-testid="import-employees-upload"><Upload className="size-4" aria-hidden /> Upload and check columns</Button>
        </>}>
        <div className="grid gap-4" data-testid="import-employees-dialog">
          <ol className="flex flex-wrap gap-2 text-xs" aria-label="Import steps">
            {STEPS.map((s, i) => (
              <li key={s} className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1', i === 0 ? 'border-accent bg-accent-subtle font-medium text-accent' : 'border-border text-fg-muted')}>
                <span className={cn('flex size-4 items-center justify-center rounded-full text-[0.625rem]', i === 0 ? 'bg-accent text-white' : 'bg-bg-subtle')}>{i + 1}</span>{s}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg-subtle px-4 py-3">
            <div className="text-[0.8125rem]">
              <p className="font-medium">Start from the template</p>
              <p className="text-xs text-fg-muted">The personal, contact, bank and identity columns (plus the date of joining), with a format row (required or optional, and how to write the value) and a sample row under the headings. Fill in your people below them; the format and sample rows are skipped. Job, salary, skills and education are added later on each profile.</p>
            </div>
            <a className={buttonClass('secondary', 'sm')} href="/import-template/employees" data-testid="import-employees-template"><Download className="size-3.5" aria-hidden /> Download the template</a>
          </div>
          {error && <Alert tone="danger">{error}</Alert>}
          <div
            role="button" tabIndex={0} data-testid="import-employees-dropzone"
            onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') input.current?.click(); }}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
            className={cn('flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors', over ? 'border-accent bg-accent-subtle' : file ? 'border-success bg-success/5' : 'border-border hover:border-accent')}
          >
            {file ? <CheckCircle2 className="size-9 text-success" aria-hidden /> : <FileSpreadsheet className="size-9 text-accent" aria-hidden />}
            {file
              ? <><span className="font-medium">{file.name}</span><span className="text-xs text-fg-muted">{(file.size / 1024).toFixed(0)} KB attached · click to choose another</span></>
              : <><span className="font-medium">Drop your Excel or CSV file here, or click to attach it</span><span className="text-xs text-fg-muted">.xlsx or .csv, up to {MAX_MB} MB and {IMPORT_JOB_MAX_ROWS.toLocaleString('en-IN')} rows. The first row holds the column headings.</span></>}
          </div>
          <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label="Excel or CSV file of employees" data-testid="import-employees-file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pick(e.target.files?.[0])} />
          <ul className="grid gap-1 text-xs text-fg-subtle" data-testid="import-how">
            <li>Your columns are matched for you. Columns SampCrew has no field for become new fields, so nothing you entered is lost.</li>
            <li>The check lists what is missing or cannot be used. A value that cannot be used is left out with a warning and the person is still imported; only a row without a name or joining date waits for you.</li>
            <li>New departments, job titles and work locations are added. Everyone you import is seen by every HR Workspace and the Super Workspace.</li>
          </ul>
        </div>
      </Dialog>
      {uploaded && (
        <MissingColumnsDialog job={uploaded}
          onReupload={() => { setUploaded(null); setFile(null); if (input.current) input.current.value = ''; setError('Upload cancelled. Add the missing columns to your sheet, then attach it again.'); }}
          onContinue={() => router.push(`/imports/${uploaded.id}`)} />
      )}
    </>
  );
}
