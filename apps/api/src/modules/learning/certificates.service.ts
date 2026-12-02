import { Inject, Injectable } from '@nestjs/common';
import { type CertificateSettings, certificateSettingsInput, type CertificateVerification } from '@crew/contracts';
import type { Readable } from 'node:stream';
import { AuditService } from '../../platform/audit/audit.service';
import { AuthzService } from '../../platform/authz/authz.service';
import { APP_CONFIG, type AppConfig } from '../../platform/config/config';
import { MongoService as DatabaseService, type TenantTx } from '../../platform/database/mongo.service';
import { Errors } from '../../platform/http/errors';
import { StorageService } from '../../platform/storage/storage.service';
import { displayName } from '../employees/employee-view';
import { type CertificateData, renderCertificate } from './certificate-pdf';
import { learningAccess } from './learning-access';
import { type Doc, ownEnrolment } from './learning-common';
import { issueCertificate, loadLearningSettings } from './learning-links';

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const HEX = /^#[0-9a-fA-F]{6}$/;

async function readAll(stream: Readable, max = 5 * 1024 * 1024): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += (chunk as Buffer).length;
    if (size > max) throw new Error('image too large');
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}

/**
 * Branded completion certificates: the PDF a learner (or HR, for the people they may report on) downloads, the public
 * page anyone can open from the QR code to confirm a certificate is genuine, and revoking one that was issued by
 * mistake. Every certificate carries the company's own name, logo, colours and signatory from the Learning settings.
 */
