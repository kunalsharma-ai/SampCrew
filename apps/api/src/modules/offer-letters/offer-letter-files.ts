import 'regenerator-runtime/runtime';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFEmbeddedPage, type PDFImage, type PDFPage, rgb } from 'pdf-lib';
import { strToU8, zipSync } from 'fflate';
import { offerDesignMargins, offerInlineRuns, type OfferBlock, type OfferDesignImageView, type OfferSalaryTable, type OfferTemplateDesignView } from '@crew/contracts';
import { Fonts, type Weight } from '../bids/proposal-pdf';

const A4: [number, number] = [595.28, 841.89];
const MM = 72 / 25.4;
const SIDE = 56;
const INK = rgb(0.11, 0.12, 0.16);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.86, 0.87, 0.9);
const SHADE = rgb(0.95, 0.96, 0.97);
const STRONG = rgb(0.9, 0.95, 0.94);
const WATERMARK = rgb(0.85, 0.86, 0.9);

/** Everything a letter's PDF is drawn from: the filled-in blocks and the template's letterhead. */
export interface OfferPdfInput {
  title: string;
  code: string;
  company: string;
  blocks: OfferBlock[];
  design: OfferTemplateDesignView;
  files: { letterhead?: Buffer | null; header?: Buffer | null; footer?: Buffer | null };
  /** Printed across every page: DRAFT for a draft, SAMPLE for a template preview; none for the letter as issued. */
  watermark: string | null;
  /** The letter number at the foot of each page (not on a template preview). */
  showCode: boolean;
}

const runsText = (blocks: OfferBlock[]) => blocks.flatMap((b) => (b.type === 'text' ? [b.text.replace(/\*\*/g, '')] : b.type === 'salary' ? salaryStrings(b.table) : []));
const salaryStrings = (t: OfferSalaryTable) => [
  'Component Monthly Annual Total cost to company (CTC) Estimated take-home',
  ...t.sections.flatMap((s) => [s.title, ...s.rows.flatMap((r) => [r.label, r.monthly, r.annual]), ...(s.total ? [s.total.label, s.total.monthly, s.total.annual] : [])]),
  t.ctc.monthly, t.ctc.annual, t.takeHome?.monthly ?? '', t.takeHome?.annual ?? '',
];

/** Checks an uploaded letterhead PDF can be drawn under a letter; returns its page count. */
export async function checkLetterheadPdf(bytes: Buffer): Promise<number> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const pdf = await PDFDocument.create();
  await pdf.embedPage(src.getPage(0));
  return src.getPageCount();
}

/** A picture's natural size, read from the PNG or JPEG itself. */
export async function imageSize(bytes: Buffer, contentType: 'image/png' | 'image/jpeg'): Promise<{ width: number; height: number }> {
  const pdf = await PDFDocument.create();
  const img = contentType === 'image/png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  return { width: img.width, height: img.height };
}

/**
 * The offer letter as a PDF on A4, looking like the company's own letter: its letterhead PDF under every page, or its
 * header and footer pictures where the template puts them, the footer line, then the text with bold where marked,
 * clause headings in bold, the salary breakdown as a table, page breaks where the wording has them, and the letter
 * number with page numbers at the foot. A draft says DRAFT across each page so it is never mistaken for the issued one.
 */
