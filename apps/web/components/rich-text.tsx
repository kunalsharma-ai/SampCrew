'use client';
import { cn } from '@crew/ui';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Eraser, Heading1, Heading2, Heading3, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Loader2,
  Minus, Quote, Redo2, Strikethrough, Underline, Undo2,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cleanPastedHtml } from '@/lib/clean-paste';

type Tool = { cmd: string; arg?: string; icon: typeof Bold; label: string };

const BASIC: Tool[] = [
  { cmd: 'bold', icon: Bold, label: 'Bold' },
  { cmd: 'italic', icon: Italic, label: 'Italic' },
  { cmd: 'underline', icon: Underline, label: 'Underline' },
  { cmd: 'formatBlock', arg: 'h3', icon: Heading2, label: 'Heading' },
  { cmd: 'insertUnorderedList', icon: List, label: 'Bulleted list' },
  { cmd: 'insertOrderedList', icon: ListOrdered, label: 'Numbered list' },
  { cmd: 'formatBlock', arg: 'blockquote', icon: Quote, label: 'Quote' },
];

/** The announcement editor's toolbar, in groups. */
const POST_GROUPS: Tool[][] = [
  [{ cmd: 'undo', icon: Undo2, label: 'Undo' }, { cmd: 'redo', icon: Redo2, label: 'Redo' }],
  [{ cmd: 'formatBlock', arg: 'h1', icon: Heading1, label: 'Big heading' }, { cmd: 'formatBlock', arg: 'h2', icon: Heading2, label: 'Heading' }, { cmd: 'formatBlock', arg: 'h3', icon: Heading3, label: 'Small heading' }],
  [{ cmd: 'bold', icon: Bold, label: 'Bold' }, { cmd: 'italic', icon: Italic, label: 'Italic' }, { cmd: 'underline', icon: Underline, label: 'Underline' }, { cmd: 'strikeThrough', icon: Strikethrough, label: 'Strikethrough' }],
  [{ cmd: 'justifyLeft', icon: AlignLeft, label: 'Align left' }, { cmd: 'justifyCenter', icon: AlignCenter, label: 'Centre' }, { cmd: 'justifyRight', icon: AlignRight, label: 'Align right' }],
  [{ cmd: 'insertUnorderedList', icon: List, label: 'Bulleted list' }, { cmd: 'insertOrderedList', icon: ListOrdered, label: 'Numbered list' }, { cmd: 'formatBlock', arg: 'blockquote', icon: Quote, label: 'Quote' }, { cmd: 'insertHorizontalRule', icon: Minus, label: 'Divider line' }],
];

/** Colours that stay readable in the light, dark and colourful themes (the server keeps only such colours). */
export const TEXT_COLOURS = [
  { name: 'Saffron', value: '#c2410c' }, { name: 'Red', value: '#b91c1c' }, { name: 'Rose', value: '#be185d' }, { name: 'Purple', value: '#7e22ce' },
  { name: 'Blue', value: '#1d4ed8' }, { name: 'Teal', value: '#0f766e' }, { name: 'Green', value: '#15803d' }, { name: 'Gold', value: '#a16207' },
];
export const HIGHLIGHTS = [
  { name: 'Yellow', value: '#fde68a' }, { name: 'Orange', value: '#fed7aa' }, { name: 'Pink', value: '#fbcfe8' }, { name: 'Lilac', value: '#e9d5ff' }, { name: 'Sky', value: '#bfdbfe' }, { name: 'Mint', value: '#bbf7d0' },
];

const btn = 'rounded p-1.5 text-fg-muted hover:bg-bg-subtle hover:text-fg disabled:opacity-40';

/**
 * A rich-text editor. "basic" (HR emails) has bold, italic, underline, heading, lists, quote and links. "post"
 * (announcements) adds headings, alignment, colours, highlights, divider lines, pictures (uploaded, also pasted or
 * dropped in), undo and clear formatting, and cleans pasted templates on the spot (cleanPastedHtml) so what the
 * writer sees is what people get. The HTML is cleaned again on the server, which keeps only this formatting.
 */
