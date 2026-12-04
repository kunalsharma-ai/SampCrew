import { crc32, deflateSync } from 'node:zlib';
import type { INestApplication } from '@nestjs/common';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMember, adminPool, api, createApp, createTenant, loginWithMfa, type TestDb, type TestTenant } from './helpers';

/**
 * 4 December 2026 (Kunal): the company's own offer letter (letterhead PDF, header and footer pictures, or its Word letter
 * with the blank spaces found and linked), filled in from Add employee with the salary breakdown and clauses, previewed
 * as the real PDF, and sent as a PDF attachment of the welcome email together with the sign-in details, the password
 * setup and the documents to upload.
 */

/** A real PNG of the given size (one colour), so the picture checks and pdf-lib embedding run for real. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x33)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function letterheadPdf(): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  page.drawRectangle({ x: 0, y: 790, width: 595.28, height: 52 });
  return Buffer.from(await pdf.save());
}

/** The company's Word letter: a logo in the header, a footer line, merge fields, blanks and a salary table. */
function wordLetter(): Buffer {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const p = (text: string, bold = false) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const cell = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const body = [
    p('Date: ____________'),
    p('[Candidate Name]'),
    '<w:p><w:r><w:t xml:space="preserve">Dear </w:t></w:r><w:fldSimple w:instr=" MERGEFIELD First_Name "><w:r><w:t>«First_Name»</w:t></w:r></w:fldSimple><w:r><w:t>,</w:t></w:r></w:p>',
    p('Letter of Appointment', true),
    p('We are glad to appoint you as &lt;&lt;Designation&gt;&gt; reporting to ..........'),
    p('Date of Joining: ________________'),
    `<w:tbl><w:tr>${cell('Component')}${cell('Monthly')}</w:tr><w:tr>${cell('Basic')}${cell('25,000')}</w:tr><w:tr>${cell('HRA')}${cell('10,000')}</w:tr><w:tr>${cell('Gross')}${cell('35,000')}</w:tr></w:tbl>`,
    p('Yours sincerely,'),
    p('Acceptance', true),
    p('Signature: __________   Date: __________'),
    '<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/></w:sectPr>',
  ].join('');
  const header = `<w:hdr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline><wp:extent cx="1800000" cy="540000"/><a:graphic><a:graphicData><a:blip r:embed="rIdImg"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:hdr>`;
  const footer = `<w:ftr ${W}><w:p><w:r><w:t>Northwind Tools Pvt Ltd · CIN U12345MH2020PTC000001 · northwind.test</w:t></w:r></w:p></w:ftr>`;
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>'),
    'word/header1.xml': strToU8(header),
    'word/_rels/header1.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>'),
    'word/footer1.xml': strToU8(footer),
    'word/styles.xml': strToU8(`<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`),
    'word/media/image1.png': new Uint8Array(png(60, 18)),
  }));
}

