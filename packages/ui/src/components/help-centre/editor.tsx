'use client';
import { Bold, Eye, Heading2, ImagePlus, Link2, List, ListOrdered, Pencil, Quote, Table2, Video } from 'lucide-react';
import { useRef, useState } from 'react';
import { cn } from '../../cn';
import { Textarea } from '../form';
import { HelpBody } from './parts';

type Upload = (form: FormData) => Promise<{ ok: boolean; data?: { url: string }; message?: string }>;

/**
 * The help article text editor: plain text with simple marks (the same ones the help centre shows), a toolbar for
 * headings, bold, lists, notes, links, tables, pictures and videos, and a preview that renders exactly what readers
 * will see. Pictures upload through `upload` (the app's help media action) and are stored by SampCrew.
 */
export function HelpMarkdownEditor({
  value,
  onChange,
  upload,
  rows = 14,
  id,
  testId = 'help-body-editor',
}: {
  value: string;
  onChange: (v: string) => void;
  upload?: Upload;
  rows?: number;
  id?: string;
  testId?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const insert = (before: string, after = '', placeholder = '') => {
    const el = ref.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const picked = value.slice(start, end) || placeholder;
    const next = value.slice(0, start) + before + picked + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + picked.length);
    });
  };
  const block = (text: string) => {
    const el = ref.current;
    const at = el?.selectionStart ?? value.length;
    const pre = value.slice(0, at);
    const gap = !pre || pre.endsWith('\n\n') ? '' : pre.endsWith('\n') ? '\n' : '\n\n';
    onChange(`${pre}${gap}${text}\n\n${value.slice(at)}`);
  };
  const pick = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f || !upload) return;
    setNote('Uploading the picture…');
    const form = new FormData();
    form.set('file', f);
    const r = await upload(form);
    if (r.ok && r.data) {
      block(`![${f.name.replace(/[[\]]/g, '')}](${r.data.url})`);
      setNote(null);
    } else setNote(r.message ?? 'The picture could not be uploaded');
    if (file.current) file.current.value = '';
  };
  const tool = 'inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-bg-subtle hover:text-fg disabled:opacity-40';
  return (
    <div className="rounded-lg border border-border" data-testid={`${testId}-editor`}>
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border bg-bg-subtle/50 px-1.5 py-1" role="toolbar" aria-label="Formatting">
        <button type="button" className={tool} title="Heading" aria-label="Heading" onClick={() => block('## Heading')} disabled={preview}>
          <Heading2 className="size-4" />
        </button>
        <button type="button" className={tool} title="Bold" aria-label="Bold" onClick={() => insert('**', '**', 'bold text')} disabled={preview}>
          <Bold className="size-4" />
        </button>
        <button type="button" className={tool} title="Bulleted list" aria-label="Bulleted list" onClick={() => block('- First point\n- Second point')} disabled={preview}>
          <List className="size-4" />
        </button>
        <button type="button" className={tool} title="Numbered list" aria-label="Numbered list" onClick={() => block('1. First step\n2. Second step')} disabled={preview}>
          <ListOrdered className="size-4" />
        </button>
        <button type="button" className={tool} title="Note" aria-label="Note" onClick={() => block('> Important: ')} disabled={preview}>
          <Quote className="size-4" />
        </button>
        <button type="button" className={tool} title="Link" aria-label="Link" onClick={() => insert('[', '](/help)', 'link text')} disabled={preview}>
          <Link2 className="size-4" />
        </button>
        <button type="button" className={tool} title="Table" aria-label="Table" onClick={() => block('| Column | Column |\n| --- | --- |\n| Value | Value |')} disabled={preview}>
          <Table2 className="size-4" />
        </button>
        {upload && (
          <button type="button" className={tool} title="Picture" aria-label="Insert a picture" onClick={() => file.current?.click()} disabled={preview}>
            <ImagePlus className="size-4" />
          </button>
        )}
        <button type="button" className={tool} title="Video" aria-label="Insert a video" onClick={() => block('@video https://www.youtube.com/watch?v=')} disabled={preview}>
          <Video className="size-4" />
        </button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          aria-label="Picture file"
          onChange={(e) => void pick(e.target.files)}
          data-testid={`${testId}-image`}
        />
        <span className="ml-auto" />
        <button
          type="button"
          onClick={() => setPreview(!preview)}
          className={cn('inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs', preview ? 'bg-accent-subtle text-accent' : 'text-fg-muted hover:bg-bg-subtle')}
          data-testid={`${testId}-preview`}
        >
          {preview ? (
            <>
              <Pencil className="size-3.5" aria-hidden />
              Write
            </>
          ) : (
            <>
              <Eye className="size-3.5" aria-hidden />
              Preview
            </>
          )}
        </button>
      </div>
      {preview ? (
        <div className="min-h-40 p-3" data-testid={`${testId}-rendered`}>
          {value.trim() ? <HelpBody text={value} /> : <p className="text-sm text-fg-subtle">Nothing written yet.</p>}
        </div>
      ) : (
        <Textarea
          ref={ref}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
          className="rounded-none border-0 font-mono text-[13px] focus-visible:ring-0"
          data-testid={testId}
        />
      )}
      {note && <p className="border-t border-border px-3 py-1.5 text-xs text-fg-muted">{note}</p>}
    </div>
  );
}

/** One item per line (symptoms, causes, keywords). */
export function LinesInput({ value, onChange, rows = 3, placeholder, testId }: { value: string[]; onChange: (v: string[]) => void; rows?: number; placeholder?: string; testId?: string }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <Textarea
      value={text}
      rows={rows}
      placeholder={placeholder}
      data-testid={testId}
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}
