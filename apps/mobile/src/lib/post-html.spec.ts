import { describe, expect, it } from 'vitest';
import { decodeEntities, hasBlock, lighten, parsePostHtml, pictureId, readStyle } from './post-html';

describe('announcement body on the phone', () => {
  it('reads the cleaned HTML into a tree, with pictures, tables and void tags', () => {
    const tree = parsePostHtml('<h2 style="text-align:center">Happy Diwali</h2><p>Office <b>closed</b> &amp; lit<br />up</p><img src="/announcement-files/11111111-2222-4333-8444-555555555555?view=1" alt="Diyas" /><table><tbody><tr><th>Day</th></tr><tr><td>Fri</td></tr></tbody></table>');
    expect(tree.map((n) => (n.kind === 'el' ? n.tag : 'text'))).toEqual(['h2', 'p', 'img', 'table']);
    const p = tree[1] as Extract<(typeof tree)[number], { kind: 'el' }>;
    expect(p.children.map((c) => (c.kind === 'text' ? c.text : c.tag))).toEqual(['Office ', 'b', ' & lit', 'br', 'up']);
    const img = tree[2] as Extract<(typeof tree)[number], { kind: 'el' }>;
    expect(pictureId(img.attrs.src)).toBe('11111111-2222-4333-8444-555555555555');
    expect(hasBlock(tree[3]!)).toBe(true);
    expect(hasBlock(p.children[1]!)).toBe(false);
  });

  it('keeps going with tags it does not close cleanly', () => {
    const tree = parsePostHtml('<p>One <i>two</p><p>three</p>');
    expect(tree).toHaveLength(2);
  });

  it('reads styles and lightens colours for the dark theme', () => {
    expect(readStyle('text-align:center;color:#c00000;font-weight:700;font-size:20px')).toEqual({ textAlign: 'center', color: '#c00000', bold: true, fontSize: 20 });
    expect(lighten('#000000', 0.5)).toBe('#808080');
    expect(decodeEntities('&lt;b&gt; &#8377;100 &nbsp;')).toBe('<b> ₹100  ');
  });
});
