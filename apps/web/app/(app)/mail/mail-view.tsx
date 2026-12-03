'use client';
import type { MailboxSummary, MailDraftView, MailFolderView, MailMessageSummary, MailMessageView, MailPermission } from '@crew/contracts';
import { Alert, Badge, Button, Dialog, Field, Input, Select, Textarea, cn } from '@crew/ui';
import { Archive, Eye, FolderPlus, Forward, Inbox, Lock, Mail, MailOpen, Paperclip, PenSquare, RefreshCw, Reply, ReplyAll, Search, Send, Star, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import Link from '@/components/app-link';
import {
  createFolderAction, discardDraftAction, listDraftsAction, listMessagesAction, moveAction, openMessageAction, openThreadAction, saveDraftAction, sendMailAction, setFlagsAction, syncMailboxAction, trashAction,
} from './actions';

type Mode = 'new' | 'reply' | 'reply_all' | 'forward';
const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const who = (a: { name: string; address: string } | null | undefined) => (a ? a.name || a.address : '');
const folderLabel = (f: MailFolderView) => (f.path === 'INBOX' ? 'Inbox' : f.name);

function Compose({ box, mode, original, draft, onClose }: { box: MailboxSummary; mode: Mode; original: MailMessageView | null; draft: MailDraftView | null; onClose: (sent: boolean) => void }) {
  const can = (p: MailPermission) => box.permissions.includes(p);
  const [to, setTo] = useState(draft?.to.join(', ') ?? (mode === 'forward' || !original ? '' : ''));
  const [cc, setCc] = useState(draft?.cc.join(', ') ?? '');
  const [bcc, setBcc] = useState(draft?.bcc.join(', ') ?? '');
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [text, setText] = useState(draft?.text ?? '');
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const list = (s: string) => s.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  const payload = () => ({ mode, ...(original ? { messageId: original.id } : {}), to: list(to), cc: list(cc), bcc: list(bcc), subject, text });
  const send = () => start(async () => {
    setMsg(null);
    const r = await sendMailAction(box.id, { ...payload(), ...(draftId ? { draftId } : {}) });
    if (!r.ok) return setMsg({ ok: false, text: r.fieldErrors?.to ?? r.message });
    onClose(true);
  });
  const saveDraft = () => start(async () => {
    const r = await saveDraftAction(box.id, draftId, payload());
    if (r.ok && r.data) setDraftId(r.data.id);
    setMsg(r.ok ? { ok: true, text: 'Draft saved.' } : { ok: false, text: r.message });
  });
  const canDraft = draftId ? can('edit_drafts') : can('compose');
  const title = mode === 'new' ? 'New email' : mode === 'forward' ? `Forward: ${original?.subject ?? ''}` : `Reply${mode === 'reply_all' ? ' all' : ''}: ${original?.subject ?? ''}`;
  return (
    <Dialog open onClose={() => onClose(false)} title={title} description={`From ${box.displayName ? `${box.displayName} <${box.email}>` : box.email}`} size="lg">
      <div className="space-y-3" data-testid="mail-compose">
        <Field label="To" hint={mode === 'reply' || mode === 'reply_all' ? 'Leave empty to reply to the sender.' : 'Separate addresses with commas.'}>{(p) => <Input {...p} value={to} onChange={(e) => setTo(e.target.value)} data-testid="compose-to" />}</Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cc">{(p) => <Input {...p} value={cc} onChange={(e) => setCc(e.target.value)} />}</Field>
          <Field label="Bcc">{(p) => <Input {...p} value={bcc} onChange={(e) => setBcc(e.target.value)} />}</Field>
        </div>
        {mode === 'new' && <Field label="Subject">{(p) => <Input {...p} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="compose-subject" />}</Field>}
        <Field label="Message">{(p) => <Textarea {...p} rows={10} value={text} onChange={(e) => setText(e.target.value)} data-testid="compose-text" />}</Field>
        {mode === 'forward' && <p className="text-xs text-fg-muted">The forwarded email&rsquo;s text is added below yours. Its attachments are not forwarded (download and attach them in your mail app).</p>}
        {msg && <Alert tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Alert>}
        <div className="flex items-center justify-between gap-2">
          <div>{canDraft && <Button variant="ghost" size="sm" onClick={saveDraft} disabled={busy}>Save draft</Button>}</div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onClose(false)}>Cancel</Button>
            <Button onClick={send} loading={busy} disabled={!box.canSend} data-testid="compose-send"><Send className="size-4" aria-hidden /> Send</Button>
          </div>
        </div>
        {!box.canSend && <p className="text-xs text-danger">This account cannot send right now (no active SMTP connection).</p>}
      </div>
    </Dialog>
  );
}

