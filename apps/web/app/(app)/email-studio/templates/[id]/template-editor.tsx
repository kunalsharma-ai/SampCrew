'use client';
import {
  STUDIO_ART,
  STUDIO_BLOCK_LABEL,
  STUDIO_BLOCK_TYPES,
  STUDIO_DESIGN_LIST,
  STUDIO_VARIABLE_GROUP_LABEL,
  STUDIO_VARIABLE_GROUPS,
  STUDIO_VARIABLES,
  type StudioAccessView,
  type StudioBlock,
  type StudioBlockType,
  type StudioTemplateBody,
  type StudioTemplateDetail,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Dialog, Field, Input, Select, Textarea } from '@crew/ui';
import { ArrowDown, ArrowUp, Code2, Copy, Eye, EyeOff, GripVertical, History, Monitor, Plus, Redo2, RotateCcw, Send, Smartphone, Trash2, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import {
  createTemplateAction,
  defaultTemplateAction,
  deleteTemplateAction,
  duplicateTemplateAction,
  messageStatusAction,
  peopleAction,
  previewAction,
  restoreVersionAction,
  saveTemplateAction,
  templateStatusAction,
  testSendAction,
  type MessageStatus,
} from '../../actions';
import { DeliveryList, DesignSwatch, NoteLine } from '../../studio-views';
import { LabeledSwitch } from '../../labeled-switch';
import { useDeleteRetry } from '@/components/delete-guard';

type Note = { tone: 'success' | 'danger' | 'info'; text: string } | null;
type Body = StudioTemplateBody;

function newBlock(type: StudioBlockType): StudioBlock {
  switch (type) {
    case 'hero':
      return { type, art: 'rocket', title: '', subtitle: '' };
    case 'heading':
      return { type, text: 'A new heading', size: 'l', align: 'left' };
    case 'text':
      return { type, text: 'Write your message. **Bold**, *italic* and [links](https://example.com) work, and so do variables like {{recipient_first_name}}.', align: 'left', size: 15 };
    case 'message':
      return { type };
    case 'button':
      return { type, label: 'Open in SampCrew', url: '{{action_url}}', align: 'left' };
    case 'info':
      return {
        type,
        title: 'Details',
        rows: [
          { label: 'Employee', value: '{{employee_name}}' },
          { label: 'Date', value: '{{current_date}}' },
        ],
      };
    case 'status':
      return { type, label: 'Approved', tone: 'success' };
    case 'progress':
      return { type, label: 'Progress', value: '{{progress}}' };
    case 'divider':
      return { type, style: 'line' };
    case 'image':
      return { type, url: '', alt: '', width: 560, align: 'center' };
    case 'columns':
      return {
        type,
        columns: [
          { title: 'First', text: 'Something worth knowing.' },
          { title: 'Second', text: 'Something else worth knowing.' },
        ],
      };
    case 'callout':
      return { type, text: 'Something important to remember.', tone: 'info' };
    case 'spacer':
      return { type, height: 16 };
    case 'signature':
      return { type };
    case 'social':
      return { type };
  }
}

function blockSummary(b: StudioBlock): string {
  switch (b.type) {
    case 'hero':
      return b.imageUrl ? 'Your image' : b.art ? `Illustration: ${b.art}` : 'No picture';
    case 'heading':
    case 'text':
    case 'callout':
      return b.text.slice(0, 90);
    case 'button':
      return `${b.label} → ${b.url}`;
    case 'info':
      return b.rows.map((r) => r.label).join(', ');
    case 'status':
      return b.label;
    case 'progress':
      return `${b.label}: ${b.value}`;
    case 'image':
      return b.url || 'No image chosen';
    case 'columns':
      return b.columns.map((c) => c.title).join(' | ');
    case 'spacer':
      return `${b.height}px`;
    case 'divider':
      return b.style;
    default:
      return STUDIO_BLOCK_LABEL[b.type].hint;
  }
}

export function TemplateEditor({ template: t, access, images }: { template: StudioTemplateDetail; access: StudioAccessView; images: { id: string; url: string; name: string }[] }) {
  const router = useRouter();
  const start0: Body = t.pending
    ? {
        name: t.pending.name,
        subject: t.pending.subject,
        preheader: t.pending.preheader,
        design: t.pending.design,
        useBrandColours: t.pending.useBrandColours,
        blocks: t.pending.blocks,
        html: t.pending.html,
      }
    : { name: t.name, subject: t.subject, preheader: t.preheader, design: t.design, useBrandColours: t.useBrandColours, blocks: t.blocks, html: t.html };
  const [body, setBody] = useState<Body>(start0);
  const [past, setPast] = useState<Body[]>([]);
  const [future, setFuture] = useState<Body[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<'blocks' | 'html'>(t.html ? 'html' : 'blocks');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [preview, setPreview] = useState<{ subject: string; html: string; unknown: string[] } | null>(null);
  const [as, setAs] = useState<{ id: string | null; name: string }>({ id: null, name: 'Sample data' });
  const [note, setNote] = useState<Note>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testRows, setTestRows] = useState<MessageStatus[]>([]);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [personQ, setPersonQ] = useState('');
  const [people, setPeople] = useState<{ membershipId: string; name: string; email: string | null }[]>([]);
  const focused = useRef<{ el: HTMLInputElement | HTMLTextAreaElement; apply: (v: string) => void } | null>(null);
  const editable = t.canEdit;

  const change = useCallback((next: Body | ((b: Body) => Body)) => {
    setBody((b) => {
      const n = typeof next === 'function' ? next(b) : next;
      setPast((p) => [...p.slice(-49), b]);
      setFuture([]);
      return n;
    });
    setDirty(true);
  }, []);
  const undo = () => past.length && (setFuture((f) => [body, ...f]), setBody(past.at(-1)!), setPast(past.slice(0, -1)), setDirty(true));
  const redo = () => future.length && (setPast((p) => [...p, body]), setBody(future[0]!), setFuture(future.slice(1)), setDirty(true));
  const setBlock = (i: number, patch: Partial<StudioBlock>) => change((b) => ({ ...b, blocks: b.blocks.map((x, j) => (j === i ? ({ ...x, ...patch } as StudioBlock) : x)) }));
  const insertAt = (type: StudioBlockType, at: number) => {
    change((b) => ({ ...b, blocks: [...b.blocks.slice(0, at), newBlock(type), ...b.blocks.slice(at)] }));
    setSelected(at);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= body.blocks.length || from === to) return;
    change((b) => {
      const list = [...b.blocks];
      const [x] = list.splice(from, 1);
      list.splice(to, 0, x!);
      return { ...b, blocks: list };
    });
    setSelected(to);
  };

  // Live preview through the same renderer the real emails use.
  useEffect(() => {
    const h = setTimeout(async () => {
      const r = await previewAction({ ...body, html: mode === 'html' ? body.html : null, eventKey: t.eventKey, membershipId: as.id });
      if (r.ok && r.data) setPreview(r.data);
      else if (!r.ok) setNote({ tone: 'danger', text: r.message });
    }, 450);
    return () => clearTimeout(h);
  }, [body, mode, as.id, t.eventKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
      if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const track = (apply: (v: string) => void) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    focused.current = { el: e.currentTarget, apply };
  };
  const insertVar = (key: string) => {
    const f = focused.current;
    if (!f) return setNote({ tone: 'info', text: 'Click into the subject or a text field first, then pick a variable.' });
    const el = f.el;
    const at = el.selectionStart ?? el.value.length;
    const v = `${el.value.slice(0, at)}{{${key}}}${el.value.slice(el.selectionEnd ?? at)}`;
    f.apply(v);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + key.length + 4, at + key.length + 4);
    });
  };

  const save = (m: 'draft' | 'activate') =>
    start(async () => {
      const r = await saveTemplateAction(t.id, { ...body, html: mode === 'html' ? body.html : null, mode: m, version: t.version });
      if (!r.ok) return setNote({ tone: 'danger', text: r.message });
      setDirty(false);
      setNote({
        tone: 'success',
        text:
          m === 'draft'
            ? 'Draft saved. What is live has not changed.'
            : r.data?.status === 'pending_approval' || r.data?.pending?.submitted
              ? 'Sent to the Super Workspace for approval.'
              : 'Live. The next emails use it.',
      });
      router.refresh();
    });
  const retryDelete = useDeleteRetry();
  const simple = (fn: () => Promise<{ ok: boolean; message?: string; data?: unknown }>, after?: (d: unknown) => void) =>
    start(async () => {
      const r = await fn();
      setNote(r.ok ? { tone: 'success', text: r.message ?? 'Done.' } : { tone: 'danger', text: r.message ?? 'Something went wrong.' });
      if (r.ok) {
        after?.(r.data);
        router.refresh();
      }
    });
  const customise = () =>
    simple(
      () => createTemplateAction({ ...body, html: null, eventKey: t.eventKey, category: t.category, sourceId: t.id, blocks: [] }),
      (d) => router.push(`/email-studio/templates/${encodeURIComponent((d as StudioTemplateDetail).id)}`),
    );
  const resetToDefault = () =>
    t.eventKey &&
    start(async () => {
      const r = await defaultTemplateAction(t.eventKey!);
      if (r.ok && r.data) {
        change({ name: body.name, subject: r.data.subject, preheader: r.data.preheader, design: r.data.design, useBrandColours: r.data.useBrandColours, blocks: r.data.blocks, html: null });
        setMode('blocks');
        setNote({ tone: 'info', text: 'The default design is in the editor. Save to keep it.' });
      }
    });
  const sendTest = () =>
    start(async () => {
      if (dirty) {
        const s = await saveTemplateAction(t.id, { ...body, html: mode === 'html' ? body.html : null, mode: 'draft', version: t.version });
        if (!s.ok) return setTestMsg(s.message);
      }
      const to = testTo
        .split(/[,;\s]+/)
        .filter(Boolean)
        .slice(0, 5);
      const r = await testSendAction(t.id, to);
      if (!r.ok || !r.data) return setTestMsg(r.ok ? 'Nothing was queued.' : r.message);
      setTestMsg('Queued. Waiting for the mail server’s answer…');
      for (let i = 0; i < 15; i++) {
        await new Promise((res) => setTimeout(res, 2000));
        const s = await messageStatusAction(r.data.ids);
        if (s.ok && s.data) {
          setTestRows(s.data);
          if (s.data.every((m) => m.status !== 'queued')) {
            setTestMsg(null);
            return;
          }
        }
      }
      setTestMsg('Still waiting to send. The mail queue retries; check Analytics & logs for the result.');
    });
  const findPeople = (q: string) => {
    setPersonQ(q);
    if (q.length >= 2) void peopleAction(q).then((r) => r.ok && r.data && setPeople(r.data));
  };

  const sel = selected !== null ? body.blocks[selected] : undefined;
  const live = t.status === 'active';
  return (
    <div className="space-y-4">
      {/* Status and actions */}
      <Card>
        <CardBody className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <DesignSwatch design={body.design} />
            <Badge tone={live ? 'success' : t.status === 'pending_approval' ? 'info' : t.status === 'rejected' ? 'danger' : 'neutral'} data-testid="tpl-status">
              {t.isSystem
                ? t.scope === 'console'
                  ? 'SAMPLEDGE default'
                  : 'Built-in'
                : live
                  ? 'Live'
                  : t.status === 'pending_approval'
                    ? 'Waiting for approval'
                    : t.status === 'rejected'
                      ? 'Sent back'
                      : t.status === 'inactive'
                        ? 'Off'
                        : 'Draft'}
            </Badge>
            {!t.isSystem && (
              <span className="text-fg-muted">
                Version {t.version}
                {t.updatedBy ? ` · saved by ${t.updatedBy}` : ''}
              </span>
            )}
            {t.pending && !t.pending.submitted && live && <Badge tone="warning">Unpublished changes</Badge>}
            {t.pending?.submitted && <Badge tone="info">Changes waiting for approval</Badge>}
            {dirty && <span className="text-xs text-warning">Not saved</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={undo} disabled={!past.length || !editable} aria-label="Undo">
              <Undo2 className="size-4" aria-hidden />
            </Button>
            <Button size="sm" variant="ghost" onClick={redo} disabled={!future.length || !editable} aria-label="Redo">
              <Redo2 className="size-4" aria-hidden />
            </Button>
            {(editable || t.isSystem) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setTestOpen(true);
                  setTestRows([]);
                  setTestMsg(null);
                }}
                disabled={t.isSystem}
                title={t.isSystem ? 'Customise first' : undefined}
                data-testid="tpl-test"
              >
                <Send className="size-3.5" aria-hidden /> Test send
              </Button>
            )}
            {t.isSystem && access.capabilities.includes('create') && (
              <Button size="sm" onClick={customise} loading={pending} data-testid="tpl-customise">
                Customise
              </Button>
            )}
            {!t.isSystem && access.capabilities.includes('duplicate') && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  simple(
                    () => duplicateTemplateAction(t.id),
                    (d) => router.push(`/email-studio/templates/${encodeURIComponent((d as StudioTemplateDetail).id)}`),
                  )
                }
              >
                <Copy className="size-3.5" aria-hidden /> Duplicate
              </Button>
            )}
            {t.canActivate && !t.isSystem && t.status !== 'draft' && (
              <Button size="sm" variant="ghost" onClick={() => simple(() => templateStatusAction(t.id, live ? 'inactive' : 'active'))}>
                {live ? 'Switch off' : 'Switch on'}
              </Button>
            )}
            {t.canDelete && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  simple(
                    () => retryDelete(() => deleteTemplateAction(t.id), 'this template'),
                    () => router.push('/email-studio'),
                  )
                }
                data-testid="tpl-delete"
              >
                <Trash2 className="size-3.5" aria-hidden /> {t.eventKey ? 'Delete (back to default)' : 'Delete'}
              </Button>
            )}
            {editable && (
              <Button size="sm" variant="secondary" onClick={() => save('draft')} loading={pending} data-testid="tpl-draft">
                Save draft
              </Button>
            )}
            {editable && t.canActivate && (
              <Button size="sm" onClick={() => save('activate')} loading={pending} data-testid="tpl-activate">
                {t.needsApproval ? 'Send for approval' : 'Save and activate'}
              </Button>
            )}
          </div>
        </CardBody>
      </Card>
      {t.approvalNote && (
        <Alert tone={t.status === 'rejected' ? 'warning' : 'info'} title={t.status === 'rejected' ? 'Sent back by the Super Workspace' : 'Note from the Super Workspace'}>
          {t.approvalNote}
        </Alert>
      )}
      {!editable && !t.isSystem && <Alert tone="info">You can look at this template but not change it.</Alert>}
      {t.isSystem && (
        <Alert tone="info">
          {access.capabilities.includes('create')
            ? 'This is the default design. Customise it to make your own version: the default stays as it is.'
            : 'This is the design in use. Your Super Workspace has not given you templates to change.'}
        </Alert>
      )}
      <NoteLine note={note} />

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Editing */}
        <div className="space-y-4">
          <Card>
            <CardBody className="grid gap-3 sm:grid-cols-2">
              <Field label="Template name">{(p) => <Input {...p} disabled={!editable} value={body.name} onChange={(e) => change({ ...body, name: e.target.value })} data-testid="tpl-name" />}</Field>
              <Field label="Design">
                {(p) => (
                  <Select {...p} disabled={!editable} value={body.design} onChange={(e) => change({ ...body, design: e.target.value as Body['design'] })} data-testid="tpl-design">
                    {STUDIO_DESIGN_LIST.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Subject" className="sm:col-span-2">
                {(p) => (
                  <Input
                    {...p}
                    disabled={!editable}
                    value={body.subject}
                    onFocus={track((v) => change((b) => ({ ...b, subject: v })))}
                    onChange={(e) => change({ ...body, subject: e.target.value })}
                    data-testid="tpl-subject"
                  />
                )}
              </Field>
              <Field label="Preview text" hint="The line inboxes show after the subject" className="sm:col-span-2">
                {(p) => (
                  <Input
                    {...p}
                    disabled={!editable}
                    value={body.preheader}
                    onFocus={track((v) => change((b) => ({ ...b, preheader: v })))}
                    onChange={(e) => change({ ...body, preheader: e.target.value })}
                  />
                )}
              </Field>
              <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
                <LabeledSwitch checked={body.useBrandColours} disabled={!editable} onChange={(v) => change({ ...body, useBrandColours: v })} label="Use my brand colours" />
                {t.canHtml && editable && (
                  <span className="flex gap-1 rounded-lg bg-bg-subtle p-1 text-xs">
                    <button type="button" className={`rounded px-2 py-1 ${mode === 'blocks' ? 'bg-surface shadow-card' : ''}`} onClick={() => setMode('blocks')}>
                      Blocks
                    </button>
                    <button
                      type="button"
                      className={`flex items-center gap-1 rounded px-2 py-1 ${mode === 'html' ? 'bg-surface shadow-card' : ''}`}
                      onClick={() => {
                        setMode('html');
                        if (!body.html && preview) change({ ...body, html: preview.html });
                      }}
                      data-testid="tpl-html-mode"
                    >
                      <Code2 className="size-3" aria-hidden /> HTML
                    </button>
                  </span>
                )}
                {t.eventKey && editable && (
                  <Button size="sm" variant="ghost" onClick={resetToDefault}>
                    <RotateCcw className="size-3.5" aria-hidden /> Default design
                  </Button>
                )}
              </div>
            </CardBody>
          </Card>

          {mode === 'html' ? (
            <Card>
              <CardHeader
                title="HTML source"
                description="Your own HTML replaces the blocks. Variables like {{employee_name}} work. Scripts and forms are removed by mail apps; keep to tables and inline styles."
              />
              <CardBody>
                <Textarea
                  rows={24}
                  className="font-mono text-xs"
                  disabled={!editable}
                  value={body.html ?? ''}
                  onFocus={track((v) => change((b) => ({ ...b, html: v })))}
                  onChange={(e) => change({ ...body, html: e.target.value })}
                  data-testid="tpl-html"
                />
              </CardBody>
            </Card>
          ) : (
            <div className={`grid gap-4 ${editable ? 'lg:grid-cols-[11rem_minmax(0,1fr)]' : ''}`}>
              {editable && (
                <Card className="h-fit">
                  <CardBody className="space-y-1 p-2">
                    <p className="px-1 text-xs font-medium text-fg-muted">Drag or click to add</p>
                    {STUDIO_BLOCK_TYPES.map((type) => (
                      <button
                        key={type}
                        type="button"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', `new:${type}`)}
                        onClick={() => insertAt(type, selected !== null ? selected + 1 : body.blocks.length)}
                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs hover:bg-bg-subtle"
                        title={STUDIO_BLOCK_LABEL[type].hint}
                        data-testid={`palette-${type}`}
                      >
                        <Plus className="size-3 text-fg-subtle" aria-hidden /> {STUDIO_BLOCK_LABEL[type].name}
                      </button>
                    ))}
                  </CardBody>
                </Card>
              )}
              <div className="space-y-3">
                <ol
                  className="space-y-1.5"
                  data-testid="tpl-blocks"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const d = e.dataTransfer.getData('text/plain');
                    if (d.startsWith('new:')) insertAt(d.slice(4) as StudioBlockType, body.blocks.length);
                  }}
                >
                  {body.blocks.map((b, i) => (
                    <li
                      key={i}
                      draggable={editable}
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', `move:${i}`)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.stopPropagation();
                        const d = e.dataTransfer.getData('text/plain');
                        if (d.startsWith('move:')) move(Number(d.slice(5)), i);
                        else if (d.startsWith('new:')) insertAt(d.slice(4) as StudioBlockType, i);
                      }}
                      className={`flex items-center gap-2 rounded-lg border px-2 py-2 text-sm ${selected === i ? 'border-accent bg-accent-subtle/40' : 'border-border bg-surface'} ${b.hidden ? 'opacity-60' : ''}`}
                      data-testid="tpl-block"
                      data-type={b.type}
                    >
                      {editable && <GripVertical className="size-4 shrink-0 cursor-grab text-fg-subtle" aria-hidden />}
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelected(i)}>
                        <span className="block text-xs font-medium">{STUDIO_BLOCK_LABEL[b.type].name}{b.hidden ? <span className="ml-1 font-normal text-fg-subtle">(hidden)</span> : null}</span>
                        <span className="block truncate text-xs text-fg-muted">{blockSummary(b)}</span>
                      </button>
                      {editable && (
                        <span className="flex shrink-0">
                          {/* Issue #199: hide a section from the email without deleting it. */}
                          <Button size="sm" variant="ghost" onClick={() => change((x) => ({ ...x, blocks: x.blocks.map((y, j) => (j === i ? { ...y, hidden: !y.hidden || undefined } : y)) }))}
                            aria-label={b.hidden ? 'Show in the email' : 'Hide from the email'} aria-pressed={!!b.hidden} title={b.hidden ? 'Hidden: not in the email' : 'Shown in the email'} data-testid="tpl-block-hide">
                            {b.hidden ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label="Move up">
                            <ArrowUp className="size-3.5" aria-hidden />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => move(i, i + 1)} disabled={i === body.blocks.length - 1} aria-label="Move down">
                            <ArrowDown className="size-3.5" aria-hidden />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              change((x) => ({ ...x, blocks: [...x.blocks.slice(0, i + 1), structuredClone(b), ...x.blocks.slice(i + 1)] }));
                            }}
                            aria-label="Duplicate block"
                          >
                            <Copy className="size-3.5" aria-hidden />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              change((x) => ({ ...x, blocks: x.blocks.filter((_, j) => j !== i) }));
                              setSelected(null);
                            }}
                            aria-label="Delete block"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </Button>
                        </span>
                      )}
                    </li>
                  ))}
                  {!body.blocks.length && <li className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-fg-muted">Drag blocks here</li>}
                </ol>
                {sel && selected !== null && editable && <Inspector block={sel} onChange={(p) => setBlock(selected, p)} track={track} images={images} />}
              </div>
            </div>
          )}

          {editable && (
            <Card>
              <CardHeader title="Variables" description="Click into a field, then pick a variable. Each has a fallback when SampCrew has no value." />
              <CardBody className="max-h-72 space-y-3 overflow-y-auto">
                {STUDIO_VARIABLE_GROUPS.map((g) => (
                  <div key={g}>
                    <p className="mb-1 text-xs font-medium text-fg-muted">{STUDIO_VARIABLE_GROUP_LABEL[g]}</p>
                    <div className="flex flex-wrap gap-1">
                      {STUDIO_VARIABLES.filter((v) => v.group === g).map((v) => (
                        <button
                          key={v.key}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => insertVar(v.key)}
                          className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[0.6875rem] hover:border-accent hover:text-accent"
                          title={`${v.description}. Example: ${v.sample}${v.fallback ? `. When missing: ${v.fallback}` : ''}`}
                          data-testid={`var-${v.key}`}
                        >{`{{${v.key}}}`}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {t.versions.length > 0 && (
            <Card>
              <CardHeader title="Version history" />
              <CardBody>
                <ul className="space-y-1 text-sm">
                  {t.versions.map((v) => (
                    <li key={v.version} className="flex items-center justify-between gap-2">
                      <span>
                        <History className="mr-1 inline size-3.5 text-fg-subtle" aria-hidden />
                        Version {v.version} · {new Date(v.at).toLocaleString()}
                        {v.by ? ` · ${v.by}` : ''}
                        {v.note ? ` · ${v.note}` : ''}
                      </span>
                      {editable && v.version !== t.version && (
                        <Button size="sm" variant="ghost" onClick={() => simple(() => restoreVersionAction(t.id, v.version))}>
                          Restore
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </div>

        {/* Preview */}
        <div className="2xl:sticky 2xl:top-4 2xl:h-fit">
          <Card>
            <CardBody className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex gap-1 rounded-lg bg-bg-subtle p-1 text-xs">
                  <button
                    type="button"
                    className={`flex items-center gap-1 rounded px-2 py-1 ${device === 'desktop' ? 'bg-surface shadow-card' : ''}`}
                    onClick={() => setDevice('desktop')}
                    data-testid="preview-desktop"
                  >
                    <Monitor className="size-3.5" aria-hidden /> Desktop
                  </button>
                  <button
                    type="button"
                    className={`flex items-center gap-1 rounded px-2 py-1 ${device === 'mobile' ? 'bg-surface shadow-card' : ''}`}
                    onClick={() => setDevice('mobile')}
                    data-testid="preview-mobile"
                  >
                    <Smartphone className="size-3.5" aria-hidden /> Phone
                  </button>
                </span>
                <span className="flex items-center gap-2 text-xs">
                  Preview with
                  <Select
                    className="h-8 w-44 text-xs"
                    value={as.id ?? ''}
                    onChange={(e) => setAs(e.target.value ? { id: e.target.value, name: e.target.selectedOptions[0]?.text ?? '' } : { id: null, name: 'Sample data' })}
                    aria-label="Preview with"
                  >
                    <option value="">Sample data</option>
                    {people.map((p) => (
                      <option key={p.membershipId} value={p.membershipId}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                  {access.level === 'super' && (
                    <Input className="h-8 w-32 text-xs" placeholder="Find a person" value={personQ} onChange={(e) => findPeople(e.target.value)} aria-label="Find a person to preview as" />
                  )}
                </span>
              </div>
              {preview && (
                <>
                  <p className="truncate text-sm">
                    <span className="text-fg-muted">Subject:</span>{' '}
                    <span className="font-medium" data-testid="preview-subject">
                      {preview.subject}
                    </span>
                  </p>
                  {preview.unknown.length > 0 && <p className="text-xs text-danger">Unknown variables: {preview.unknown.map((u) => `{{${u}}}`).join(', ')}. They will be refused on save.</p>}
                </>
              )}
              <div className="flex justify-center rounded-xl bg-bg-subtle p-3">
                <iframe
                  title="Email preview"
                  srcDoc={preview?.html ?? ''}
                  sandbox=""
                  className="h-[52rem] rounded-lg border border-border bg-white transition-all"
                  style={{ width: device === 'mobile' ? 375 : '100%', maxWidth: 680 }}
                  data-testid="tpl-preview"
                />
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      <Dialog
        open={testOpen}
        onClose={() => setTestOpen(false)}
        title="Send a test"
        description="Goes through your company’s real mail route with sample data, marked [Test]. You see what the mail server answered."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTestOpen(false)}>
              Close
            </Button>
            <Button onClick={sendTest} loading={pending} disabled={!testTo.trim()} data-testid="tpl-test-send">
              Send
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Send to" hint="Up to 5 addresses, separated by commas">
            {(p) => <Input {...p} value={testTo} onChange={(e) => setTestTo(e.target.value)} data-testid="tpl-test-to" />}
          </Field>
          {testMsg && (
            <p className="text-sm text-fg-muted" role="status">
              {testMsg}
            </p>
          )}
          <DeliveryList rows={testRows} />
        </div>
      </Dialog>
    </div>
  );
}

type Track = (apply: (v: string) => void) => (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;

function Inspector({ block: b, onChange, track, images }: { block: StudioBlock; onChange: (p: Partial<StudioBlock>) => void; track: Track; images: { id: string; url: string; name: string }[] }) {
  const align = (value: string, set: (v: 'left' | 'center' | 'right') => void) => (
    <Field label="Align">
      {(p) => (
        <Select {...p} value={value} onChange={(e) => set(e.target.value as 'left')}>
          <option value="left">Left</option>
          <option value="center">Centre</option>
          <option value="right">Right</option>
        </Select>
      )}
    </Field>
  );
  const tones = (value: string) => (
    <Field label="Colour">
      {(p) => (
        <Select {...p} value={value} onChange={(e) => onChange({ tone: e.target.value } as never)}>
          <option value="success">Green</option>
          <option value="warning">Amber</option>
          <option value="danger">Red</option>
          <option value="info">Blue</option>
          <option value="neutral">Grey</option>
        </Select>
      )}
    </Field>
  );
  const imagePicker = (value: string | undefined, set: (v: string) => void) => (
    <Field label="Image" hint="Upload pictures under Branding & identity, or paste an https link">
      {() => (
        <>
          <div className="space-y-2">
            {images.length > 0 && (
              <Select value={images.find((i) => i.url === value)?.url ?? ''} onChange={(e) => set(e.target.value)}>
                <option value="">Choose an uploaded picture</option>
                {images.map((i) => (
                  <option key={i.id} value={i.url}>
                    {i.name}
                  </option>
                ))}
              </Select>
            )}
            <Input value={value ?? ''} placeholder="https://" onChange={(e) => set(e.target.value)} />
          </div>
        </>
      )}
    </Field>
  );
  return (
    <Card data-testid="tpl-inspector">
      <CardHeader title={STUDIO_BLOCK_LABEL[b.type].name} description={STUDIO_BLOCK_LABEL[b.type].hint} />
      <CardBody className="grid gap-3 sm:grid-cols-2">
        {b.type === 'hero' && (
          <>
            <Field label="Illustration" className="sm:col-span-2">
              {() => (
                <>
                  <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-11">
                    <button
                      type="button"
                      onClick={() => onChange({ art: null } as never)}
                      className={`grid aspect-square place-items-center rounded-lg border text-[0.625rem] ${!b.art ? 'border-accent' : 'border-border'}`}
                    >
                      None
                    </button>
                    {STUDIO_ART.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onChange({ art: a, imageUrl: '' } as never)}
                        className={`aspect-square rounded-lg border p-0.5 ${b.art === a ? 'border-accent ring-2 ring-accent/30' : 'border-border'}`}
                        title={a}
                        data-testid={`art-${a}`}
                      >
                        {/* The same picture the email loads. */}
                        <img src={`/email-art/${a}.png`} alt={a} className="size-full object-contain" />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </Field>
            {imagePicker(b.imageUrl, (v) => onChange({ imageUrl: v } as never))}
            <Field label="Title on the picture (optional)">
              {(p) => <Input {...p} value={b.title ?? ''} onFocus={track((v) => onChange({ title: v } as never))} onChange={(e) => onChange({ title: e.target.value } as never)} />}
            </Field>
          </>
        )}
        {b.type === 'heading' && (
          <>
            <Field label="Text" className="sm:col-span-2">
              {(p) => <Input {...p} value={b.text} onFocus={track((v) => onChange({ text: v } as never))} onChange={(e) => onChange({ text: e.target.value } as never)} data-testid="insp-text" />}
            </Field>
            <Field label="Size">
              {(p) => (
                <Select {...p} value={b.size} onChange={(e) => onChange({ size: e.target.value } as never)}>
                  <option value="l">Large</option>
                  <option value="m">Medium</option>
                  <option value="s">Small</option>
                </Select>
              )}
            </Field>
            {align(b.align, (v) => onChange({ align: v } as never))}
          </>
        )}
        {(b.type === 'text' || b.type === 'callout') && (
          <>
            <Field label="Text" className="sm:col-span-2">
              {(p) => (
                <Textarea {...p} rows={5} value={b.text} onFocus={track((v) => onChange({ text: v } as never))} onChange={(e) => onChange({ text: e.target.value } as never)} data-testid="insp-text" />
              )}
            </Field>
            {b.type === 'text' ? (
              <>
                <Field label="Font size">
                  {(p) => <Input {...p} type="number" min={11} max={24} value={b.size} onChange={(e) => onChange({ size: Math.min(24, Math.max(11, Number(e.target.value) || 15)) } as never)} />}
                </Field>
                {align(b.align, (v) => onChange({ align: v } as never))}
              </>
            ) : (
              tones(b.tone)
            )}
          </>
        )}
        {b.type === 'button' && (
          <>
            <Field label="Label">
              {(p) => <Input {...p} value={b.label} onFocus={track((v) => onChange({ label: v } as never))} onChange={(e) => onChange({ label: e.target.value } as never)} />}
            </Field>
            <Field label="Link" hint="https://… or {{action_url}}">
              {(p) => <Input {...p} value={b.url} onFocus={track((v) => onChange({ url: v } as never))} onChange={(e) => onChange({ url: e.target.value } as never)} />}
            </Field>
            <Field label="Colour (optional)">{(p) => <Input {...p} value={b.colour ?? ''} placeholder="#1F5FBF" onChange={(e) => onChange({ colour: e.target.value || undefined } as never)} />}</Field>
            {align(b.align, (v) => onChange({ align: v } as never))}
          </>
        )}
        {b.type === 'status' && (
          <>
            <Field label="Label">
              {(p) => <Input {...p} value={b.label} onFocus={track((v) => onChange({ label: v } as never))} onChange={(e) => onChange({ label: e.target.value } as never)} />}
            </Field>
            {tones(b.tone)}
          </>
        )}
        {b.type === 'progress' && (
          <>
            <Field label="Label">{(p) => <Input {...p} value={b.label} onChange={(e) => onChange({ label: e.target.value } as never)} />}</Field>
            <Field label="Value" hint="A number 0–100 or a variable">
              {(p) => <Input {...p} value={b.value} onFocus={track((v) => onChange({ value: v } as never))} onChange={(e) => onChange({ value: e.target.value } as never)} />}
            </Field>
          </>
        )}
        {b.type === 'info' && (
          <div className="space-y-2 sm:col-span-2">
            <Field label="Title (optional)">{(p) => <Input {...p} value={b.title ?? ''} onChange={(e) => onChange({ title: e.target.value } as never)} />}</Field>
            {b.rows.map((r, i) => (
              <div key={i} className="flex gap-2">
                <Input value={r.label} placeholder="Label" onChange={(e) => onChange({ rows: b.rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) } as never)} />
                <Input
                  value={r.value}
                  placeholder="Value"
                  onFocus={track((v) => onChange({ rows: b.rows.map((x, j) => (j === i ? { ...x, value: v } : x)) } as never))}
                  onChange={(e) => onChange({ rows: b.rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) } as never)}
                />
                <Button size="sm" variant="ghost" onClick={() => onChange({ rows: b.rows.filter((_, j) => j !== i) } as never)} aria-label="Remove row">
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="secondary" onClick={() => onChange({ rows: [...b.rows, { label: 'Label', value: '' }] } as never)}>
              <Plus className="size-3.5" aria-hidden /> Add row
            </Button>
          </div>
        )}
        {b.type === 'divider' && (
          <Field label="Style">
            {(p) => (
              <Select {...p} value={b.style} onChange={(e) => onChange({ style: e.target.value } as never)}>
                <option value="line">Line</option>
                <option value="dots">Dots</option>
                <option value="space">Space only</option>
              </Select>
            )}
          </Field>
        )}
        {b.type === 'spacer' && (
          <Field label="Height (pixels)">
            {(p) => <Input {...p} type="number" min={4} max={80} value={b.height} onChange={(e) => onChange({ height: Math.min(80, Math.max(4, Number(e.target.value) || 16)) } as never)} />}
          </Field>
        )}
        {b.type === 'image' && (
          <>
            {imagePicker(b.url, (v) => onChange({ url: v } as never))}
            <Field label="Description (for screen readers)">{(p) => <Input {...p} value={b.alt} onChange={(e) => onChange({ alt: e.target.value } as never)} />}</Field>
            <Field label="Width (pixels)">
              {(p) => <Input {...p} type="number" min={40} max={600} value={b.width} onChange={(e) => onChange({ width: Math.min(600, Math.max(40, Number(e.target.value) || 560)) } as never)} />}
            </Field>
            <Field label="Link (optional)">{(p) => <Input {...p} value={b.link ?? ''} onChange={(e) => onChange({ link: e.target.value } as never)} />}</Field>
            {align(b.align, (v) => onChange({ align: v } as never))}
          </>
        )}
        {b.type === 'columns' && (
          <div className="space-y-2 sm:col-span-2">
            {b.columns.map((c, i) => (
              <div key={i} className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-2">
                <Input value={c.title} placeholder="Title" onChange={(e) => onChange({ columns: b.columns.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) } as never)} />
                <Input
                  value={c.imageUrl ?? ''}
                  placeholder="Image link (optional)"
                  onChange={(e) => onChange({ columns: b.columns.map((x, j) => (j === i ? { ...x, imageUrl: e.target.value } : x)) } as never)}
                />
                <Textarea
                  rows={2}
                  className="sm:col-span-2"
                  value={c.text}
                  onFocus={track((v) => onChange({ columns: b.columns.map((x, j) => (j === i ? { ...x, text: v } : x)) } as never))}
                  onChange={(e) => onChange({ columns: b.columns.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) } as never)}
                />
              </div>
            ))}
            <div className="flex gap-2">
              {b.columns.length < 3 && (
                <Button size="sm" variant="secondary" onClick={() => onChange({ columns: [...b.columns, { title: 'Another', text: '' }] } as never)}>
                  Add column
                </Button>
              )}
              {b.columns.length > 2 && (
                <Button size="sm" variant="ghost" onClick={() => onChange({ columns: b.columns.slice(0, -1) } as never)}>
                  Remove last column
                </Button>
              )}
            </div>
          </div>
        )}
        {(b.type === 'message' || b.type === 'signature' || b.type === 'social') && <p className="text-sm text-fg-muted sm:col-span-2">{STUDIO_BLOCK_LABEL[b.type].hint}. Nothing to set here.</p>}
      </CardBody>
    </Card>
  );
}
