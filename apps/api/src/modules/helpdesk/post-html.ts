import { cleanPostStyle, POST_IMAGE_SRC, POST_TAGS } from '@crew/contracts';
import sanitizeHtml from 'sanitize-html';

const STYLED = ['p', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'li', 'td', 'th', 'b', 'strong', 'i', 'em', 'u', 'mark', 'blockquote', 'figure', 'figcaption', 'table', 'caption'];

/**
 * Cleans an announcement body (typed, or a template pasted from Word, Outlook, Google Docs or a web page) so it keeps
 * its look (headings, lists, tables, colours, alignment, pictures, links) and nothing that can run or track:
 * scripts, event handlers, forms, frames, outside pictures, fonts and page layout are dropped, and colours that would
 * vanish in the light or dark theme are left out (see cleanPostStyle). Pictures must be files uploaded to SampCrew.
 */
export function safePostHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [...POST_TAGS],
    allowedAttributes: {
      ...Object.fromEntries(STYLED.map((t) => [t, ['style']])),
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
      td: ['colspan', 'rowspan', 'style'],
      th: ['colspan', 'rowspan', 'style'],
    },
    // The transform below has already cleaned each style; these only let its output through.
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-f]{6}$/], 'background-color': [/^#[0-9a-f]{6}$/], 'text-align': [/^(left|right|center|justify)$/],
        'font-weight': [/^700$/], 'font-style': [/^italic$/], 'text-decoration': [/^(underline|line-through)$/], 'font-size': [/^\d{2}px$/],
      },
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: [] },
    allowProtocolRelative: false,
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'title', 'head', 'xml', 'svg', 'math', 'iframe', 'object'],
    transformTags: {
      '*': (tagName, attribs) => {
        const out = { ...attribs };
        if ('style' in out) {
          const style = cleanPostStyle(out.style);
          if (style) out.style = style;
          else delete out.style;
        }
        // Word marks bold text with <b style="font-weight:normal"> wrappers; headings and cells keep their own weight.
        return { tagName: tagName === 'center' ? 'p' : tagName, attribs: tagName === 'center' ? { ...out, style: 'text-align:center' } : out };
      },
      // Links open in a new tab; a link to anything but a web page, email or phone number keeps only its text.
      a: (_tag, attribs) => (/^(https?:\/\/|mailto:|tel:)/i.test((attribs.href ?? '').trim())
        ? { tagName: 'a', attribs: { href: attribs.href!.trim(), target: '_blank', rel: 'noopener noreferrer' } }
        : { tagName: 'span', attribs: {} as Record<string, string> }),
      img: (_tag, attribs) => {
        const m = POST_IMAGE_SRC.exec((attribs.src ?? '').trim());
        const size = (v?: string) => (v && /^\d{1,4}$/.test(v) && Number(v) <= 2000 ? v : undefined);
        return {
          tagName: 'img',
          attribs: m
            ? Object.fromEntries(Object.entries({ src: `/announcement-files/${m[1]}?view=1`, alt: (attribs.alt ?? '').slice(0, 200), width: size(attribs.width), height: size(attribs.height) }).filter((e) => e[1] !== undefined)) as Record<string, string>
            : {},
        };
      },
    },
    // Pictures from anywhere else, and empty links, are dropped.
    exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
  })
    // Empty paragraphs Word leaves between blocks.
    .replace(/(<p>(\s|&nbsp;|<br \/>)*<\/p>){2,}/g, '<p><br /></p>')
    .trim();
}
