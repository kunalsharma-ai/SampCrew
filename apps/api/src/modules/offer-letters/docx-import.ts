import { strFromU8, unzipSync } from 'fflate';

/**
 * Reads the company's own offer letter from a Word file (4 December 2026, Kunal: "the exact header, footer, all the
 * content should be same"): the text with bold, headings and page breaks kept, Word mail-merge fields as «Name», a salary
 * table turned into {{salary_table}}, and the pictures and text of the default header and footer, at the size and
 * position Word gives them. Only what is needed is unpacked, each part size-capped.
 */
export interface DocxImage { bytes: Buffer; contentType: 'image/png' | 'image/jpeg'; fileName: string; widthMm: number; heightMm: number; align: 'full' | 'left' | 'center' | 'right' }
export interface DocxLetter {
  title: string | null;
  text: string;
  header: DocxImage | null;
  footer: DocxImage | null;
  footerText: string | null;
  /** A table that looked like a salary breakdown was replaced by {{salary_table}}. */
  salaryTable: boolean;
}

export class DocxImportError extends Error {}

const MAX_PART = 25 * 1024 * 1024;
const EMU_PER_MM = 36000;

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

const isBold = (rPr: string) => /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(rPr);

/** One paragraph's text: runs with bold marked as **...**, tabs as spaces, merge fields as «Name». */
function paragraphText(p: string): { text: string; heading: boolean; pageBreakBefore: boolean; spaceAfter: number | null } {
  // Simple merge fields first: <w:fldSimple w:instr=" MERGEFIELD Candidate_Name "> ... </w:fldSimple>.
  let xml = p.replace(/<w:fldSimple\b[^>]*w:instr="([^"]*)"[^>]*>([\s\S]*?)<\/w:fldSimple>/g, (whole, instr: string) => {
    const m = /MERGEFIELD\s+"?([^"\\]+?)"?(\s|\\|$)/i.exec(decode(instr));
    return m ? `<w:r><w:t>«${m[1]!.replace(/_/g, ' ').trim()}»</w:t></w:r>` : whole;
  });
  xml = xml.replace(/<w:fldSimple\b[^>]*\/>/g, '');
  const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(xml)?.[1] ?? '';
  const heading = /^(heading\s?\d|title|subtitle)$/i.test(style) || /^Heading\d$/i.test(style);
  const pageBreakBefore = /<w:pageBreakBefore(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(xml);
  const after = /<w:pPr>[\s\S]*?<w:spacing\b[^>]*w:after="(\d+)"/.exec(xml)?.[1];
  const spaceAfter = after === undefined ? null : Number(after);
  const runs: { text: string; bold: boolean }[] = [];
  let field: 'none' | 'instr' | 'result' = 'none';
  let instr = '';
  for (const r of xml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)) {
    const inner = r[1]!;
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(inner)?.[1] ?? '';
    const bold = isBold(rPr);
    for (const t of inner.matchAll(/<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:t\b[^>]*\/>|<w:(tab)\b[^>]*\/>|<w:br\b([^>]*)\/>|<w:(cr)\b[^>]*\/>/g)) {
      if (t[1] === 'begin') { field = 'instr'; instr = ''; continue; }
      if (t[1] === 'separate') {
        const m = /MERGEFIELD\s+"?([^"\\]+?)"?(\s|\\|$)/i.exec(instr);
        if (m) runs.push({ text: `«${m[1]!.replace(/_/g, ' ').trim()}»`, bold });
        field = m ? 'result' : 'none';
        continue;
      }
      if (t[1] === 'end') { if (field === 'instr') { const m = /MERGEFIELD\s+"?([^"\\]+?)"?(\s|\\|$)/i.exec(instr); if (m) runs.push({ text: `«${m[1]!.replace(/_/g, ' ').trim()}»`, bold }); } field = 'none'; continue; }
      if (t[2] !== undefined) { if (field === 'instr') instr += decode(t[2]); continue; }
      if (field !== 'none') continue;
      if (t[3] !== undefined) runs.push({ text: decode(t[3]), bold });
      else if (t[4]) runs.push({ text: '    ', bold: false });
      else if (t[5] !== undefined) runs.push({ text: /w:type="page"/.test(t[5]) ? '\n[page break]\n' : '\n', bold: false });
      else if (t[6]) runs.push({ text: '\n', bold: false });
    }
  }
  const plain = runs.map((r) => r.text).join('');
  const allBold = runs.filter((r) => r.text.trim()).every((r) => r.bold) && plain.trim() !== '';
  let text: string;
  if (heading) text = plain;
  else if (allBold) text = plain.split('\n').map((l) => (l.trim() && l.trim() !== '[page break]' ? `**${l.trim()}**` : l)).join('\n');
  else {
    // Bold runs next to each other are joined into one **...**.
    const merged: { text: string; bold: boolean }[] = [];
    for (const r of runs) {
      const last = merged[merged.length - 1];
      if (last && last.bold === r.bold) last.text += r.text; else merged.push({ ...r });
    }
    text = merged.map((r) => (r.bold && r.text.trim() && !r.text.includes('\n') ? r.text.replace(/^(\s*)(.*?)(\s*)$/, '$1**$2**$3') : r.text)).join('');
  }
  return { text: text.replace(/[ \t]+$/gm, ''), heading, pageBreakBefore, spaceAfter };
}

