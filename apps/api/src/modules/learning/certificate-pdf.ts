import fontkit from '@pdf-lib/fontkit';
import { type CertificateLayout, certificateText } from '@crew/contracts';
import { PDFDocument, type PDFImage, type PDFPage, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { Fonts, type Weight } from '../bids/proposal-pdf';

export interface CertificateData {
  companyName: string;
  title: string;
  presentedText: string;
  bodyText: string;
  employeeName: string;
  courseTitle: string;
  category: string;
  completedOn: string;
  scorePercent: number | null;
  /** Marks obtained and total marks (e.g. 45 and 50), when the course had a marked assessment. */
  marksEarned: number | null;
  marksTotal: number | null;
  subject: string;
  showScore: boolean;
  certificateNo: string;
  verifyUrl: string;
  primaryColor: string;
  accentColor: string;
  layout: CertificateLayout;
  signatoryName: string;
  signatoryTitle: string;
  logo: { bytes: Buffer; type: string } | null;
  signature: { bytes: Buffer; type: string } | null;
}

const W = 841.89;
const H = 595.28;
const hexRgb = (hex: string) => {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const mix = (hex: string, white: number) => {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  const c = (v: number) => (v + (255 - v) * white) / 255;
  return rgb(c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255));
};
const INK = rgb(0.12, 0.13, 0.17);
const trimNum = (n: number) => String(Math.round(n * 100) / 100);
const MUTED = rgb(0.4, 0.42, 0.48);
const WHITE = rgb(1, 1, 1);

/** "1 December 2026" from 2026-12-01. */
export function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Splits text into lines that fit a width. */
function wrap(fonts: Fonts, text: string, size: number, w: Weight, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (fonts.width(next, size, w) > max && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The largest size (down to a floor) at which text fits a width. */
function fit(fonts: Fonts, text: string, size: number, w: Weight, max: number, floor = 14) {
  let s = size;
  while (s > floor && fonts.width(text, s, w) > max) s -= 1;
  return s;
}

function centred(fonts: Fonts, page: PDFPage, text: string, cx: number, y: number, size: number, w: Weight, color: ReturnType<typeof rgb>) {
  fonts.draw(page, text, cx - fonts.width(text, size, w) / 2, y, size, w, color);
}

async function embed(pdf: PDFDocument, img: { bytes: Buffer; type: string } | null): Promise<PDFImage | null> {
  if (!img) return null;
  try {
    return img.type === 'image/png' ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
  } catch {
    return null;
  }
}

/** A seal: a ring in the accent colour with the score or a star, and the word CERTIFIED. */
function seal(fonts: Fonts, page: PDFPage, cx: number, cy: number, r: number, accent: string, label: string) {
  page.drawCircle({ x: cx, y: cy, size: r, color: hexRgb(accent) });
  page.drawCircle({ x: cx, y: cy, size: r - 5, borderColor: WHITE, borderWidth: 1.2, color: hexRgb(accent) });
  page.drawCircle({ x: cx, y: cy, size: r - 11, borderColor: mix(accent, 0.5), borderWidth: 0.6 });
  centred(fonts, page, label, cx, cy + 2, label.length > 4 ? 13 : 18, 700, WHITE);
  centred(fonts, page, 'CERTIFIED', cx, cy - 14, 7, 700, WHITE);
}

/** A QR code drawn as squares (no image), linking to the public verification page. */
function qr(page: PDFPage, url: string, x: number, y: number, size: number) {
  const code = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = code.modules.size;
  const cell = size / (n + 2);
  page.drawRectangle({ x, y, width: size, height: size, color: WHITE });
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (code.modules.get(r, c)) page.drawRectangle({ x: x + (c + 1) * cell, y: y + size - (r + 2) * cell, width: cell + 0.05, height: cell + 0.05, color: INK });
    }
  }
}

/**
 * A company-issued training certificate (A4 landscape) in one of three designs, with the company's own name, logo,
 * colours and signatory, the person, the course, the date and score, a unique certificate number and a QR code to
 * the public page that confirms it is genuine.
 */
export async function renderCertificate(d: CertificateData): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${d.title}: ${d.employeeName}`);
  pdf.setAuthor(d.companyName);
  pdf.setSubject(d.courseTitle);
  pdf.setCreator('SampCrew');
  const fonts = new Fonts(pdf);
  const score = d.showScore ? d.scorePercent : null;
  const marks = d.showScore && d.marksEarned !== null && d.marksTotal !== null ? `${trimNum(d.marksEarned)} out of ${trimNum(d.marksTotal)} marks` : null;
  const body = certificateText(d.bodyText, { course: d.courseTitle, score, date: longDate(d.completedOn), name: d.employeeName, category: d.category, marks, subject: d.subject });
  const tagline = [d.category, d.subject && d.subject !== d.category ? d.subject : '', marks && !d.bodyText.includes('{marks}') ? `Marks ${trimNum(d.marksEarned!)} / ${trimNum(d.marksTotal!)}` : ''].filter(Boolean).join('  ·  ');
  await fonts.prepare([d.companyName, d.title.toUpperCase(), d.presentedText, d.employeeName, body, tagline, d.courseTitle, d.category, d.signatoryName, d.signatoryTitle, d.certificateNo, d.verifyUrl, 'CERTIFIED Date of completion Certificate ID Verify at Score Authorised signature 0123456789%★'], [400, 700]);
  const page = pdf.addPage([W, H]);
  const primary = d.primaryColor;
  const accent = d.accentColor;
  const logo = await embed(pdf, d.logo);
  const signature = await embed(pdf, d.signature);

  // Content area (left edge, width, centre) per layout.
  let left = 70;
  let width = W - 140;
  if (d.layout === 'modern') {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: WHITE });
    page.drawRectangle({ x: 0, y: 0, width: 230, height: H, color: hexRgb(primary) });
    page.drawRectangle({ x: 230, y: 0, width: 6, height: H, color: hexRgb(accent) });
    for (let i = 0; i < 9; i++) page.drawCircle({ x: 40 + (i % 3) * 75, y: 60 + Math.floor(i / 3) * 26, size: 2, color: mix(primary, 0.35) });
    if (logo) {
      const s = logo.scaleToFit(150, 80);
      page.drawRectangle({ x: 115 - s.width / 2 - 12, y: H - 70 - s.height - 12, width: s.width + 24, height: s.height + 24, color: WHITE });
      page.drawImage(logo, { x: 115 - s.width / 2, y: H - 70 - s.height, width: s.width, height: s.height });
    }
    const nameLines = wrap(fonts, d.companyName, 15, 700, 180);
    nameLines.slice(0, 3).forEach((l, i) => centred(fonts, page, l, 115, (logo ? H - 200 : H - 90) - i * 19, 15, 700, WHITE));
    seal(fonts, page, 115, 170, 46, accent, score !== null ? `${score}%` : '★');
    left = 280;
    width = W - left - 60;
  } else if (d.layout === 'elegant') {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: mix(accent, 0.93) });
    page.drawRectangle({ x: 22, y: 22, width: W - 44, height: H - 44, borderColor: hexRgb(accent), borderWidth: 1.5 });
    page.drawRectangle({ x: 30, y: 30, width: W - 60, height: H - 60, borderColor: hexRgb(primary), borderWidth: 0.6 });
    for (const [x, y] of [[30, 30], [W - 30, 30], [30, H - 30], [W - 30, H - 30]] as const) page.drawCircle({ x, y, size: 7, color: hexRgb(accent) });
  } else {
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: WHITE });
    page.drawRectangle({ x: 16, y: 16, width: W - 32, height: H - 32, borderColor: hexRgb(primary), borderWidth: 10 });
    page.drawRectangle({ x: 32, y: 32, width: W - 64, height: H - 64, borderColor: hexRgb(accent), borderWidth: 1.5 });
    page.drawRectangle({ x: 16, y: H - 120, width: 10, height: 104, color: hexRgb(accent) });
    page.drawRectangle({ x: W - 26, y: 16, width: 10, height: 104, color: hexRgb(accent) });
  }
  const cx = left + width / 2;
  let y = H - 92;
  if (d.layout !== 'modern') {
    if (logo) {
      const s = logo.scaleToFit(170, 62);
      page.drawImage(logo, { x: cx - s.width / 2, y: y - s.height + 14, width: s.width, height: s.height });
      y -= s.height + 6;
    } else {
      centred(fonts, page, d.companyName, cx, y, fit(fonts, d.companyName, 20, 700, width), 700, hexRgb(primary));
      y -= 26;
    }
    if (logo) {
      centred(fonts, page, d.companyName, cx, y, 11, 700, MUTED);
      y -= 18;
    }
  } else y = H - 110;
  y -= 40;
  const title = d.title.toUpperCase();
  centred(fonts, page, title, cx, y, fit(fonts, title, 34, 700, width, 18), 700, hexRgb(primary));
  y -= 14;
  page.drawLine({ start: { x: cx - 90, y }, end: { x: cx + 90, y }, thickness: 1.5, color: hexRgb(accent) });
  y -= 40;
  centred(fonts, page, d.presentedText, cx, y, 13, 400, MUTED);
  y -= 54;
  const nameSize = fit(fonts, d.employeeName, 38, 700, width, 20);
  centred(fonts, page, d.employeeName, cx, y, nameSize, 700, INK);
  y -= 12;
  page.drawLine({ start: { x: cx - 160, y }, end: { x: cx + 160, y }, thickness: 0.7, color: mix(primary, 0.4) });
  y -= 36;
  for (const line of wrap(fonts, body, 13.5, 400, width - 60).slice(0, 4)) {
    centred(fonts, page, line, cx, y, 13.5, 400, INK);
    y -= 19;
  }
  if (tagline) {
    y -= 2;
    centred(fonts, page, tagline, cx, y, fit(fonts, tagline, 10.5, 700, width - 40, 8), 700, hexRgb(accent));
  }

  // Bottom row: date, seal (classic, elegant), signature; then the certificate number and QR code.
  const baseY = 132;
  // The modern design has its seal on the band, so its two columns sit clear of the QR code on the right.
  const colL = left + width * (d.layout === 'modern' ? 0.16 : 0.18);
  const colR = left + width * (d.layout === 'modern' ? 0.6 : 0.82);
  centred(fonts, page, longDate(d.completedOn), colL, baseY, 12, 700, INK);
  page.drawLine({ start: { x: colL - 80, y: baseY - 8 }, end: { x: colL + 80, y: baseY - 8 }, thickness: 0.6, color: MUTED });
  centred(fonts, page, 'Date of completion', colL, baseY - 22, 9.5, 400, MUTED);
  if (signature) {
    const s = signature.scaleToFit(140, 46);
    page.drawImage(signature, { x: colR - s.width / 2, y: baseY - 4, width: s.width, height: s.height });
  } else if (d.signatoryName) centred(fonts, page, d.signatoryName, colR, baseY, 12, 700, INK);
  page.drawLine({ start: { x: colR - 80, y: baseY - 8 }, end: { x: colR + 80, y: baseY - 8 }, thickness: 0.6, color: MUTED });
  centred(fonts, page, [d.signatoryName && signature ? d.signatoryName : '', d.signatoryTitle].filter(Boolean).join(', ') || 'Authorised signature', colR, baseY - 22, 9.5, 400, MUTED);
  if (d.layout !== 'modern') seal(fonts, page, cx, baseY + 4, 40, accent, score !== null ? `${score}%` : '★');
  qr(page, d.verifyUrl, W - (d.layout === 'modern' ? 120 : 118), 44, 62);
  fonts.draw(page, `Certificate ID: ${d.certificateNo}`, left, 52, 9, 700, INK);
  fonts.draw(page, `Verify at ${d.verifyUrl}`, left, 40, 8, 400, MUTED);
  return Buffer.from(await pdf.save());
}
