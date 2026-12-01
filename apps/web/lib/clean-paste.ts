import { cleanPostStyle, POST_IMAGE_SRC, POST_TAGS } from '@crew/contracts';

const KEEP = new Set<string>(POST_TAGS);
const DROP = new Set(['script', 'style', 'meta', 'link', 'title', 'head', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'select', 'textarea', 'noscript', 'template', 'xml']);
const ATTRS: Record<string, string[]> = { a: ['href'], img: ['src', 'alt', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'] };

/**
 * Cleans HTML pasted into the announcement editor (from Word, Outlook, Google Docs, a web page or a saved template)
 * with the same rules the server applies, so the writer sees straight away what people will see. Pictures from other
 * websites are left out (they are counted, so the editor can say so); the server cleans everything again on save.
 */
export function cleanPastedHtml(html: string): { html: string; droppedImages: number } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let droppedImages = 0;
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) { child.remove(); continue; }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase().replace(/^o:/, '');
      if (DROP.has(tag) || tag.includes(':')) { el.remove(); continue; }
      walk(el);
      if (tag === 'img') {
        const m = POST_IMAGE_SRC.exec(el.getAttribute('src') ?? '');
        if (!m) { droppedImages++; el.remove(); continue; }
      }
      if (tag === 'center') {
        const p = doc.createElement('p');
        p.setAttribute('style', 'text-align:center');
        p.append(...Array.from(el.childNodes));
        el.replaceWith(p);
        continue;
      }
      if (!KEEP.has(tag) || (tag === 'a' && !/^(https?:\/\/|mailto:|tel:)/i.test(el.getAttribute('href') ?? ''))) {
        el.replaceWith(...Array.from(el.childNodes));
        continue;
      }
      const style = cleanPostStyle(el.getAttribute('style'));
      for (const a of Array.from(el.attributes)) if (!(ATTRS[tag] ?? []).includes(a.name)) el.removeAttribute(a.name);
      if (style) el.setAttribute('style', style);
      if (tag === 'a') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
    }
  };
  walk(doc.body);
  return { html: doc.body.innerHTML.replace(/(<p>(\s|&nbsp;|<br>)*<\/p>){2,}/g, '<p><br></p>').trim(), droppedImages };
}
