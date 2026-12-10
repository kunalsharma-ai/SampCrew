import { describe, expect, it } from 'vitest';
import { formatFileSize, importFileKind, importFileProblem } from './import-file';

const MB = 1024 * 1024;

/** Bulk import: Upload turns on only for a usable attached file (Kunal, 10 December 2026). */
describe('importFileProblem', () => {
  it('accepts .xlsx and .csv files within the size limit', () => {
    expect(importFileProblem({ name: 'employees.xlsx', size: 2048 }, 10 * MB)).toBeNull();
    expect(importFileProblem({ name: 'Employees.CSV', size: 10 }, 10 * MB)).toBeNull();
  });
  it('explains an old .xls file in the words of the screen', () => {
    expect(importFileProblem({ name: 'old.xls', size: 10 }, MB, 'attach')).toMatch(/Excel 97-2003.*attach that\.$/);
    expect(importFileProblem({ name: 'old.xls', size: 10 }, MB)).toMatch(/upload that\.$/);
  });
  it('refuses other types, empty files and files over the limit', () => {
    expect(importFileProblem({ name: 'list.pdf', size: 10 }, MB)).toBe('Attach an Excel workbook (.xlsx) or a CSV file');
    expect(importFileProblem({ name: 'list.csv', size: 0 }, MB)).toMatch(/empty/);
    expect(importFileProblem({ name: 'list.csv', size: 11 * MB }, 10 * MB)).toBe('The file is over 10 MB. Split it into smaller files.');
  });
});

describe('formatFileSize', () => {
  it('shows bytes, KB and MB', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1024)).toBe('1 KB');
    expect(formatFileSize(3482)).toBe('3.4 KB');
    expect(formatFileSize(12 * 1024 + 300)).toBe('12 KB');
    expect(formatFileSize(1.5 * MB)).toBe('1.5 MB');
    expect(formatFileSize(25 * MB)).toBe('25 MB');
  });
});

describe('importFileKind', () => {
  it('names the kind of file', () => {
    expect(importFileKind('a.csv')).toBe('CSV file');
    expect(importFileKind('a.XLSX')).toBe('Excel workbook');
  });
});