export async function renderOfferPdf(d: OfferPdfInput): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(d.title);
  pdf.setAuthor(d.company);
  pdf.setProducer('SampCrew by SAMPLEDGE');
  const fonts = new Fonts(pdf);
  const regular: Weight = 400;
  const bold: Weight = 700;
  const footerLines = (d.design.footerText ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  await fonts.prepare([d.company, d.title, d.code, `${d.watermark ?? ''} Page of 0123456789 ·`, ...footerLines, ...runsText(d.blocks)], [regular, bold]);

  const [W, H] = A4;
  let letterhead: PDFEmbeddedPage | null = null;
  if (d.files.letterhead) {
    const src = await PDFDocument.load(d.files.letterhead);
    letterhead = await pdf.embedPage(src.getPage(0));
  }
  const picture = async (bytes: Buffer | null | undefined, v: OfferDesignImageView | null) => {
    if (!bytes || !v) return null;
    return v.contentType === 'image/png' ? pdf.embedPng(bytes) : pdf.embedJpg(bytes);
  };
  const header = await picture(d.files.header, d.design.header);
  const footer = await picture(d.files.footer, d.design.footer);
  const margins = offerDesignMargins(d.design);
  const top = H - margins.top * MM;
  const bottom = margins.bottom * MM;
  const width = W - 2 * SIDE;
  const size = 10.5;
  const lead = size * 1.45;

  const placeImage = (page: PDFPage, img: PDFImage, v: OfferDesignImageView, at: 'top' | 'bottom') => {
    const h = v.heightMm * MM;
    const w = v.align === 'full' ? W : Math.min(width, (img.width / img.height) * h);
    const hh = v.align === 'full' ? Math.min(h, (img.height / img.width) * W) || h : h;
    const x = v.align === 'full' ? 0 : v.align === 'center' ? (W - w) / 2 : v.align === 'right' ? W - SIDE - w : SIDE;
    const y = at === 'top' ? (v.align === 'full' ? H - hh : H - 8 * MM - hh) : (v.align === 'full' ? 0 : 6 * MM);
    page.drawImage(img, { x, y, width: w, height: hh });
  };

  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage(A4);
    pages.push(page);
    if (letterhead) page.drawPage(letterhead, { x: 0, y: 0, width: W, height: H });
    if (header) placeImage(page, header, d.design.header!, 'top');
    if (footer) placeImage(page, footer, d.design.footer!, 'bottom');
    y = top;
    if (pages.length === 1) {
      if (d.design.showCompanyName && !letterhead && !header && d.company) {
        fonts.draw(page, d.company, SIDE, y - 14, 15, bold, INK);
        y -= 22;
        page.drawLine({ start: { x: SIDE, y: y - 4 }, end: { x: W - SIDE, y: y - 4 }, thickness: 0.8, color: RULE });
        y -= 30;
      }
      if (d.title) {
        const tw = fonts.width(d.title, 13, bold);
        fonts.draw(page, d.title, (W - tw) / 2, y - 4, 13, bold, INK);
        y -= 30;
      }
    }
  };
  const room = (h: number) => { if (y - h < bottom) newPage(); };

  /** Words with their weight, wrapped to the line width (a word longer than a line is cut). */
  const wrap = (text: string, heading: boolean): { text: string; w: Weight }[][] => {
    const words: { text: string; w: Weight }[] = [];
    for (const r of offerInlineRuns(text)) for (const part of r.text.split(/(\s+)/)) if (part) words.push({ text: part, w: heading || r.bold ? bold : regular });
    const lines: { text: string; w: Weight }[][] = [];
    let cur: { text: string; w: Weight }[] = [];
    let curW = 0;
    for (const word of words) {
      const ww = fonts.width(word.text, size, word.w);
      if (/^\s+$/.test(word.text)) { if (cur.length) { cur.push(word); curW += ww; } continue; }
      if (curW + ww <= width || !cur.length) {
        if (ww > width) {
          let rest = word.text;
          while (rest) {
            let i = rest.length;
            while (i > 1 && fonts.width(rest.slice(0, i), size, word.w) > width - curW) i--;
            cur.push({ text: rest.slice(0, i), w: word.w });
            rest = rest.slice(i);
            if (rest) { lines.push(cur); cur = []; curW = 0; } else curW += fonts.width(cur[cur.length - 1]!.text, size, word.w);
          }
          continue;
        }
        cur.push(word); curW += ww; continue;
      }
      while (cur.length && /^\s+$/.test(cur[cur.length - 1]!.text)) cur.pop();
      lines.push(cur);
      cur = [word];
      curW = ww;
    }
    while (cur.length && /^\s+$/.test(cur[cur.length - 1]!.text)) cur.pop();
    lines.push(cur);
    return lines;
  };

  const drawSalary = (t: OfferSalaryTable) => {
    const rowH = 17;
    const cLabel = SIDE + 8;
    const cMonthly = SIDE + width * 0.72;
    const cAnnual = SIDE + width - 8;
    const right = (text: string, x: number, w: Weight) => fonts.draw(page, text, x - fonts.width(text, 9.5, w), y - 12, 9.5, w, INK);
    const head = () => {
      room(rowH * 2);
      page.drawRectangle({ x: SIDE, y: y - rowH, width, height: rowH, color: STRONG });
      fonts.draw(page, 'Component', cLabel, y - 12, 9.5, bold, INK);
      right('Monthly', cMonthly, bold);
      right('Annual', cAnnual, bold);
      y -= rowH;
    };
    const row = (label: string, m: string, a: string, opts: { w?: Weight; fill?: ReturnType<typeof rgb>; indent?: boolean } = {}) => {
      if (y - rowH < bottom) { newPage(); head(); }
      if (opts.fill) page.drawRectangle({ x: SIDE, y: y - rowH, width, height: rowH, color: opts.fill });
      page.drawLine({ start: { x: SIDE, y: y - rowH }, end: { x: SIDE + width, y: y - rowH }, thickness: 0.5, color: RULE });
      fonts.draw(page, label, cLabel + (opts.indent ? 8 : 0), y - 12, 9.5, opts.w ?? regular, INK);
      if (m) right(m, cMonthly, opts.w ?? regular);
      if (a) right(a, cAnnual, opts.w ?? regular);
      y -= rowH;
    };
    head();
    const nonDeduction = t.sections.filter((s) => s.kind !== 'deduction');
    for (const s of t.sections) {
      row(s.title, '', '', { w: bold, fill: SHADE });
      for (const r of s.rows) row(r.label, r.monthly, r.annual, { indent: true });
      if (s.total) row(s.total.label, s.total.monthly, s.total.annual, { w: bold });
      if (s === nonDeduction[nonDeduction.length - 1]) row('Total cost to company (CTC)', t.ctc.monthly, t.ctc.annual, { w: bold, fill: STRONG });
    }
    if (t.takeHome) row('Estimated take-home', t.takeHome.monthly, t.takeHome.annual, { w: bold, fill: SHADE });
    y -= 8;
  };

  newPage();
  for (const b of d.blocks) {
    if (b.type === 'pagebreak') { newPage(); continue; }
    if (b.type === 'gap') { if (y < top) y -= lead * 0.8; continue; }
    if (b.type === 'salary') { drawSalary(b.table); continue; }
    for (const line of wrap(b.text, b.heading)) {
      room(lead);
      let x = SIDE;
      for (const word of line) {
        fonts.draw(page, word.text, x, y - size, size, word.w, INK);
        x += fonts.width(word.text, size, word.w);
      }
      y -= lead;
    }
  }

  const footY = footer ? (d.design.footer!.align === 'full' ? 0 : 6 * MM) + d.design.footer!.heightMm * MM + 4 : 18;
  pages.forEach((p, i) => {
    if (d.watermark) {
      const dw = fonts.width(d.watermark, 90, bold);
      fonts.draw(p, d.watermark, (W - dw) / 2, H / 2, 90, bold, WATERMARK);
    }
    let fy = footY;
    for (const l of [...footerLines].reverse()) {
      fonts.draw(p, l, (W - fonts.width(l, 8, regular)) / 2, fy, 8, regular, MUTED);
      fy += 10;
    }
    const pageNo = `Page ${i + 1} of ${pages.length}`;
    if (d.showCode) fonts.draw(p, d.code, SIDE, fy + 2, 7.5, regular, MUTED);
    fonts.draw(p, pageNo, W - SIDE - fonts.width(pageNo, 7.5, regular), fy + 2, 7.5, regular, MUTED);
  });
  return Buffer.from(await pdf.save());
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const run = (s: string, opts: { bold?: boolean; size?: number; color?: string } = {}) =>
  `<w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${opts.bold ? '<w:b/>' : ''}${opts.color ? `<w:color w:val="${opts.color}"/>` : ''}<w:sz w:val="${opts.size ?? 22}"/></w:rPr><w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
const para = (runs: string, opts: { after?: number; center?: boolean; right?: boolean } = {}) =>
  `<w:p><w:pPr>${opts.center ? '<w:jc w:val="center"/>' : opts.right ? '<w:jc w:val="right"/>' : ''}<w:spacing w:after="${opts.after ?? 60}"/></w:pPr>${runs}</w:p>`;
const cell = (text: string, opts: { bold?: boolean; right?: boolean; fill?: string; width: number }) =>
  `<w:tc><w:tcPr><w:tcW w:w="${opts.width}" w:type="dxa"/>${opts.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.fill}"/>` : ''}</w:tcPr>${para(text ? run(text, { bold: opts.bold, size: 20 }) : '', { after: 0, right: opts.right })}</w:tc>`;