const SALARY_WORDS = /\b(basic|hra|house rent|ctc|cost to company|gross|allowance|provident|pf|esi|take[- ]home|special allowance|per annum|monthly)\b/gi;

function tableText(tbl: string): { lines: string[]; salary: boolean } {
  const rows = [...tbl.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((r) =>
    [...r[1]!.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1]!.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g)].map((p) => paragraphText(p[0]).text.replace(/\*\*/g, '').trim()).filter(Boolean).join(' ')),
  );
  const flat = rows.flat().join(' ');
  const hits = new Set([...flat.matchAll(SALARY_WORDS)].map((m) => m[1]!.toLowerCase())).size;
  if (hits >= 3) return { lines: ['{{salary_table}}'], salary: true };
  return { lines: rows.map((cells) => cells.filter(Boolean).join('    ')).filter(Boolean), salary: false };
}

function rels(files: Record<string, Uint8Array>, part: string): Map<string, { type: string; target: string }> {
  const dir = part.slice(0, part.lastIndexOf('/') + 1);
  const file = files[`${dir}_rels/${part.slice(dir.length)}.rels`];
  const out = new Map<string, { type: string; target: string }>();
  if (!file) return out;
  for (const m of strFromU8(file).matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const a = m[1]!;
    const id = /\bId="([^"]+)"/.exec(a)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(a)?.[1];
    const type = /\bType="([^"]+)"/.exec(a)?.[1] ?? '';
    if (id && target && !/TargetMode="External"/.test(a)) out.set(id, { type, target: target.startsWith('/') ? target.slice(1) : `${dir}${target}`.replace(/[^/]+\/\.\.\//g, '') });
  }
  return out;
}

const sniff = (b: Uint8Array): 'image/png' | 'image/jpeg' | null =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : null;

/** The first PNG or JPEG of a header or footer part, with its size and alignment; and the part's text. */
function headerPart(files: Record<string, Uint8Array>, part: string | null): { image: DocxImage | null; text: string } {
  if (!part || !files[part]) return { image: null, text: '' };
  const xml = strFromU8(files[part]!);
  const r = rels(files, part);
  let image: DocxImage | null = null;
  for (const d of xml.matchAll(/<w:drawing>([\s\S]*?)<\/w:drawing>/g)) {
    const blip = /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(d[1]!)?.[1];
    const target = blip ? r.get(blip)?.target : undefined;
    const bytes = target ? files[target] : undefined;
    const type = bytes ? sniff(bytes) : null;
    if (!bytes || !type) continue;
    const ext = /<wp:extent\s+cx="(\d+)"\s+cy="(\d+)"/.exec(d[1]!);
    const widthMm = ext ? Number(ext[1]) / EMU_PER_MM : 60;
    const heightMm = ext ? Number(ext[2]) / EMU_PER_MM : 20;
    const posAlign = /<wp:positionH\b[^>]*>\s*<wp:align>(left|center|right)<\/wp:align>/.exec(d[1]!)?.[1];
    const pStart = xml.lastIndexOf('<w:p', d.index);
    const jc = /<w:jc\s+w:val="(left|center|right|start|end)"/.exec(xml.slice(pStart, d.index))?.[1];
    const align = widthMm >= 170 ? 'full' : ((posAlign ?? (jc === 'end' ? 'right' : jc === 'start' ? 'left' : jc)) as DocxImage['align'] | undefined) ?? 'left';
    image = { bytes: Buffer.from(bytes), contentType: type, fileName: target!.split('/').pop()!, widthMm: Math.round(widthMm * 10) / 10, heightMm: Math.min(80, Math.round(heightMm * 10) / 10), align };
    break;
  }
  const text = [...xml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)].map((p) => paragraphText(p[0]).text.replace(/\*\*/g, '').trim()).filter(Boolean).join('\n');
  return { image, text };
}