function Reader({ box, folders, message, thread, onAction }: { box: MailboxSummary; folders: MailFolderView[]; message: MailMessageView; thread: MailMessageView[]; onAction: (kind: 'reply' | 'reply_all' | 'forward' | 'deleted' | 'moved' | 'flagged', m?: MailMessageView) => void }) {
  const can = (p: MailPermission) => box.permissions.includes(p);
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [flagged, setFlagged] = useState(message.flagged);
  const msgs = thread.length ? thread : [message];
  return (
    <article className="flex h-full flex-col" data-testid="mail-reader">
      <header className="space-y-2 border-b border-border p-4">
        <h2 className="text-lg font-semibold">{message.subject || '(no subject)'}</h2>
        <div className="flex flex-wrap gap-1.5">
          {can('reply') && <Button size="sm" variant="secondary" onClick={() => onAction('reply', message)} data-testid="mail-reply"><Reply className="size-3.5" aria-hidden /> Reply</Button>}
          {can('reply_all') && <Button size="sm" variant="secondary" onClick={() => onAction('reply_all', message)} data-testid="mail-reply-all"><ReplyAll className="size-3.5" aria-hidden /> Reply all</Button>}
          {can('forward') && <Button size="sm" variant="secondary" onClick={() => onAction('forward', message)} data-testid="mail-forward"><Forward className="size-3.5" aria-hidden /> Forward</Button>}
          {!box.readOnly && <Button size="sm" variant="ghost" aria-pressed={flagged} onClick={() => start(async () => { const r = await setFlagsAction(box.id, message.id, { flagged: !flagged }); if (r.ok) setFlagged(!flagged); else setErr(r.message); })}><Star className={cn('size-3.5', flagged && 'fill-current text-warning')} aria-hidden /> {flagged ? 'Flagged' : 'Flag'}</Button>}
          {!box.readOnly && <Button size="sm" variant="ghost" onClick={() => start(async () => { const r = await setFlagsAction(box.id, message.id, { seen: false }); if (r.ok) onAction('flagged'); else setErr(r.message); })}><Mail className="size-3.5" aria-hidden /> Mark unread</Button>}
          {can('manage_folders') && (
            <Select className="h-8 w-40 text-xs" aria-label="Move to folder" value="" onChange={(e) => { const f = e.target.value; if (f) start(async () => { const r = await moveAction(box.id, message.id, f); if (r.ok) onAction('moved'); else setErr(r.message); }); }}>
              <option value="">Move to…</option>
              {folders.filter((f) => f.path !== message.folder).map((f) => <option key={f.path} value={f.path}>{folderLabel(f)}</option>)}
            </Select>
          )}
          {can('delete') && <Button size="sm" variant="ghost" loading={busy} onClick={() => start(async () => { const r = await trashAction(box.id, message.id); if (r.ok) onAction('deleted'); else setErr(r.message); })} data-testid="mail-delete"><Trash2 className="size-3.5" aria-hidden /> Delete</Button>}
        </div>
        {box.readOnly && <p className="text-xs text-fg-muted"><Lock className="mr-1 inline size-3" aria-hidden />Read-Only Email Access: you can read, not reply, send, move or delete.</p>}
        {err && <Alert tone="danger">{err}</Alert>}
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {msgs.map((m) => (
          <section key={m.id} className={cn('rounded-xl border border-border', m.id === message.id && 'border-accent/40')} data-testid="mail-thread-message">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2 text-sm">
              <span><span className="font-medium">{who(m.from)}</span> <span className="text-fg-muted">&lt;{m.from?.address}&gt;</span></span>
              <span className="text-xs text-fg-muted">{new Date(m.date).toLocaleString()}</span>
            </div>
            <div className="px-4 py-1 text-xs text-fg-muted">To {m.to.map(who).join(', ')}{m.cc.length ? ` · Cc ${m.cc.map(who).join(', ')}` : ''}{m.sentBy ? ` · sent from SampCrew by ${m.sentBy}` : ''}</div>
            {m.direction === 'out' && can('view_tracking') && m.delivery && (
              <div className="px-4 text-xs"><Badge tone={m.delivery === 'sent' ? 'success' : m.delivery === 'failed' ? 'danger' : 'neutral'}>{m.delivery === 'queued' ? 'Sending' : m.delivery === 'sent' ? 'Delivered to the mail server' : 'Not sent'}</Badge>{m.deliveryError && <span className="ml-2 text-danger">{m.deliveryError}</span>} <span className="text-fg-subtle">(read receipts and opens are not tracked)</span></div>
            )}
            <div className="px-4 py-3">
              {m.html ? (
                <iframe title={`Email: ${m.subject}`} sandbox="" srcDoc={m.html} className="h-80 w-full rounded-lg border border-border bg-white" />
              ) : (
                <pre className="whitespace-pre-wrap break-words font-sans text-sm" data-testid="mail-body">{m.text}</pre>
              )}
            </div>
            {m.attachments.length > 0 && (
              <ul className="flex flex-wrap gap-2 border-t border-border px-4 py-2">
                {m.attachments.map((a) => (
                  <li key={a.index}>
                    {can('download_attachments')
                      ? <a href={`/mail-files/${box.id}/${m.id}/${a.index}`} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-bg-subtle" data-testid="mail-attachment"><Paperclip className="size-3.5" aria-hidden /> {a.filename} <span className="text-fg-subtle">{Math.max(1, Math.round(a.size / 1024))} KB</span></a>
                      : <span className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs text-fg-muted" title="Your access does not include downloading attachments"><Lock className="size-3" aria-hidden /> {a.filename}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </article>
  );
}

export function MailView({ boxes, box, folders, folder, initial, q, unread }: { boxes: MailboxSummary[]; box: MailboxSummary; folders: MailFolderView[]; folder: string; initial: { messages: MailMessageSummary[]; next: string | null; refused?: boolean }; q: string; unread: boolean }) {
  const router = useRouter();
  const can = (p: MailPermission) => box.permissions.includes(p);
  const [messages, setMessages] = useState(initial.messages);
  const [next, setNext] = useState(initial.next);
  const [open, setOpen] = useState<{ message: MailMessageView; thread: MailMessageView[] } | null>(null);
  const [compose, setCompose] = useState<{ mode: Mode; original: MailMessageView | null; draft: MailDraftView | null } | null>(null);
  const [drafts, setDrafts] = useState<MailDraftView[] | null>(null);
  const [search, setSearch] = useState(q);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [busy, start] = useTransition();
  const href = (p: Record<string, string | undefined>) => {
    const sp = new URLSearchParams(Object.entries({ account: box.id, folder, ...(q ? { q } : {}), ...(unread ? { unread: 'true' } : {}), ...p }).filter(([, v]) => v) as [string, string][]);
    return `/mail?${sp.toString()}`;
  };
  const openOne = (m: MailMessageSummary) => start(async () => {
    setNote(null);
    const r = await openMessageAction(box.id, m.id);
    if (!r.ok || !r.data) return setNote({ ok: false, text: r.ok ? 'Could not open it.' : r.message });
    const t = m.threadCount > 1 ? await openThreadAction(box.id, m.threadKey) : null;
    setOpen({ message: r.data, thread: t?.ok && t.data ? t.data.messages : [] });
    setMessages((xs) => xs.map((x) => (x.id === m.id ? { ...x, seen: box.readOnly ? x.seen : true } : x)));
  });
  const more = () => start(async () => {
    if (!next) return;
    const r = await listMessagesAction(box.id, folder, q, unread, next);
    if (r.ok && r.data) {
      setMessages((xs) => [...xs, ...r.data!.messages]);
      setNext(r.data.next);
    }
  });
  const showDrafts = () => start(async () => {
    const r = await listDraftsAction(box.id);
    if (r.ok) setDrafts(r.data ?? []);
    else setNote({ ok: false, text: r.message });
  });
  return (
    <div className="grid min-h-[70vh] gap-4 lg:grid-cols-[15rem_22rem_1fr]" data-testid="mail" data-account={box.email} data-readonly={String(box.readOnly)}>
      <aside className="space-y-4">
        <Select value={box.id} onChange={(e) => router.push(`/mail?account=${e.target.value}`)} aria-label="Email account" data-testid="mail-account">
          {boxes.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.email}){b.unread ? ` · ${b.unread}` : ''}</option>)}
        </Select>
        <div className="flex flex-wrap gap-1">
          {box.readOnly && <Badge tone="warning"><Lock className="size-3" aria-hidden /> Read-only</Badge>}
          {box.via === 'super' && <Badge tone="accent"><Eye className="size-3" aria-hidden /> Super Workspace view</Badge>}
          {box.isDefaultSender && <Badge tone="info">Your emails go out from here</Badge>}
        </div>
        {(can('send') || can('compose')) && <Button className="w-full" onClick={() => setCompose({ mode: 'new', original: null, draft: null })} disabled={!can('send') && !can('compose')} data-testid="mail-new"><PenSquare className="size-4" aria-hidden /> New email</Button>}
        <nav aria-label="Folders">
          <ul className="space-y-0.5">
            {folders.map((f) => {
              const allowed = f.specialUse === '\\Sent' || f.path === 'Sent' ? can('view_sent') : can('view_inbox');
              return (
                <li key={f.path}>
                  {allowed ? (
                    <Link href={href({ folder: f.path, q: undefined, unread: undefined })} className={cn('flex items-center justify-between rounded-lg px-3 py-1.5 text-sm', f.path === folder ? 'bg-accent-subtle font-medium text-accent' : 'hover:bg-bg-subtle')} data-testid="mail-folder" data-path={f.path}>
                      <span className="inline-flex items-center gap-2">{f.path === 'INBOX' ? <Inbox className="size-4" aria-hidden /> : f.specialUse === '\\Sent' ? <Send className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}{folderLabel(f)}</span>
                      {f.unread > 0 && <span className="text-xs font-semibold">{f.unread}</span>}
                    </Link>
                  ) : <span className="flex items-center gap-2 px-3 py-1.5 text-sm text-fg-subtle" title="Not included in your access"><Lock className="size-3.5" aria-hidden />{folderLabel(f)}</span>}
                </li>
              );
            })}
            {(can('compose') || can('edit_drafts')) && <li><button type="button" onClick={showDrafts} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm hover:bg-bg-subtle" data-testid="mail-drafts"><PenSquare className="size-4" aria-hidden /> Drafts</button></li>}
          </ul>
        </nav>
        {can('manage_folders') && (
          <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (newFolder.trim()) start(async () => { const r = await createFolderAction(box.id, newFolder.trim()); setNote(r.ok ? { ok: true, text: 'Folder created.' } : { ok: false, text: r.message }); if (r.ok) { setNewFolder(''); router.refresh(); } }); }}>
            <Input className="h-8 text-xs" placeholder="New folder" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} aria-label="New folder name" />
            <Button size="sm" variant="ghost" type="submit" aria-label="Create folder"><FolderPlus className="size-4" aria-hidden /></Button>
          </form>
        )}
        <Button size="sm" variant="ghost" className="w-full" loading={busy} onClick={() => start(async () => { const r = await syncMailboxAction(box.id); setNote(r.ok ? { ok: Boolean(r.data?.ok), text: r.data?.message ?? 'Synced.' } : { ok: false, text: r.message }); router.refresh(); })} data-testid="mail-sync"><RefreshCw className="size-3.5" aria-hidden /> Check for new email</Button>
        <p className="text-xs text-fg-subtle">{box.syncProblem ? <span className="text-danger">{box.syncProblem}</span> : box.lastSyncAt ? `Last checked ${new Date(box.lastSyncAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : box.canReceive ? 'Not checked yet' : 'This account does not receive email in SampCrew'}</p>
      </aside>

      <section className="flex min-w-0 flex-col rounded-xl border border-border bg-bg-elevated">
        <form className="flex gap-1.5 border-b border-border p-2" onSubmit={(e) => { e.preventDefault(); router.push(href({ q: search || undefined })); }}>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-fg-subtle" aria-hidden />
            <Input className="pl-8" placeholder="Search this folder" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search this folder" />
          </div>
          <Link href={href({ unread: unread ? undefined : 'true' })} className={cn('inline-flex items-center rounded-lg border px-2.5 text-xs', unread ? 'border-accent bg-accent-subtle text-accent' : 'border-border')}>Unread</Link>
        </form>
        {drafts ? (
          <div className="flex-1 overflow-y-auto">
            <div className="flex items-center justify-between px-3 py-2 text-sm"><span className="font-medium">Drafts</span><button type="button" className="text-xs text-accent" onClick={() => setDrafts(null)}>Back to {folder === 'INBOX' ? 'Inbox' : folder}</button></div>
            {drafts.length === 0 ? <p className="px-3 text-sm text-fg-muted">No drafts.</p> : (
              <ul className="divide-y divide-border">
                {drafts.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <button type="button" className="min-w-0 flex-1 truncate text-left" onClick={() => setCompose({ mode: d.mode, original: null, draft: d })}>{d.subject || '(no subject)'} <span className="text-xs text-fg-muted">to {d.to.join(', ') || 'nobody yet'}</span></button>
                    <button type="button" className="text-xs text-fg-muted hover:text-danger" onClick={() => start(async () => { await discardDraftAction(box.id, d.id); setDrafts((x) => (x ?? []).filter((y) => y.id !== d.id)); })}>Discard</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : initial.refused ? (
          <p className="p-4 text-sm text-fg-muted">Your access to this account does not include this folder.</p>
        ) : messages.length === 0 ? (
          <p className="p-4 text-sm text-fg-muted" data-testid="mail-empty">No emails here{q ? ' match your search' : ''}.</p>
        ) : (
          <ul className="flex-1 divide-y divide-border overflow-y-auto" data-testid="mail-list">
            {messages.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => openOne(m)} className={cn('block w-full px-3 py-2.5 text-left hover:bg-bg-subtle', open?.message.id === m.id && 'bg-accent-subtle/60')} data-testid="mail-item" data-subject={m.subject} data-seen={String(m.seen)}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={cn('truncate text-sm', !m.seen && 'font-semibold')}>{m.direction === 'out' ? `To ${m.to.map(who).join(', ')}` : who(m.from)}</span>
                    <span className="shrink-0 text-xs text-fg-subtle">{when(m.date)}</span>
                  </div>
                  <div className={cn('truncate text-sm', !m.seen ? 'text-fg' : 'text-fg-muted')}>
                    {m.flagged && <Star className="mr-1 inline size-3 fill-current text-warning" aria-hidden />}{m.answered && <Reply className="mr-1 inline size-3 text-fg-subtle" aria-label="Answered" />}{m.subject || '(no subject)'}{m.threadCount > 1 && <span className="ml-1 text-xs text-fg-subtle">({m.threadCount})</span>}
                  </div>
                  <div className="flex items-center gap-1 truncate text-xs text-fg-subtle">{m.hasAttachments && <Paperclip className="size-3" aria-hidden />}{m.snippet}</div>
                </button>
              </li>
            ))}
            {next && <li className="p-2 text-center"><Button size="sm" variant="ghost" loading={busy} onClick={more}>Older emails</Button></li>}
          </ul>
        )}
      </section>

      <section className="min-w-0 rounded-xl border border-border bg-bg-elevated">
        {note && <div className="p-3"><Alert tone={note.ok ? 'success' : 'danger'}>{note.text}</Alert></div>}
        {open ? (
          <Reader
            box={box}
            folders={folders}
            message={open.message}
            thread={open.thread}
            onAction={(kind, m) => {
              if (kind === 'reply' || kind === 'reply_all' || kind === 'forward') setCompose({ mode: kind, original: m ?? open.message, draft: null });
              else {
                if (kind === 'deleted' || kind === 'moved') {
                  setMessages((xs) => xs.filter((x) => x.id !== open.message.id));
                  setOpen(null);
                  setNote({ ok: true, text: kind === 'deleted' ? 'Deleted.' : 'Moved.' });
                }
                router.refresh();
              }
            }}
          />
        ) : (
          <div className="grid h-full min-h-60 place-items-center p-6 text-center text-sm text-fg-muted"><span><MailOpen className="mx-auto mb-2 size-8 text-fg-subtle" aria-hidden />Choose an email to read it.</span></div>
        )}
      </section>

      {compose && (
        <Compose
          box={box}
          mode={compose.mode}
          original={compose.original}
          draft={compose.draft}
          onClose={(sent) => {
            setCompose(null);
            if (sent) {
              setNote({ ok: true, text: 'Sent. It is on its way.' });
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}