describe('offer letters on the company letterhead, sent with the welcome email', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let hr: string;
  let standardId: string;

  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return res.body as Record<string, any>;
  };
  const values = {
    letter_date: '2026-12-04', employee_name: 'Riya Kapoor', designation: 'Quality Engineer', department: 'Quality', location: 'Pune plant',
    employment_type: 'Full time', date_of_joining: '2027-01-04', probation_months: '6', reporting_manager: 'Farhan Qureshi',
    acceptance_by: '2026-12-11', company_name: 'Northwind Tools Pvt Ltd',
  };
  const salary = [
    { label: 'Basic', kind: 'earning', monthly: '25000' }, { label: 'HRA', kind: 'earning', monthly: '10000' },
    { label: 'KRA', kind: 'variable', monthly: '5000' }, { label: 'PF', kind: 'deduction', monthly: '1800' },
  ];
  const hire = (first: string, extra: Record<string, unknown> = {}) => ({
    legalEntityId: t.legalEntityId, dateOfJoining: '2027-01-04', probationMonths: 6, onboardingTemplateId: null, form: 'api',
    firstName: first, lastName: 'Kapoor', workEmail: `${first.toLowerCase()}.kapoor@acme.test`, personalEmail: `${first.toLowerCase()}@gmail.test`, ...extra,
  });

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    hr = (await loginWithMfa(app, pool, (await addMember(pool, t, { roles: ['hr_admin'], name: 'Hina HR' })).email)).accessToken;
    const list = ok(await api(app, hr).get('/offer-letters/templates')) as unknown as { id: string; isDefault: boolean; body: string; clauses: { title: string; on: boolean }[] }[];
    const standard = list.find((x) => x.isDefault)!;
    standardId = standard.id;
    // The standard template now has the salary table, the clauses block and clauses to tick.
    expect(standard.body).toContain('{{salary_table}}');
    expect(standard.body).toContain('{{clauses}}');
    expect(standard.clauses.find((c) => c.title === 'Notice period')?.on).toBe(true);
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('keeps the letterhead: a PDF page under every page, header and footer pictures, the footer line', async () => {
    // A picture is checked, not trusted by its name.
    const bad = await api(app, hr).post(`/offer-letters/templates/${standardId}/design/header`).attach('file', Buffer.from('not a picture'), { filename: 'logo.png', contentType: 'image/png' });
    expect(bad.status).toBe(400);
    const head = ok(await api(app, hr).post(`/offer-letters/templates/${standardId}/design/header`).attach('file', png(400, 60), { filename: 'banner.png', contentType: 'image/png' }), 201);
    // A wide banner runs edge to edge, sized from the picture, and replaces the company name in large type.
    expect(head.design.header).toMatchObject({ fileName: 'banner.png', contentType: 'image/png', align: 'full' });
    expect(head.design.showCompanyName).toBe(false);
    ok(await api(app, hr).post(`/offer-letters/templates/${standardId}/design/letterhead`).attach('file', await letterheadPdf(), { filename: 'letterhead.pdf', contentType: 'application/pdf' }), 201);
    expect((await api(app, hr).post(`/offer-letters/templates/${standardId}/design/letterhead`).attach('file', png(10, 10), { filename: 'x.pdf', contentType: 'application/pdf' })).status).toBe(400);
    const d = ok(await api(app, hr).patch(`/offer-letters/templates/${standardId}/design`).send({ footerText: 'Northwind Tools Pvt Ltd · Pune', marginTopMm: 40, headerAlign: 'center', headerHeightMm: 18 }));
    expect(d.design).toMatchObject({ letterhead: { fileName: 'letterhead.pdf' }, footerText: 'Northwind Tools Pvt Ltd · Pune', marginTopMm: 40, header: { align: 'center', heightMm: 18 } });
    // The template preview is a real PDF on the letterhead, filled with sample details.
    const preview = await api(app, hr).get(`/offer-letters/templates/${standardId}/preview`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(preview.status).toBe(200);
    expect(preview.headers['content-disposition']).toMatch(/^inline/);
    const doc = await PDFDocument.load(preview.body as Buffer);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2); // the letter and Annexure A
    // Taking the header off brings nothing else down.
    const off = ok(await api(app, hr).delete(`/offer-letters/templates/${standardId}/design/header`));
    expect(off.design.header).toBeNull();
    expect(off.design.letterhead).not.toBeNull();
  });

  it('turns the company Word letter into a template: header and footer kept, blank spaces linked to employee details', async () => {
    const r = ok(await api(app, hr).post('/offer-letters/templates/import').field('name', 'Northwind appointment').attach('file', wordLetter(), { filename: 'Appointment letter.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 201);
    const body = r.template.body as string;
    // Word's paragraph spacing comes across as empty lines between paragraphs.
    expect(body).toContain('Date: {{letter_date}}\n\n{{employee_name}}');
    expect(body).toContain('Dear {{first_name}},');
    expect(body).toContain('**Letter of Appointment**');
    expect(body).toContain('as {{designation}} reporting to {{reporting_manager}}');
    expect(body).toContain('Date of Joining: {{date_of_joining}}');
    expect(body).toContain('{{salary_table}}');
    // The employee signs and dates the acceptance by hand.
    expect(body).toContain('Signature: __________   Date: __________');
    expect(r.linked.map((x: { key: string }) => x.key)).toEqual(expect.arrayContaining(['letter_date', 'employee_name', 'first_name', 'designation', 'reporting_manager', 'date_of_joining']));
    expect(r.found).toEqual({ header: true, footer: false, footerText: true });
    expect(r.template.design).toMatchObject({ header: { contentType: 'image/png', align: 'center', widthMm: 50, heightMm: 15 }, footerText: expect.stringContaining('CIN U12345MH2020PTC000001'), importedFrom: 'Appointment letter.docx' });
    // Not a Word file: a clear message.
    const bad = await api(app, hr).post('/offer-letters/templates/import').attach('file', Buffer.from('hello'), { filename: 'letter.docx', contentType: 'application/octet-stream' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/Word/);
  });

  it('keeps the salary breakdown and clauses with the letter; the Word copy has the table', async () => {
    const l = ok(await api(app, hr).post('/offer-letters').send({ templateId: standardId, values, salary }), 201);
    // The CTC comes from the breakdown when none is typed, so the letter can be final without it.
    expect(l.missing).toEqual([]);
    expect(l.clauses.filter((c: { on: boolean }) => c.on).map((c: { title: string }) => c.title)).toEqual(['Notice period']);
    expect(l.text).toContain('₹4,80,000');
    expect(l.text).toContain('Total cost to company (CTC) | ₹40,000 | ₹4,80,000');
    const changed = ok(await api(app, hr).patch(`/offer-letters/${l.id}`).send({ clauses: [...l.clauses, { title: 'Bond', body: 'You agree to serve 12 months after the training.', on: true }] }));
    expect(changed.text).toContain('Bond');
    expect(changed.text.indexOf('Bond')).toBeLessThan(changed.text.indexOf('Yours sincerely'));
    const word = await api(app, hr).get(`/offer-letters/${l.id}/file/docx`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (x: Buffer) => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const xml = strFromU8(unzipSync(new Uint8Array(word.body as Buffer))['word/document.xml']!);
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('Total cost to company (CTC)');
    const inline = await api(app, hr).get(`/offer-letters/${l.id}/file/pdf?inline=1`);
    expect(inline.status).toBe(200);
    expect(inline.headers['content-disposition']).toMatch(/^inline/);
  });

  it('sends the letter as a PDF in the welcome email with the sign-in details and documents, from the hire itself', async () => {
    // A letter missing a required detail stops the hire, so nobody gets half an offer.
    const incomplete = ok(await api(app, hr).post('/offer-letters').send({ templateId: standardId, values: { ...values, designation: '' }, salary }), 201);
    const refused = await api(app, hr).post('/employees').send(hire('Riya', { invitation: { deliverTo: 'work', offerLetterId: incomplete.id } }));
    expect(refused.status, JSON.stringify(refused.body)).toBe(422);
    expect(JSON.stringify(refused.body)).toContain('Designation');
    expect(await pool.one('employees', { tenant_id: t.id, work_email: 'riya.kapoor@acme.test' })).toBeUndefined();

    const letter = ok(await api(app, hr).post('/offer-letters').send({ templateId: standardId, values, salary }), 201);
    const r = ok(await api(app, hr).post('/employees').send(hire('Riya', { invitation: { deliverTo: 'both', offerLetterId: letter.id } })), 201);
    const after = ok(await api(app, hr).get(`/offer-letters/${letter.id}`));
    expect(after.employee.id).toBe(r.employee.id);
    expect(after.status).toBe('final');
    expect(after.sends).toHaveLength(1);
    expect(after.sends[0]).toMatchObject({ to: ['riya.kapoor@acme.test', 'riya@gmail.test'], withLogin: true });
    const mails = await pool.find('email_messages', { tenant_id: t.id, template: 'employee.welcome', to_email: { $in: ['riya.kapoor@acme.test', 'riya@gmail.test'] } });
    expect(mails).toHaveLength(2);
    for (const m of mails) {
      expect(m.subject).toMatch(/^Welcome to .+, Riya! Your offer letter and portal sign-in$/);
      expect(m.html_body).toContain('Your offer letter is attached');
      expect(m.html_body).toContain(r.login.temporaryPassword);
      expect(m.text_body).toContain('YOUR OFFER LETTER IS ATTACHED');
      const pdf = (m.attachments as { filename: string; contentType: string }[]).filter((a) => a.contentType === 'application/pdf');
      expect(pdf.map((a) => a.filename)).toEqual([`offer-letter-Riya-Kapoor-${letter.code}.pdf`]);
    }
    const inv = await pool.one('employee_invitations', { tenant_id: t.id, employee_id: r.employee.id });
    expect(inv!.offer_letter_id).toBe(letter.id);
  });

  it('sends a letter from Offer letters: with a fresh temporary password, or with the sign-in name only', async () => {
    const e = ok(await api(app, hr).post('/employees').send(hire('Sana')), 201);
    const letter = ok(await api(app, hr).post('/offer-letters').send({ templateId: standardId, values: { ...values, employee_name: 'Sana Kapoor' }, salary, employeeId: e.employee.id }), 201);
    // Not linked to anyone: it cannot be sent.
    const loose = ok(await api(app, hr).post('/offer-letters').send({ templateId: standardId, values, salary }), 201);
    expect((await api(app, hr).post(`/offer-letters/${loose.id}/send`).send({})).status).toBe(400);

    const sent = ok(await api(app, hr).post(`/offer-letters/${letter.id}/send`).send({ deliverTo: 'work', withLogin: true, note: 'We are thrilled to have you, Sana!' }), 201);
    expect(sent.temporaryPassword).toMatch(/.{10,}/);
    expect(sent.letter.status).toBe('final');
    const welcome = await pool.one('email_messages', { tenant_id: t.id, template: 'employee.welcome', to_email: 'sana.kapoor@acme.test' });
    expect(welcome!.html_body).toContain('We are thrilled to have you, Sana!');
    expect(welcome!.html_body).toContain(sent.temporaryPassword);

    const only = ok(await api(app, hr).post(`/offer-letters/${letter.id}/send`).send({ deliverTo: 'personal', withLogin: false }), 201);
    expect(only.temporaryPassword).toBeNull();
    expect(only.letter.sends).toHaveLength(2);
    expect(only.letter.sends[0]).toMatchObject({ to: ['sana@gmail.test'], withLogin: false });
    const m = await pool.one('email_messages', { tenant_id: t.id, template: 'employee.offer_letter', to_email: 'sana@gmail.test' });
    expect(m!.subject).toMatch(/^Sana, your offer letter from /);
    expect(m!.html_body).not.toContain('Temporary password');
    expect(m!.html_body).toContain('Forgot password');
    expect((m!.attachments as { contentType: string }[]).some((a) => a.contentType === 'application/pdf')).toBe(true);
  });
});