export function RichTextEditor({ value, onChange, label, placeholder, variant = 'basic', onUploadImage, onNotice, minHeight }: {
  value: string;
  onChange: (html: string) => void;
  label: string;
  placeholder?: string;
  variant?: 'basic' | 'post';
  /** Uploads a picture and returns its address (post variant). */
  onUploadImage?: (file: File) => Promise<string | null>;
  /** Tells the writer something about a paste (for example outside pictures left out). */
  onNotice?: (text: string) => void;
  minHeight?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState<string | null>(null);
  const [palette, setPalette] = useState<'color' | 'highlight' | null>(null);
  const [uploading, setUploading] = useState(0);
  // The editor owns its content while typing; outside changes (opening a draft, using a template) are applied once.
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value && document.activeElement !== ref.current) ref.current.innerHTML = value;
  }, [value]);
  const emit = () => onChange(ref.current?.innerHTML ?? '');
  const keepSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && ref.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
  };
  const restore = () => {
    ref.current?.focus();
    const sel = window.getSelection();
    if (saved.current && sel) { sel.removeAllRanges(); sel.addRange(saved.current); }
  };
  const run = (cmd: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor' ? 'true' : 'false');
    document.execCommand(cmd, false, arg);
    emit();
  };
  const insertHtml = (html: string) => {
    restore();
    document.execCommand('insertHTML', false, html);
    keepSelection();
    emit();
  };
  const uploadImages = async (files: File[]) => {
    if (!onUploadImage) return;
    for (const f of files.filter((x) => /^image\/(png|jpeg|webp|gif)$/.test(x.type)).slice(0, 10)) {
      setUploading((n) => n + 1);
      try {
        const href = await onUploadImage(f);
        if (href) insertHtml(`<p style="text-align:center"><img src="${href}?view=1" alt="${f.name.replace(/[<>"&]/g, '').replace(/\.[a-z]+$/i, '')}"></p><p><br></p>`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const tool = (t: Tool) => (
    <button key={`${t.cmd}${t.arg ?? ''}`} type="button" title={t.label} aria-label={t.label} className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => run(t.cmd, t.arg)}>
      <t.icon className="size-4" />
    </button>
  );
  const sep = (k: string): ReactNode => <span key={k} aria-hidden className="mx-0.5 my-1 w-px self-stretch bg-border" />;
  const post = variant === 'post';
  return (
    <div className="rounded-lg border border-border bg-surface focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/20">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-0.5 rounded-t-lg border-b border-border bg-surface/95 p-1 backdrop-blur" role="toolbar" aria-label="Formatting">
        {post ? POST_GROUPS.flatMap((g, i) => [...(i ? [sep(`s${i}`)] : []), ...g.map(tool)]) : BASIC.map(tool)}
        {post && sep('s-colour')}
        {post && (['color', 'highlight'] as const).map((kind) => (
          <span key={kind} className="relative">
            <button type="button" title={kind === 'color' ? 'Text colour' : 'Highlight'} aria-label={kind === 'color' ? 'Text colour' : 'Highlight'} aria-expanded={palette === kind} className={btn}
              onMouseDown={(e) => { e.preventDefault(); keepSelection(); }} onClick={() => setPalette(palette === kind ? null : kind)}>
              {kind === 'color' ? <Baseline className="size-4" /> : <Highlighter className="size-4" />}
            </button>
            {palette === kind && (
              <span className="absolute left-0 top-full z-20 mt-1 flex w-max gap-1 rounded-lg border border-border bg-surface-raised p-1.5 shadow-pop" role="menu">
                {(kind === 'color' ? TEXT_COLOURS : HIGHLIGHTS).map((c) => (
                  <button key={c.value} type="button" role="menuitem" title={c.name} aria-label={c.name} className="size-6 rounded-full border border-black/10 ring-offset-1 hover:ring-2 hover:ring-accent" style={{ background: c.value }}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => { restore(); run(kind === 'color' ? 'foreColor' : 'hiliteColor', c.value); setPalette(null); }} />
                ))}
              </span>
            )}
          </span>
        ))}
        <button type="button" title="Link" aria-label="Link" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => { keepSelection(); setLink('https://'); }}>
          <Link2 className="size-4" />
        </button>
        {post && onUploadImage && (
          <>
            <button type="button" title="Insert picture" aria-label="Insert picture" className={btn} onMouseDown={(e) => { e.preventDefault(); keepSelection(); }} onClick={() => fileRef.current?.click()} data-testid="insert-picture">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-testid="insert-picture-input" onChange={(e) => { void uploadImages(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          </>
        )}
        {post && <button type="button" title="Clear formatting" aria-label="Clear formatting" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={() => { run('removeFormat'); run('formatBlock', 'p'); }}><Eraser className="size-4" /></button>}
        {link !== null && (
          <span className="flex items-center gap-1">
            <input aria-label="Link address" className="h-7 w-56 rounded border border-border bg-surface px-2 text-xs" value={link} onChange={(e) => setLink(e.target.value)} autoFocus />
            <button type="button" className="rounded px-2 py-1 text-xs font-medium text-accent hover:bg-bg-subtle" onClick={() => {
              const url = link.trim();
              setLink(null);
              if (!/^(https?:\/\/|mailto:)\S+$/i.test(url)) return;
              restore();
              const sel = window.getSelection();
              if (sel && sel.isCollapsed) document.execCommand('insertHTML', false, `<a href="${url.replace(/"/g, '&quot;')}">${url.replace(/</g, '&lt;')}</a>`);
              else document.execCommand('createLink', false, url);
              emit();
            }}>Add link</button>
            <button type="button" className="rounded px-1 py-1 text-xs text-fg-muted" onClick={() => setLink(null)}>Cancel</button>
          </span>
        )}
      </div>
      <div
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        data-testid="rich-text"
        style={minHeight ? { minHeight } : undefined}
        className={cn(post ? 'prose-post min-h-80 px-4 py-3' : 'prose-email min-h-48 px-3 py-2 text-[0.8125rem]', 'outline-none empty:before:text-fg-subtle empty:before:content-[attr(data-placeholder)]')}
        onInput={emit}
        onBlur={() => { keepSelection(); emit(); }}
        onKeyUp={keepSelection}
        onMouseUp={keepSelection}
        onPaste={post ? (e) => {
          const files = Array.from(e.clipboardData.files);
          const html = e.clipboardData.getData('text/html');
          if (files.length && !html) {
            e.preventDefault();
            keepSelection();
            void uploadImages(files);
            return;
          }
          if (!html) return;
          e.preventDefault();
          keepSelection();
          const clean = cleanPastedHtml(html);
          insertHtml(clean.html);
          if (clean.droppedImages) onNotice?.(`${clean.droppedImages} ${clean.droppedImages === 1 ? 'picture' : 'pictures'} from the pasted content ${clean.droppedImages === 1 ? 'was' : 'were'} left out because ${clean.droppedImages === 1 ? 'it lives' : 'they live'} on another website. Add ${clean.droppedImages === 1 ? 'it' : 'them'} with Insert picture.`);
        } : undefined}
        onDrop={post && onUploadImage ? (e) => {
          const files = Array.from(e.dataTransfer.files);
          if (!files.length) return;
          e.preventDefault();
          void uploadImages(files);
        } : undefined}
      />
    </div>
  );
}

/** Shows rich text that the server already cleaned (HR emails, announcements). */
export function RichTextView({ html, className }: { html: string; className?: string }) {
  return <div className={cn(className?.includes('prose-post') ? '' : 'prose-email text-[0.8125rem]', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