function salaryTableXml(t: OfferSalaryTable): string {
  const widths = [5400, 1900, 1900];
  const tr = (cells: [string, string, string], o: { bold?: boolean; fill?: string } = {}) =>
    `<w:tr>${cell(cells[0], { ...o, width: widths[0]! })}${cell(cells[1], { ...o, right: true, width: widths[1]! })}${cell(cells[2], { ...o, right: true, width: widths[2]! })}</w:tr>`;
  const rows = [tr(['Component', 'Monthly', 'Annual'], { bold: true, fill: 'E6F2EF' })];
  const nonDeduction = t.sections.filter((s) => s.kind !== 'deduction');
  for (const s of t.sections) {
    rows.push(tr([s.title, '', ''], { bold: true, fill: 'F2F4F7' }));
    for (const r of s.rows) rows.push(tr([`   ${r.label}`, r.monthly, r.annual]));
    if (s.total) rows.push(tr([s.total.label, s.total.monthly, s.total.annual], { bold: true }));
    if (s === nonDeduction[nonDeduction.length - 1]) rows.push(tr(['Total cost to company (CTC)', t.ctc.monthly, t.ctc.annual], { bold: true, fill: 'E6F2EF' }));
  }
  if (t.takeHome) rows.push(tr(['Estimated take-home', t.takeHome.monthly, t.takeHome.annual], { bold: true, fill: 'F2F4F7' }));
  const border = '<w:top w:val="single" w:sz="4" w:color="DDE1E6"/><w:left w:val="single" w:sz="4" w:color="DDE1E6"/><w:bottom w:val="single" w:sz="4" w:color="DDE1E6"/><w:right w:val="single" w:sz="4" w:color="DDE1E6"/><w:insideH w:val="single" w:sz="4" w:color="DDE1E6"/><w:insideV w:val="single" w:sz="4" w:color="DDE1E6"/>';
  return `<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.join('')}</w:tbl>${para('')}`;
}

