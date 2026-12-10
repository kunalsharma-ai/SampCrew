/**
 * The spreadsheet attached for a bulk import (Kunal, 10 December 2026): it is checked before Upload turns on, and its
 * name, size and type are shown back so it is plain that a file is attached.
 */

/** Why this file cannot be uploaded, or null when it can. `verb` is "attach" or "upload", as the screen says it. */
export function importFileProblem(file: { name: string; size: number }, maxBytes: number, verb: 'attach' | 'upload' = 'upload'): string | null {
  const name = file.name.trim();
  if (/\.xls$/i.test(name)) return `This is an old Excel 97-2003 file (.xls). In Excel choose File > Save As > Excel Workbook (.xlsx), or CSV, and ${verb} that.`;
  if (!/\.(xlsx|csv)$/i.test(name)) return 'Attach an Excel workbook (.xlsx) or a CSV file';
  if (file.size === 0) return 'This file is empty. Check that it was saved, then attach it again.';
  if (file.size > maxBytes) return `The file is over ${formatFileSize(maxBytes)}. Split it into smaller files.`;
  return null;
}

/** 0 B, 512 B, 3.4 KB, 12 KB, 1.5 MB. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1).replace(/\.0$/, '') : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, '') : Math.round(mb)} MB`;
}

/** "Excel workbook" or "CSV file", from the name. */
export function importFileKind(name: string): string {
  return /\.csv$/i.test(name) ? 'CSV file' : /\.xlsx$/i.test(name) ? 'Excel workbook' : 'File';
}
