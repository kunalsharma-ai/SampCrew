/**
 * Reads an announcement body (HTML the server already cleaned to a small set of tags and styles) into a tree the
 * phone app draws with native views: headings, paragraphs, lists, quotes, tables, pictures, divider lines, links and
 * inline bold, italic, underline, colours and highlights. Unknown tags keep their text. Pure, so it is unit tested.
 */
export type PostNode = { kind: 'text'; text: string } | { kind: 'el'; tag: string; attrs: Record<string, string>; children: PostNode[] };

const VOID = new Set(['br', 'hr', 'img']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) out[m[1]!.toLowerCase()] = decodeEntities(m[2]!);
  return out;
}

export function parsePostHtml(html: string): PostNode[] {
  const root: PostNode = { kind: 'el', tag: 'root', attrs: {}, children: [] };
  const stack: Extract<PostNode, { kind: 'el' }>[] = [root as Extract<PostNode, { kind: 'el' }>];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z-]+(?:\s*=\s*"[^"]*")?)*)\s*\/?>|([^<]+)|(<)/g;
  for (const m of html.matchAll(re)) {
    const top = stack[stack.length - 1]!;
    if (m[3] !== undefined || m[4] !== undefined) {
      const text = decodeEntities(m[3] ?? '<');
      if (text) top.children.push({ kind: 'text', text });
      continue;
    }
    const tag = m[1]!.toLowerCase();
    if (m[0].startsWith('</')) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const el: Extract<PostNode, { kind: 'el' }> = { kind: 'el', tag, attrs: parseAttrs(m[2] ?? ''), children: [] };
    top.children.push(el);
    if (!VOID.has(tag) && !m[0].endsWith('/>')) stack.push(el);
  }
  return (root as Extract<PostNode, { kind: 'el' }>).children;
}

/** The styles the server keeps, read from a style attribute. */
export interface PostStyle {
  color?: string;
  backgroundColor?: string;
  textAlign?: 'left' | 'right' | 'center' | 'justify';
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fontSize?: number;
}

export function readStyle(style: string | undefined): PostStyle {
  const out: PostStyle = {};
  for (const decl of (style ?? '').split(';')) {
    const [p, v] = decl.split(':').map((x) => x?.trim().toLowerCase());
    if (!p || !v) continue;
    if (p === 'color' && /^#[0-9a-f]{6}$/.test(v)) out.color = v;
    else if (p === 'background-color' && /^#[0-9a-f]{6}$/.test(v)) out.backgroundColor = v;
    else if (p === 'text-align' && ['left', 'right', 'center', 'justify'].includes(v)) out.textAlign = v as PostStyle['textAlign'];
    else if (p === 'font-weight') out.bold = v === '700' || v === 'bold';
    else if (p === 'font-style') out.italic = v === 'italic';
    else if (p === 'text-decoration') { out.underline = v.includes('underline'); out.strike = v.includes('line-through'); }
    else if (p === 'font-size') { const n = parseInt(v, 10); if (n >= 10 && n <= 48) out.fontSize = n; }
  }
  return out;
}

const PICTURE = /^\/announcement-files\/([0-9a-f-]{36})/;
/** The file id behind a picture in the body. */
export const pictureId = (src: string | undefined) => PICTURE.exec(src ?? '')?.[1] ?? null;

/** A colour made lighter for the dark theme, so a mid-tone colour from a template stays readable. */
export function lighten(hex: string, amount = 0.45): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * amount);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

export const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'hr', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'figure', 'figcaption', 'pre', 'caption']);

/** Whether a node, or anything in it, needs its own block (so it cannot sit inside a line of text). */
export function hasBlock(n: PostNode): boolean {
  return n.kind === 'el' && (BLOCK_TAGS.has(n.tag) || n.children.some(hasBlock));
}
