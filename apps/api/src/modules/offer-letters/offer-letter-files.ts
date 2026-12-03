import 'regenerator-runtime/runtime';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFPage, rgb } from 'pdf-lib';
import { strToU8, zipSync } from 'fflate';
import type { OfferLetterView } from '@crew/contracts';
import { Fonts, type Weight } from '../bids/proposal-pdf';

const A4: [number, number] = [595.28, 841.89];
const M = 56;
const INK = rgb(0.11, 0.12, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.86, 0.87, 0.9);
const DRAFT = rgb(0.85, 0.86, 0.9);

/** Numbered clause headings ("1. Date of joining"), "Subject: ..." and "Acceptance" print in bold. */
export const isHeading = (line: string) => /^\d{1,2}\.\s+\S/.test(line) && line.length <= 80 || /^Subject:/i.test(line) || /^Acceptance$/i.test(line.trim());

/**
 * An offer letter as a PDF on portrait A4: the company name and the letter's title at the top, the text with its
 * paragraphs wrapped, clause headings in bold, the letter number and page numbers at the foot. A draft says DRAFT
 * across each page so it is never mistaken for the issued letter.
 */
export async function renderOfferLetterPdf(letter: OfferLetterView, company: string): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${letter.title}: ${letter.values.employee_name ?? ''}`.trim());
  pdf.setProducer('SampCrew by SAMPLEDGE');
  const fonts = new Fonts(pdf);
  const regular: Weight = 400;
  const bold: Weight = 700;
  const lines = letter.text.split('\n');
  await fonts.prepare([company, letter.title, 'DRAFT Page of 0123456789 ·', letter.code, ...lines], [regular, bold]);

  const [W, H] = A4;
  const width = W - 2 * M;
  const size = 10.5;
  const lead = size * 1.45;
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage(A4);
    pages.push(page);
    y = H - M;
    if (pages.length === 1) {
      if (company) { fonts.draw(page, company, M, y - 14, 15, bold, INK); y -= 22; }
      page.drawLine({ start: { x: M, y: y - 4 }, end: { x: W - M, y: y - 4 }, thickness: 0.8, color: RULE });
      y -= 30;
      const tw = fonts.width(letter.title, 13, bold);
      fonts.draw(page, letter.title, (W - tw) / 2, y, 13, bold, INK);
      y -= 28;
    }
  };
  const wrap = (text: string, w: Weight): string[] => {
    if (!text.trim()) return [''];
    const out: string[] = [];
    let cur = '';
    for (const word of text.split(/(\s+)/)) {
      const next = cur + word;
      if (fonts.width(next.trimEnd(), size, w) <= width || !cur.trim()) { cur = next; continue; }
      out.push(cur.trimEnd());
      cur = word.trimStart();
      // A single word longer than the line is cut where it no longer fits.
      while (fonts.width(cur, size, w) > width && cur.length > 1) {
        let i = cur.length;
        while (i > 1 && fonts.width(cur.slice(0, i), size, w) > width) i--;
        out.push(cur.slice(0, i));
        cur = cur.slice(i);
      }
    }
    out.push(cur.trimEnd());
    return out;
  };
  newPage();
  for (const line of lines) {
    const w = isHeading(line) ? bold : regular;
    for (const l of wrap(line, w)) {
      if (y < M + 30) newPage();
      if (l) fonts.draw(page, l, M, y, size, w, INK);
      y -= l ? lead : lead * 0.8;
    }
  }
  pages.forEach((p, i) => {
    if (letter.status === 'draft') {
      const dw = fonts.width('DRAFT', 90, bold);
      fonts.draw(p, 'DRAFT', (W - dw) / 2, H / 2, 90, bold, DRAFT);
    }
    fonts.draw(p, letter.code, M, M - 24, 8, regular, MUTED);
    const footer = `Page ${i + 1} of ${pages.length}`;
    fonts.draw(p, footer, W - M - fonts.width(footer, 8, regular), M - 24, 8, regular, MUTED);
  });
  return Buffer.from(await pdf.save());
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const run = (s: string, opts: { bold?: boolean; size?: number; color?: string } = {}) =>
  `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${opts.bold ? '<w:b/>' : ''}${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}<w:sz w:val="${opts.size ?? 22}"/></w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
const para = (s: string, opts: { bold?: boolean; size?: number; color?: string; after?: number; center?: boolean } = {}) =>
  `<w:p><w:pPr>${opts.center ? '<w:jc w:val="center"/>' : ''}<w:spacing w:after="${opts.after ?? 60}"/></w:pPr>${s ? run(s, opts) : ''}</w:p>`;

/**
 * The same letter as a Word document, so HR can change the wording in Word before printing on the letterhead. A draft
 * says so in its first line. Every line is plain text: nothing in the letter can become a field or a macro.
 */
export function renderOfferLetterDocx(letter: OfferLetterView, company: string): Buffer {
  const parts: string[] = [];
  if (letter.status === 'draft') parts.push(para(`DRAFT ${letter.code}: not yet final`, { color: '9CA3AF', size: 16, after: 120 }));
  if (company) parts.push(para(company, { bold: true, size: 30, after: 240 }));
  parts.push(para(letter.title, { bold: true, size: 26, center: true, after: 240 }));
  for (const line of letter.text.split('\n')) parts.push(para(line, { bold: isHeading(line) }));
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join('')}${sect}</w:body></w:document>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(letter.title)}</dc:title><dc:creator>SampCrew</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
    'word/document.xml': strToU8(document),
  };
  return Buffer.from(zipSync(files, { level: 6 }));
}