export function readDocxLetter(data: Buffer): DocxLetter {
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw new DocxImportError('This is not a Word (.docx) file. Save it in Word as .docx and upload it again.');
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(data), {
      filter: (f) => f.originalSize <= MAX_PART && (/^word\/(document|styles|header\d*|footer\d*)\.xml$/.test(f.name) || /^word\/_rels\/[^/]+\.rels$/.test(f.name) || /^word\/media\//.test(f.name) || f.name === 'docProps/core.xml'),
    });
  } catch {
    throw new DocxImportError('The Word file could not be opened. Save it again in Word as .docx and upload it.');
  }
  const doc = files['word/document.xml'];
  if (!doc) throw new DocxImportError('This file has no Word document inside. Upload the offer letter saved as .docx.');
  const xml = strFromU8(doc);
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? '';
  const styles = files['word/styles.xml'] ? strFromU8(files['word/styles.xml']) : '';
  const defaultAfter = Number(/<w:pPrDefault>[\s\S]*?<w:spacing\b[^>]*w:after="(\d+)"/.exec(styles)?.[1] ?? /<w:style\b[^>]*w:styleId="Normal"[\s\S]*?<w:spacing\b[^>]*w:after="(\d+)"/.exec(styles)?.[1] ?? 0);
  const lines: string[] = [];
  let salaryTable = false;
  for (const m of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g)) {
    if (m[0].startsWith('<w:tbl')) {
      const t = tableText(m[0]);
      if (t.salary) salaryTable = true;
      lines.push(...t.lines, '');
      continue;
    }
    const p = paragraphText(m[0]);
    if (p.pageBreakBefore && lines.length) lines.push('[page break]');
    lines.push(p.heading && p.text.trim() ? `# ${p.text.trim()}` : p.text);
    // Word spaces paragraphs apart (its Normal style, or the paragraph's own spacing) instead of empty lines: keep it.
    if (p.text.trim() && (p.spaceAfter ?? defaultAfter) >= 100) lines.push('');
  }
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  if (text.replace(/\s/g, '').length < 20) throw new DocxImportError('The Word file has almost no text. Upload the offer letter itself.');
  // The default header and footer of the document's last section (Word's own choice when there are several).
  const docRels = rels(files, 'word/document.xml');
  const ref = (kind: 'header' | 'footer') => {
    const all = [...xml.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*w:type="(default|first)"[^>]*r:id="([^"]+)"`, 'g'))];
    const pick = all.filter((a) => a[1] === 'default').pop() ?? all.pop();
    const id = pick?.[2] ?? [...xml.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*r:id="([^"]+)"`, 'g'))].pop()?.[1];
    return id ? docRels.get(id)?.target ?? null : null;
  };
  const header = headerPart(files, ref('header'));
  const footer = headerPart(files, ref('footer'));
  const title = files['docProps/core.xml'] ? decode(/<dc:title>([\s\S]*?)<\/dc:title>/.exec(strFromU8(files['docProps/core.xml']))?.[1] ?? '').trim() || null : null;
  return {
    title: title && title.length <= 120 ? title : null,
    text: text.slice(0, 30_000),
    header: header.image,
    footer: footer.image,
    footerText: footer.text ? footer.text.split('\n').slice(0, 4).join('\n').slice(0, 400) : null,
    salaryTable,
  };
}
