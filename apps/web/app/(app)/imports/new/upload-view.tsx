'use client';
import type { ImportJobView } from '@crew/contracts';
import { Alert, Button, buttonClass, Card, CardBody, CardHeader, Field, Select, cn } from '@crew/ui';
import { Download, Upload } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ImportFilePicker, UploadReadyHint } from '@/components/import-file-picker';
import { uploadImportAction } from '../actions';
import { MissingColumnsDialog } from '../missing-columns';

const STEPS = ['Upload', 'Match columns', 'Check and preview', 'Import', 'Report'];

export function ImportSteps({ at }: { at: number }) {
  return (
    <ol className="flex flex-wrap gap-2 text-[0.8125rem]" aria-label="Import steps">
      {STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined} className={cn('flex items-center gap-2 rounded-full border px-3 py-1', i === at ? 'border-accent bg-accent-subtle font-medium text-accent' : i < at ? 'border-border text-fg' : 'border-border text-fg-muted')}>
          <span className={cn('flex size-5 items-center justify-center rounded-full text-xs', i <= at ? 'bg-accent text-white' : 'bg-bg-subtle')}>{i + 1}</span>{s}
        </li>
      ))}
    </ol>
  );
}

export function UploadView({ type, list, lists, maxMb, maxRows }: { type: string; list: string | null; lists: { key: string; label: string }[]; maxMb: number; maxRows: number }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // An upload missing columns of the template waits here for the person to re-upload or go on (3 December 2026).
  const [uploaded, setUploaded] = useState<ImportJobView | null>(null);
  const send = () => {
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    start(async () => {
      const r = await uploadImportAction(form, type, list);
      if (r.ok && r.data) { if (r.data.missingColumns?.length) setUploaded(r.data); else router.push(`/imports/${r.data.id}`); }
      else if (!r.ok) setError(r.message);
    });
  };
  return (
    <div className="grid gap-6">
      <ImportSteps at={0} />
      <Card>
        <CardHeader title="Upload your file" description={`Excel (.xlsx) or CSV, up to ${maxMb} MB and ${maxRows.toLocaleString('en-IN')} rows. The first row must hold the column headings. Nothing is saved to your records yet.`}
          action={<a className={buttonClass('secondary', 'sm')} href={`/import-template/${type}${list ? `?list=${list}` : ''}`}><Download className="size-3.5" aria-hidden /> Download the template</a>} />
        <CardBody className="grid gap-4">
          {lists.length > 0 && (
            <Field label="List" hint="Where the values go">{(p) => (
              <Select {...p} value={list ?? ''} onChange={(e) => router.push(`/imports/new?type=${type}&list=${e.target.value}`)}>
                {lists.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
              </Select>
            )}</Field>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <ImportFilePicker file={file} onFile={setFile} onError={setError} maxBytes={maxMb * 1024 * 1024} verb="upload" disabled={pending}
            testId="import" inputLabel="Spreadsheet to import (.xlsx or .csv)"
            emptyTitle="Drop your file here, or click to choose it" emptyHint=".xlsx or .csv" />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={send} disabled={!file} loading={pending} data-testid="import-upload"><Upload className="size-4" aria-hidden /> Upload and match columns</Button>
            <UploadReadyHint file={file} />
          </div>
        </CardBody>
      </Card>
      {uploaded && (
        <MissingColumnsDialog job={uploaded}
          onReupload={() => { setUploaded(null); setFile(null); setError('Upload cancelled. Add the missing columns to your sheet, then upload it again.'); }}
          onContinue={() => router.push(`/imports/${uploaded.id}`)} />
      )}
    </div>
  );
}
