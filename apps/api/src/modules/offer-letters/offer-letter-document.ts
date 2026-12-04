import {
  OFFER_DEFAULT_DESIGN,
  offerLetterFileName,
  renderOfferBlocks,
  type OfferClause,
  type OfferDesignImageView,
  type OfferSalaryLine,
  type OfferTemplateDesignView,
} from '@crew/contracts';
import type { TenantTx } from '../../platform/database/mongo.service';
import type { StorageService } from '../../platform/storage/storage.service';
import { renderOfferDocx, renderOfferPdf } from './offer-letter-files';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/** A template's stored design (with storage keys) as people see it (without them), defaults filled in. */
export function designView(raw: Doc | null | undefined): OfferTemplateDesignView {
  const d = raw ?? {};
  const image = (x: Doc | null | undefined): OfferDesignImageView | null =>
    x?.key ? { fileName: x.fileName ?? 'picture', contentType: x.contentType === 'image/jpeg' ? 'image/jpeg' : 'image/png', widthMm: Number(x.widthMm) || 60, heightMm: Number(x.heightMm) || 20, align: x.align ?? 'left' } : null;
  return {
    letterhead: d.letterhead?.key ? { fileName: d.letterhead.fileName ?? 'letterhead.pdf' } : null,
    header: image(d.header),
    footer: image(d.footer),
    footerText: d.footerText ?? null,
    marginTopMm: Number(d.marginTopMm) || OFFER_DEFAULT_DESIGN.marginTopMm,
    marginBottomMm: Number(d.marginBottomMm) || OFFER_DEFAULT_DESIGN.marginBottomMm,
    showCompanyName: d.showCompanyName !== false,
    importedFrom: d.importedFrom ?? null,
  };
}

export async function readStored(storage: StorageService, key: string): Promise<Buffer> {
  const { stream } = await storage.open(key);
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function designFiles(storage: StorageService, raw: Doc | null | undefined) {
  const d = raw ?? {};
  const get = async (k: string | undefined) => (k ? readStored(storage, k).catch(() => null) : null);
  const [letterhead, header, footer] = await Promise.all([get(d.letterhead?.key), get(d.header?.key), get(d.footer?.key)]);
  return { letterhead, header, footer };
}

async function companyOf(tx: TenantTx, values: Record<string, string>) {
  if (values.company_name) return values.company_name;
  const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1 } });
  return (tenant?.name as string | undefined) ?? '';
}

/**
 * A letter's PDF or Word file exactly as it is issued: its own wording, details, salary breakdown and clauses, on its
 * template's letterhead. A draft is marked DRAFT unless `asIssued` (the copy attached to the email, made final first).
 */
export async function offerLetterFile(tx: TenantTx, storage: StorageService, row: Doc, format: 'pdf' | 'docx' = 'pdf') {
  const template = await tx.collection('offer_letter_templates').findOne({ id: row.template_id });
  const values = (row.values ?? {}) as Record<string, string>;
  const design = designView(template?.design);
  const company = await companyOf(tx, values);
  const blocks = renderOfferBlocks(row.body, values, { salary: (row.salary ?? []) as OfferSalaryLine[], clauses: (row.clauses ?? []) as OfferClause[], currency: row.currency ?? 'INR' });
  const title = row.title as string;
  const fileName = offerLetterFileName({ values, code: row.code, status: row.status }, format);
  if (format === 'docx') return { content: renderOfferDocx({ title, code: row.code, company, blocks, design, draft: row.status === 'draft' }), fileName, company };
  const content = await renderOfferPdf({
    title, code: row.code, company, blocks, design, files: await designFiles(storage, template?.design),
    watermark: row.status === 'draft' ? 'DRAFT' : null, showCode: true,
  });
  return { content, fileName, company };
}

/** Sample details for a template preview, so HR sees the letterhead and wording filled in before using it. */
export const SAMPLE_VALUES: Record<string, string> = {
  employee_name: 'Asha Verma', first_name: 'Asha', address: '12 MG Road, Indiranagar, Bengaluru 560038', designation: 'Senior Software Engineer',
  department: 'Engineering', location: 'Bengaluru office', employment_type: 'Full time', probation_months: '6', reporting_manager: 'Rahul Mehta',
};
export const SAMPLE_SALARY: OfferSalaryLine[] = [
  { label: 'Basic', kind: 'earning', monthly: '40000' }, { label: 'House rent allowance', kind: 'earning', monthly: '16000' },
  { label: 'Special allowance', kind: 'earning', monthly: '19000' }, { label: 'Performance bonus', kind: 'variable', monthly: '5000' },
  { label: 'Employer PF', kind: 'benefit', monthly: '1800' }, { label: 'Provident fund', kind: 'deduction', monthly: '1800' },
  { label: 'Professional tax', kind: 'deduction', monthly: '200' },
];

/** A template filled with sample details, marked SAMPLE. */
export async function templatePreviewPdf(tx: TenantTx, storage: StorageService, template: Doc) {
  const today = new Date().toISOString().slice(0, 10);
  const plus = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1, currency: 1 } });
  const values: Record<string, string> = {
    ...SAMPLE_VALUES, letter_date: today, date_of_joining: plus(21), acceptance_by: plus(7), company_name: (tenant?.name as string | undefined) ?? 'Your company',
    signatory_name: template.signatory_name ?? '', signatory_title: template.signatory_title ?? '',
  };
  const clauses = ((template.clauses ?? []) as OfferClause[]);
  const blocks = renderOfferBlocks(template.body, values, { salary: SAMPLE_SALARY, clauses, currency: tenant?.currency ?? 'INR' });
  return renderOfferPdf({
    title: template.title, code: 'Sample', company: values.company_name!, blocks, design: designView(template.design), files: await designFiles(storage, template.design),
    watermark: 'SAMPLE', showCode: false,
  });
}