@Injectable()
export class CertificatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly authz: AuthzService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  verifyUrl(code: string) {
    return `${(this.config.WEB_PUBLIC_URL ?? '').replace(/\/+$/, '')}/certificates/${code}`;
  }

  private async image(tx: TenantTx, fileId: string | null): Promise<{ bytes: Buffer; type: string } | null> {
    if (!fileId) return null;
    const f = await tx.collection('learning_files').findOne({ id: fileId, purpose: 'branding' });
    if (!f) return null;
    try {
      const { stream } = await this.storage.open(f.storage_key as string);
      return { bytes: await readAll(stream), type: f.type as string };
    } catch {
      return null;
    }
  }

  /** The company's logo for certificates: the one set in Learning, else the email-signature logo. */
  private async logo(tx: TenantTx, c: CertificateSettings) {
    const own = await this.image(tx, c.logoFileId);
    if (own) return own;
    const sig = await tx.collection('signature_settings').findOne({}, { projection: { logo_key: 1, logo_content_type: 1 } });
    if (!sig?.logo_key || !['image/png', 'image/jpeg'].includes(sig.logo_content_type as string)) return null;
    try {
      const { stream } = await this.storage.open(sig.logo_key as string);
      return { bytes: await readAll(stream), type: sig.logo_content_type as string };
    } catch {
      return null;
    }
  }

  /** Everything a certificate PDF needs, from the frozen certificate record and the current design. */
  private async data(tx: TenantTx, cert: Doc, design?: CertificateSettings): Promise<CertificateData> {
    const c = design ?? (await loadLearningSettings(tx)).certificate;
    const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1, brand_color: 1 } });
    const sig = await tx.collection('signature_settings').findOne({}, { projection: { brand_color: 1 } });
    const primary = c.primaryColor ?? ((tenant?.brand_color as string | null) || (sig?.brand_color as string | null) || '#1F3A93');
    return {
      companyName: (cert.company_name as string) || c.companyName || String(tenant?.name ?? ''),
      title: c.title, presentedText: c.presentedText, bodyText: c.bodyText,
      employeeName: cert.employee_name as string, courseTitle: cert.course_title as string, category: (cert.category as string) ?? '',
      completedOn: cert.completed_on as string, scorePercent: cert.score_percent === null || cert.score_percent === undefined ? null : Math.round(Number(cert.score_percent)),
      marksEarned: cert.marks_earned === null || cert.marks_earned === undefined ? null : Number(cert.marks_earned),
      marksTotal: cert.marks_total === null || cert.marks_total === undefined ? null : Number(cert.marks_total), subject: (cert.subject as string | undefined) ?? '',
      showScore: c.showScore, certificateNo: cert.certificate_no as string, verifyUrl: this.verifyUrl(cert.verify_code as string),
      primaryColor: HEX.test(primary) ? primary : '#1F3A93', accentColor: c.accentColor, layout: c.layout,
      signatoryName: c.signatoryName, signatoryTitle: c.signatoryTitle,
      logo: await this.logo(tx, c), signature: await this.image(tx, c.signatureFileId),
    };
  }

  /** The certificate record of an enrolment, issued now if it qualifies and has none yet (older completions). */
  private async record(tx: TenantTx, a: Doc): Promise<Doc> {
    if (a.status !== 'completed' || a.passed === false || !a.certificate_no) throw Errors.conflict('no_certificate', 'This course has no certificate (it is not passed yet, or the course does not give one).');
    let cert = await tx.collection('learning_certificates').findOne({ course_assignment_id: a.id });
    if (!cert) {
      const course = await tx.collection('courses').findOne({ id: a.course_id });
      if (!course) throw Errors.notFound('Course');
      cert = (await issueCertificate(tx, a, course, String(course.title ?? ''))) ?? undefined;
    }
    if (!cert) throw Errors.conflict('no_certificate', 'This course has no certificate.');
    if (cert.revoked_at) throw Errors.conflict('certificate_revoked', 'This certificate was withdrawn by your Super Workspace.');
    return cert;
  }

  private fileName(cert: Doc) {
    return `Certificate-${String(cert.certificate_no).replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`;
  }

  /** My certificate for a course I passed, as a PDF. */
  mine(enrolmentId: string) {
    return this.db.tenant(async (tx) => {
      const s = await this.authz.subject(tx);
      const a = await ownEnrolment(tx, enrolmentId, s.employeeId ?? null);
      const cert = await this.record(tx, a);
      return { fileName: this.fileName(cert), content: await renderCertificate(await this.data(tx, cert)) };
    });
  }

  /** A learner's certificate for HR or the Super Workspace (only for people their learning reports reach). */
  forLearner(enrolmentId: string) {
    return this.db.tenant(async (tx) => {
      const access = await learningAccess(tx, await this.authz.subject(tx));
      access.require('reports');
      const a = await tx.collection('course_assignments').findOne({ id: enrolmentId });
      if (!a) throw Errors.notFound('Enrolment');
      const e = await tx.collection('employees').findOne({ id: a.employee_id });
      if (!e || !access.covers('reports', e)) throw Errors.notFound('Enrolment');
      const cert = await this.record(tx, a);
      return { fileName: this.fileName(cert), content: await renderCertificate(await this.data(tx, cert)) };
    });
  }

  /** Certificates issued, for the people the caller may report on. */
  list() {
    return this.db.tenant(async (tx) => {
      const access = await learningAccess(tx, await this.authz.subject(tx));
      access.require('reports');
      const people = await tx.collection('employees').find(access.peopleFilter('reports'), { projection: { id: 1 } });
      const ids = people.map((p) => p.id as string);
      const rows = await tx.collection('learning_certificates').find(access.isSuper ? {} : { employee_id: { $in: ids } }, { sort: { issued_at: -1 }, limit: 2000 });
      return {
        canRevoke: access.isSuper,
        items: rows.map((r) => ({
          id: r.id as string, enrolmentId: r.course_assignment_id as string, certificateNo: r.certificate_no as string, verifyCode: r.verify_code as string,
          verifyUrl: this.verifyUrl(r.verify_code as string), employeeId: r.employee_id as string, employeeName: r.employee_name as string, courseTitle: r.course_title as string,
          category: (r.category as string) ?? '', completedOn: r.completed_on as string, scorePercent: r.score_percent === null || r.score_percent === undefined ? null : Number(r.score_percent),
          issuedAt: iso(r.issued_at), revokedAt: iso(r.revoked_at), revokedReason: (r.revoked_reason as string | null) ?? null,
        })),
      };
    });
  }

  /** Withdraws a certificate (Super Workspace): the PDF can no longer be downloaded and the public page says so. */
  revoke(id: string, reason: string, restore = false) {
    return this.db.tenant(async (tx) => {
      const access = await learningAccess(tx, await this.authz.subject(tx));
      if (!access.isSuper) throw Errors.forbiddenCode('learning_permission', 'Only the Super Workspace withdraws certificates.');
      const cert = await tx.collection('learning_certificates').findOne({ id });
      if (!cert) throw Errors.notFound('Certificate');
      const set = restore ? { revoked_at: null, revoked_reason: null } : { revoked_at: new Date(), revoked_reason: reason };
      await tx.collection('learning_certificates').updateOne({ id }, { $set: set });
      await this.audit.record(tx, { action: restore ? 'learning.certificate_restored' : 'learning.certificate_revoked', resourceType: 'learning_certificate', resourceId: id, metadata: { certificateNo: cert.certificate_no, reason: restore ? null : reason } });
      return { id, revoked: !restore };
    });
  }

  /** A sample certificate in a design (saved or not) for the Super Workspace to look at before saving. */
  preview(input: CertificateSettings) {
    return this.db.tenant(async (tx) => {
      const access = await learningAccess(tx, await this.authz.subject(tx));
      if (!access.isSuper) throw Errors.forbiddenCode('learning_permission', 'Only the Super Workspace sets the certificate design.');
      const design = certificateSettingsInput.parse(input);
      const s = await this.authz.subject(tx);
      const me = s.employeeId ? await tx.collection('employees').findOne({ id: s.employeeId }) : null;
      const tenant = await tx.collection('tenants').findOne({}, { projection: { name: 1 } });
      const sample: Doc = {
        certificate_no: 'PREVIEW-0001', verify_code: 'PREVIEW', employee_name: me ? displayName(me as never) : 'Learner name', course_title: 'Course title',
        category: 'Category', company_name: design.companyName || String(tenant?.name ?? ''), completed_on: new Date().toISOString().slice(0, 10), score_percent: 92, marks_earned: 46, marks_total: 50, subject: 'Subject',
      };
      return { fileName: 'certificate-preview.pdf', content: await renderCertificate(await this.data(tx, sample, design)) };
    });
  }

  /** The public check behind the QR code: says only what the certificate itself says. */
  async verify(code: string): Promise<CertificateVerification> {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 16) throw Errors.notFound('Certificate');
    const cert = await this.db.platform((tx) => tx.collection('learning_certificates').findOne({ verify_code: clean }));
    if (!cert) throw Errors.notFound('Certificate');
    const tenantId = cert.tenant_id as string;
    // The score shows only when the company's certificates show it.
    const showScore = await this.db.tenant(async (tx) => (await loadLearningSettings(tx)).certificate.showScore, { tenantId });
    return {
      valid: !cert.revoked_at, revoked: !!cert.revoked_at, certificateNo: cert.certificate_no as string, employeeName: cert.employee_name as string,
      courseTitle: cert.course_title as string, category: (cert.category as string) ?? '', companyName: (cert.company_name as string) ?? '', completedOn: cert.completed_on as string,
      scorePercent: !showScore || cert.score_percent === null || cert.score_percent === undefined ? null : Number(cert.score_percent), issuedAt: iso(cert.issued_at)!, revokedAt: iso(cert.revoked_at),
    };
  }
}