/**
 * The same letter as a Word document, so HR can change the wording in Word before printing on the letterhead. A draft
 * says so in its first line. Every line is plain text: nothing in the letter can become a field or a macro.
 */
export function renderOfferDocx(d: Pick<OfferPdfInput, 'title' | 'code' | 'company' | 'blocks' | 'design'> & { draft: boolean }): Buffer {
  const parts: string[] = [];
  if (d.draft) parts.push(para(run(`DRAFT ${d.code}: not yet final`, { color: '9CA3AF', size: 16 }), { after: 120 }));
  if (d.company && d.design.showCompanyName && !d.design.letterhead && !d.design.header) parts.push(para(run(d.company, { bold: true, size: 30 }), { after: 240 }));
  parts.push(para(run(d.title, { bold: true, size: 26 }), { center: true, after: 240 }));
  for (const b of d.blocks) {
    if (b.type === 'gap') parts.push(para(''));
    else if (b.type === 'pagebreak') parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    else if (b.type === 'salary') parts.push(salaryTableXml(b.table));
    else parts.push(para(offerInlineRuns(b.text).map((r) => run(r.text, { bold: b.heading || r.bold })).join('')));
  }
  if (d.design.footerText) parts.push(para(''), ...d.design.footerText.split('\n').map((l) => para(run(l, { size: 16, color: '6B7280' }), { center: true, after: 0 })));
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parts.join('')}${sect}</w:body></w:document>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(d.title)}</dc:title><dc:creator>SampCrew</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`),
    'word/document.xml': strToU8(document),
  };
  return Buffer.from(zipSync(files, { level: 6 }));
}
