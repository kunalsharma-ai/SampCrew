'use client';
import { Button, cn } from '@crew/ui';
import { CheckCircle2, FileSpreadsheet, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatFileSize, importFileKind, importFileProblem } from '@/lib/import-file';

const ACCEPT = '.xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Attach the spreadsheet for a bulk import (Kunal, 10 December 2026). Before a file is attached: a drop zone. Once one
 * is attached: a green "File attached" card with its name, size and type and Replace / Remove buttons, so it is plain
 * that the file is in and the Upload button (which the parent keeps off while `file` is null) is now on.
 *
 * `testId` keeps the screens' own test ids: `${testId}-dropzone` and `${testId}-file` (the hidden input).
 */
export function ImportFilePicker({ file, onFile, onError, maxBytes, verb, testId, inputLabel, emptyTitle, emptyHint, disabled }: {
  file: File | null;
  onFile: (file: File | null) => void;
  onError: (message: string | null) => void;
  maxBytes: number;
  verb: 'attach' | 'upload';
  testId: string;
  inputLabel: string;
  emptyTitle: string;
  emptyHint: string;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // Once the file is removed (here, by Cancel or by "check and upload again") the same file can be chosen again: an
  // input still holding it would fire no change event.
  useEffect(() => { if (!file && input.current) input.current.value = ''; }, [file]);
  const choose = () => { if (!disabled) input.current?.click(); };
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    const problem = importFileProblem(f, maxBytes, verb);
    onError(problem);
    if (problem) { if (input.current) input.current.value = ''; return; }
    onFile(f);
  };
  const drop = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (!disabled) setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); if (!disabled) pick(e.dataTransfer.files?.[0]); },
  };
  return (
    <>
      {file ? (
        <div
          {...drop} role="status" aria-live="polite" data-testid="attached-file"
          className={cn('flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3.5 transition-colors', over ? 'border-accent bg-accent-subtle' : 'border-success bg-success-subtle')}
        >
          <span className="relative shrink-0">
            <FileSpreadsheet className="size-9 text-success" aria-hidden />
            <CheckCircle2 className="absolute -bottom-1 -right-1 size-4 rounded-full bg-surface text-success" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-success" data-testid="attached-file-ack">File attached · ready to upload</p>
            <p className="truncate font-medium" title={file.name} data-testid="attached-file-name">{file.name}</p>
            <p className="text-xs text-fg-muted" data-testid="attached-file-meta">{formatFileSize(file.size)} · {importFileKind(file.name)}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" onClick={choose} disabled={disabled} data-testid="attached-file-replace"><RefreshCw className="size-3.5" aria-hidden /> Replace</Button>
            <Button size="sm" variant="ghost" onClick={() => { onError(null); onFile(null); }} disabled={disabled} data-testid="attached-file-remove" aria-label={`Remove ${file.name}`}><Trash2 className="size-3.5" aria-hidden /> Remove</Button>
          </div>
        </div>
      ) : (
        <div
          {...drop} role="button" tabIndex={0} data-testid={`${testId}-dropzone`}
          onClick={choose} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }}
          className={cn('flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors', over ? 'border-accent bg-accent-subtle' : 'border-border hover:border-accent')}
        >
          <FileSpreadsheet className="size-9 text-accent" aria-hidden />
          <span className="font-medium">{emptyTitle}</span>
          <span className="text-xs text-fg-muted">{emptyHint}</span>
        </div>
      )}
      {/* Outside the drop zone, so the zone is not a button with a control inside it; the zone and Replace open it. */}
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label={inputLabel} data-testid={`${testId}-file`} accept={ACCEPT} onChange={(e) => pick(e.target.files?.[0])} />
    </>
  );
}

/** The line beside Upload: why it is off, or which file it will send. */
export function UploadReadyHint({ file }: { file: File | null }) {
  return file
    ? <span className="text-xs text-success" data-testid="upload-ready">Ready to upload {file.name}</span>
    : <span className="text-xs text-fg-muted" data-testid="upload-waiting">Attach a file to turn on Upload</span>;
}
