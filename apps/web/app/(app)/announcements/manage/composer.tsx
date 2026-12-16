'use client';
import {
  ANNOUNCEMENT_CATEGORIES, ANNOUNCEMENT_CATEGORY_LABELS, ANNOUNCEMENT_PRIORITIES, ANNOUNCEMENT_THEME_SPECS, ANNOUNCEMENT_THEMES, EMPTY_AUDIENCE,
  type AnnouncementCategory, type AnnouncementPriority, type AnnouncementTemplate, type AnnouncementTheme, type AudienceInput,
} from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, Checkbox, Dialog, Field, Input, Select, Textarea, cn } from '@crew/ui';
import { BookmarkPlus, CalendarClock, Eye, ImagePlus, LayoutTemplate, Mail, Paperclip, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, useTransition } from 'react';
import { AudiencePicker, type AudienceOptions } from '@/components/audience-picker';
import { bannerStyle, PostArticle, PostBanner } from '@/components/announcements/post';
import { RichTextEditor } from '@/components/rich-text';
import { useReachGuard } from '@/components/feature-reach';
import type { LegalEntity, Location } from '@/lib/types';
import { saveAndPublishAnnouncementAction, saveAnnouncementAction, saveAnnouncementTemplateAction, uploadAnnouncementFileAction } from '../../helpdesk/actions';
import { ANN_PRIORITY_LABEL } from '../../helpdesk/labels';
import type { Announcement, AnnouncementFile } from '../../helpdesk/types';

/** The plain text of an older announcement, as rich text for the editor. */
const textToHtml = (t: string) => t.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('');
/** A local date-time input value ("2026-11-20T09:30") as an ISO time with the browser's offset. */
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);
const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const IMAGE_TYPES = /^image\/(png|jpeg|webp|gif)$/;
const GROUP_LABEL: Record<AnnouncementTemplate['group'], string> = { saved: 'Your templates', occasions: 'Festivals and occasions', company: 'Company and HR' };

export type ComposerTemplate = AnnouncementTemplate & { coverHref?: string | null };

/** Pick a theme for the banner: a swatch of each, with its motif. */
function ThemePicker({ value, onChange }: { value: AnnouncementTheme; onChange: (t: AnnouncementTheme) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Banner theme">
      {ANNOUNCEMENT_THEMES.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={value === t} title={ANNOUNCEMENT_THEME_SPECS[t].label} onClick={() => onChange(t)} data-testid={`theme-${t}`}
          className={cn('relative flex h-14 items-end overflow-hidden rounded-lg p-1.5 text-left text-[0.625rem] font-semibold leading-tight text-white ring-offset-2 ring-offset-surface transition', value === t ? 'ring-2 ring-accent' : 'opacity-85 hover:opacity-100')}
          style={bannerStyle(t)}>
          <span aria-hidden className="absolute right-1 top-0.5 text-lg">{ANNOUNCEMENT_THEME_SPECS[t].motif}</span>
          <span className="relative drop-shadow">{ANNOUNCEMENT_THEME_SPECS[t].label}</span>
        </button>
      ))}
    </div>
  );
}

/** The template gallery: the workspace's own templates, then the ready ones, each with its banner. */
function TemplateGallery({ open, onClose, templates, onUse }: { open: boolean; onClose: () => void; templates: ComposerTemplate[]; onUse: (t: ComposerTemplate) => void }) {
  const [q, setQ] = useState('');
  const shown = templates.filter((t) => !q || `${t.name} ${t.description} ${t.title}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={open} onClose={onClose} size="xl" title="Start from a template" description="Pick one, then change anything you like. Text in [square brackets] is for you to fill in.">
      <div className="grid gap-5" data-testid="template-gallery">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates (Diwali, holiday, town hall ...)" aria-label="Search templates" />
        {(['saved', 'occasions', 'company'] as const).map((g) => {
          const items = shown.filter((t) => t.group === g);
          if (!items.length) return null;
          return (
            <section key={g} className="grid gap-2">
              <h3 className="text-[0.8125rem] font-semibold text-fg-muted">{GROUP_LABEL[g]}</h3>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => onUse(t)} className="group w-full overflow-hidden rounded-xl border border-border bg-surface text-left transition hover:-translate-y-0.5 hover:border-accent hover:shadow-md" data-testid="use-template" data-template={t.id}>
                      <PostBanner post={{ theme: t.theme, title: t.title, cover: t.coverFileId && t.coverHref ? { id: t.coverFileId, name: '', type: 'image/png', size: 0, href: t.coverHref } : null }}>
                        <div className="relative px-3 pb-2 pt-8 text-sm font-bold leading-snug drop-shadow">{t.title}</div>
                      </PostBanner>
                      <div className="p-3">
                        <div className="text-[0.8125rem] font-semibold">{t.name}</div>
                        <div className="line-clamp-2 text-xs text-fg-muted">{t.description || t.summary}</div>
                        <div className="mt-2 text-xs font-medium text-accent group-hover:underline">Use this template →</div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {shown.length === 0 && <p className="text-sm text-fg-muted">No template matches.</p>}
      </div>
    </Dialog>
  );
}

/**
 * Writing an announcement as a full post (or a template for later ones): subject, summary, cover picture or themed
 * banner, a rich body that keeps a pasted template's look, pictures, attachments; who it is for, category, priority,
 * acknowledgement, pinning, expiry and emailing it too; then save a draft, publish now or schedule. A published one is
 * edited as a new version. In template mode only the content is kept (name and description instead of the audience).
 */
export function AnnouncementComposer({ a, options, knownNames, entities, locations, initialGroup, templates = [], mode = 'announcement', template }: {
  a: Announcement | null;
  /** A new announcement started from Communication > Groups goes to that group. */
  initialGroup?: string;
  options?: AudienceOptions;
  knownNames?: Record<string, string>;
  entities?: LegalEntity[];
  locations?: Location[];
  templates?: ComposerTemplate[];
  mode?: 'announcement' | 'template';
  /** The saved template being edited (template mode). */
  template?: ComposerTemplate | null;
}) {
  const router = useRouter();
  const isTemplate = mode === 'template';
  const published = a?.status === 'published';
  // Older announcements were addressed to one department; they open with that department chosen.
  const [audience, setAudience] = useState<AudienceInput>(a?.audience ?? (a && (a.departmentId || a.legalEntityId || a.locationId) ? { ...EMPTY_AUDIENCE, departmentIds: a.departmentId ? [a.departmentId] : [], all: !a.departmentId } : a ? { ...EMPTY_AUDIENCE, all: true } : initialGroup ? { ...EMPTY_AUDIENCE, groupIds: [initialGroup] } : EMPTY_AUDIENCE));
  const [name, setName] = useState(template?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [title, setTitle] = useState(a?.title ?? template?.title ?? '');
  const [summary, setSummary] = useState(a?.summary ?? template?.summary ?? '');
  const [html, setHtml] = useState(a ? (a.html ?? textToHtml(a.body)) : (template?.html ?? ''));
  const [category, setCategory] = useState<AnnouncementCategory>(a?.category ?? template?.category ?? 'general');
  const [priority, setPriority] = useState<AnnouncementPriority>(a?.priority ?? template?.priority ?? 'normal');
  const [theme, setTheme] = useState<AnnouncementTheme>(a?.theme ?? template?.theme ?? 'none');
  const [cover, setCover] = useState<AnnouncementFile | null>(a?.cover ?? (template?.coverFileId && template.coverHref ? { id: template.coverFileId, name: 'Cover', type: 'image/png', size: 0, href: template.coverHref } : null));
  const [entity, setEntity] = useState(a?.legalEntityId ?? '');
  const [location, setLocation] = useState(a?.locationId ?? '');
  const [files, setFiles] = useState<AnnouncementFile[]>(a?.files ?? []);
  const [requiresAck, setRequiresAck] = useState(a?.requiresAck ?? false);
  const [askAgain, setAskAgain] = useState(false);
  const [pinned, setPinned] = useState(a?.pinned ?? false);
  const [sendEmail, setSendEmail] = useState(a?.sendEmail ?? false);
  const [expiresOn, setExpiresOn] = useState(a?.expiresOn ?? '');
  const [later, setLater] = useState(a?.status === 'scheduled');
  const [publishAt, setPublishAt] = useState(toLocal(a?.publishAt ?? null));
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [gallery, setGallery] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saveTpl, setSaveTpl] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  // An older announcement keeps its plain text and addressing unless they are changed here (so pinning it, for
  // example, does not make a new version).
  const [touched, setTouched] = useState({ audience: false, html: false });
  const keepOld = { audience: !!a && !a.audience && !touched.audience, html: !!a && !a.html && !touched.html };
  const body = () => ({
    title: title.trim(), summary: summary.trim(), ...(keepOld.html ? { html: null, body: a!.body } : { html }),
    coverFileId: cover?.id ?? null, theme, sendEmail,
    audience: keepOld.audience ? null : audience, departmentId: keepOld.audience ? a!.departmentId : null,
    legalEntityId: entity || null, locationId: location || null, category, priority,
    fileIds: files.map((f) => f.id), requiresAck, pinned, expiresOn: expiresOn || null, askAgain,
  });
  const templateBody = (n: string, d: string) => ({ name: n.trim(), description: d.trim(), title: title.trim(), summary: summary.trim(), html, category, priority, theme, coverFileId: cover?.id ?? null });
  const done = (text: string, id: string) => {
    router.push(`/announcements/manage/${id}?saved=${encodeURIComponent(text)}`);
  };
  const fail = (r: { message: string; fieldErrors?: Record<string, string> }) => { setMsg({ tone: 'danger', text: r.message }); setFe(r.fieldErrors ?? {}); };
  const save = () => start(async () => {
    setMsg(null);
    setFe({});
    if (isTemplate) {
      const r = await saveAnnouncementTemplateAction(template?.id ?? null, templateBody(name, description));
      if (r.ok) router.push(`/announcements/manage/templates?saved=${encodeURIComponent(r.message ?? 'Template saved.')}`);
      else fail(r);
      return;
    }
    const r = await saveAnnouncementAction(a?.id ?? null, body());
    if (r.ok) { if (r.data) done(r.message ?? 'Saved.', r.data.id); }
    else fail(r);
  });
  const reach = useReachGuard('announcements.read', 'announcements:read');
  const publish = () => start(async () => {
    setMsg(null);
    setFe({});
    if (later && !publishAt) { setMsg({ tone: 'danger', text: 'Choose when to publish it.' }); return; }
    const r = await saveAndPublishAnnouncementAction(a?.id ?? null, body(), later ? toIso(publishAt) : null);
    if (r.ok) { if (r.data) done(r.message ?? 'Published.', r.data.id); return; }
    const saved = (r as { data?: { id: string } }).data;
    if (r.code === 'saved_not_published' && saved) done(r.message, saved.id);
    else fail(r);
  });
  const saveAsTemplate = (n: string) => start(async () => {
    const r = await saveAnnouncementTemplateAction(null, templateBody(n, ''));
    setSaveTpl(null);
    setMsg(r.ok ? { tone: 'success', text: `Saved as the template "${n.trim()}". It is under Start from a template next time.` } : { tone: 'danger', text: r.message });
  });
  const upload = async (file: File): Promise<AnnouncementFile | null> => {
    const form = new FormData();
    form.append('file', file);
    const r = await uploadAnnouncementFileAction(form);
    if (r.ok && r.data) return r.data;
    setMsg({ tone: 'danger', text: `${file.name}: ${r.message}` });
    return null;
  };
  const attach = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    setMsg(null);
    for (const file of Array.from(list).slice(0, 10 - files.length)) {
      const f = await upload(file);
      if (f) setFiles((cur) => [...cur, f]);
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const setCoverFile = async (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.test(file.type)) { setMsg({ tone: 'danger', text: 'The cover must be a PNG, JPEG, WebP or GIF picture.' }); return; }
    setUploading(true);
    const f = await upload(file);
    if (f) setCover(f);
    setUploading(false);
    if (coverRef.current) coverRef.current.value = '';
  };
  const applyTemplate = (t: ComposerTemplate) => {
    const hasContent = title.trim() || html.replace(/<[^>]+>/g, '').trim();
    if (hasContent && !confirm(`Replace what you have written with the "${t.name}" template?`)) return;
    setTitle(t.title);
    setSummary(t.summary);
    setHtml(t.html);
    setCategory(t.category);
    setPriority(t.priority);
    setTheme(t.theme);
    setCover(t.coverFileId && t.coverHref ? { id: t.coverFileId, name: 'Cover', type: 'image/png', size: 0, href: t.coverHref } : null);
    setTouched((x) => ({ ...x, html: true }));
    setEditorKey((k) => k + 1);
    setGallery(false);
    setMsg({ tone: 'info', text: `Started from "${t.name}". Fill in the parts in [square brackets], then choose who it is for.` });
  };
  const previewPost = useMemo(() => ({
    title: title.trim() || 'Your subject', summary: summary.trim(), theme, cover, categoryLabel: ANNOUNCEMENT_CATEGORY_LABELS[category], priority, html, body: '', files, pinned,
    publishedAt: new Date().toISOString(), publishedByName: null,
  }), [title, summary, theme, cover, category, priority, html, files, pinned]);
  const canSave = !!title.trim() && (!isTemplate || name.trim().length >= 2);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {reach.dialog}
      <div className="grid content-start gap-4">
        {templates.length > 0 && !published && (
          <button type="button" onClick={() => setGallery(true)} data-testid="open-templates"
            className="group flex items-center gap-3 overflow-hidden rounded-xl border border-border p-3 text-left text-white shadow-sm transition hover:shadow-md" style={bannerStyle('diwali')}>
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/20 backdrop-blur"><LayoutTemplate className="size-5" /></span>
            <span className="flex-1">
              <span className="block text-sm font-semibold">Start from a template</span>
              <span className="block text-xs text-white/85">Diwali, Holi, Christmas, holidays, town halls, welcomes and your own saved templates</span>
            </span>
            <Sparkles className="size-5 opacity-80 transition group-hover:rotate-12" aria-hidden />
          </button>
        )}
        <Card>
          <CardBody className="grid gap-4">
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            {published && <Alert tone="info">This announcement is published. Changing the subject, summary, cover, message, audience or files saves a new version that people see straight away. Pinning, expiry, category, priority and the banner theme change without a new version.</Alert>}
            {isTemplate && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Template name" required error={fe.name}>{(p) => <Input {...p} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Our Diwali wishes" />}</Field>
                <Field label="Description" hint="Optional: when to use it">{(p) => <Input {...p} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} />}</Field>
              </div>
            )}
            <Field label="Subject" required error={fe.title} hint={!isTemplate ? 'The headline of the post, and the email subject when it is also emailed' : undefined}>
              {(p) => <Input {...p} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className="text-base font-semibold" placeholder="Happy Diwali from all of us!" data-testid="announcement-subject" />}
            </Field>
            <Field label="Summary" hint="A line or two shown under the subject on the feed and in the email" error={fe.summary}>
              {(p) => <Textarea {...p} rows={2} value={summary} maxLength={300} onChange={(e) => setSummary(e.target.value)} placeholder="Office holidays, our celebration plan and a few safety tips." data-testid="announcement-summary" />}
            </Field>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.8125rem] font-medium">Message</span>
                <span className="text-xs text-fg-muted">Paste a template from Word, Outlook or a web page: its look is kept</span>
              </div>
              <RichTextEditor key={editorKey} variant="post" value={html} label="Message" placeholder="Write the announcement, or paste a template"
                onChange={(v) => { if (v !== html) { setHtml(v); setTouched((t) => ({ ...t, html: true })); } }}
                onUploadImage={async (file) => (await upload(file))?.href ?? null}
                onNotice={(text) => setMsg({ tone: 'info', text })} />
              {fe.body && <span className="text-xs text-danger">{fe.body}</span>}
              {fe.html && <span className="text-xs text-danger">{fe.html}</span>}
            </div>
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" loading={uploading} disabled={files.length >= 10 || isTemplate} onClick={() => fileRef.current?.click()}><Paperclip className="size-3.5" /> Attach files</Button>
                <span className="text-xs text-fg-muted">{isTemplate ? 'Attach files when you use the template' : 'PDF, pictures, Office files; up to 10 MB each, 10 files'}</span>
                <input ref={fileRef} type="file" multiple hidden data-testid="announcement-file-input" onChange={(e) => void attach(e.target.files)} />
              </div>
              {files.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label="Attachments">
                  {files.map((f) => <li key={f.id}><Badge>{f.name} <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((cur) => cur.filter((x) => x.id !== f.id))}><X className="size-3" /></button></Badge></li>)}
                </ul>
              )}
            </div>
          </CardBody>
        </Card>
      </div>
      <div className="grid content-start gap-4">
        <Card>
          <CardBody className="grid gap-3">
            <span className="text-[0.8125rem] font-semibold">Cover</span>
            <div className="overflow-hidden rounded-xl" data-testid="cover-preview">
              <PostBanner post={{ theme, cover, title }}>
                <div className="relative px-3 pb-2 pt-10 text-sm font-bold leading-snug drop-shadow">{title || 'Your subject'}</div>
              </PostBanner>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={uploading} onClick={() => coverRef.current?.click()} data-testid="cover-upload"><ImagePlus className="size-3.5" /> {cover ? 'Change picture' : 'Add a cover picture'}</Button>
              {cover && <Button size="sm" variant="ghost" onClick={() => setCover(null)}><Trash2 className="size-3.5" /> Remove picture</Button>}
              <input ref={coverRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden data-testid="cover-input" onChange={(e) => void setCoverFile(e.target.files?.[0])} />
            </div>
            <span className="text-xs text-fg-muted">{cover ? 'The theme colours show behind the subject on the picture.' : 'No picture? Pick a designed banner:'}</span>
            <ThemePicker value={theme} onChange={setTheme} />
          </CardBody>
        </Card>
        <Card>
          <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <Field label="Category">{(p) => <Select {...p} value={category} onChange={(e) => setCategory(e.target.value as AnnouncementCategory)}>{ANNOUNCEMENT_CATEGORIES.map((c) => <option key={c} value={c}>{ANNOUNCEMENT_CATEGORY_LABELS[c]}</option>)}</Select>}</Field>
            <Field label="Priority" hint="Urgent ones stand out in the feed and also go by email">{(p) => <Select {...p} value={priority} onChange={(e) => setPriority(e.target.value as AnnouncementPriority)}>{ANNOUNCEMENT_PRIORITIES.map((x) => <option key={x} value={x}>{ANN_PRIORITY_LABEL[x]}</option>)}</Select>}</Field>
          </CardBody>
        </Card>
        {!isTemplate && options && knownNames && (
          <Card>
            <CardBody className="grid gap-3">
              <span className="text-[0.8125rem] font-semibold">Who is it for?</span>
              <AudiencePicker value={audience} onChange={(v) => { setAudience(v); setTouched((t) => ({ ...t, audience: true })); }} options={options} knownNames={knownNames} />
              {((entities?.length ?? 0) > 1 || (locations?.length ?? 0) > 1) && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                  {(entities?.length ?? 0) > 1 && <Field label="Only in legal entity">{(p) => <Select {...p} value={entity} onChange={(e) => setEntity(e.target.value)}><option value="">Any</option>{entities!.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field>}
                  {(locations?.length ?? 0) > 1 && <Field label="Only at location">{(p) => <Select {...p} value={location} onChange={(e) => setLocation(e.target.value)}><option value="">Any</option>{locations!.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field>}
                </div>
              )}
            </CardBody>
          </Card>
        )}
        {!isTemplate && (
          <Card>
            <CardBody className="grid gap-3">
              <Checkbox label={<span className="inline-flex items-center gap-1.5"><Mail className="size-3.5" /> Also send it as an email</span>} description="Everyone in the audience gets it in their inbox too, with the banner, pictures and attachments. Delivery shows next to each name." checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} data-testid="announcement-send-email" />
              <Checkbox label="Ask people to acknowledge it" description="Each person confirms they have read it; you see who has and who has not." checked={requiresAck} onChange={(e) => setRequiresAck(e.target.checked)} />
              {published && a?.requiresAck && requiresAck && <Checkbox label="Ask everyone to acknowledge again" description="If you change the wording, earlier acknowledgements no longer count and people are notified." checked={askAgain} onChange={(e) => setAskAgain(e.target.checked)} />}
              <Checkbox label="Pin to the top of the feed" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
              <Field label="Take off the feed after" hint="Optional">{(p) => <Input {...p} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />}</Field>
              {!published && (
                <>
                  <Checkbox label="Publish later" description="It goes out at the time you choose, and people are notified (and emailed) then." checked={later} onChange={(e) => setLater(e.target.checked)} />
                  {later && <Field label="Publish at">{(p) => <Input {...p} type="datetime-local" value={publishAt} min={toLocal(new Date().toISOString())} onChange={(e) => setPublishAt(e.target.value)} />}</Field>}
                </>
              )}
            </CardBody>
          </Card>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setPreview(true)} data-testid="announcement-preview"><Eye className="size-3.5" /> Preview</Button>
          {!isTemplate && <Button variant="ghost" onClick={() => setSaveTpl(title.trim())} disabled={!title.trim()} data-testid="save-as-template"><BookmarkPlus className="size-3.5" /> Save as template</Button>}
          {isTemplate ? (
            <Button loading={pending} onClick={save} disabled={!canSave} data-testid="template-save">Save template</Button>
          ) : published ? (
            <Button loading={pending} onClick={save} disabled={!canSave}>Save changes</Button>
          ) : (
            <>
              <Button variant="secondary" loading={pending} onClick={save} disabled={!canSave}>Save draft</Button>
              <Button loading={pending} onClick={() => reach.guard(publish)} disabled={!canSave} data-testid="announcement-publish" data-feature="announcements.publish">
                {later ? <><CalendarClock className="size-3.5" /> Schedule</> : <><Send className="size-3.5" /> Publish now</>}
              </Button>
            </>
          )}
        </div>
      </div>
      <TemplateGallery open={gallery} onClose={() => setGallery(false)} templates={templates} onUse={applyTemplate} />
      <Dialog open={preview} onClose={() => setPreview(false)} size="xl" title="Preview" description="This is how people see it in the Web Portal (the phone app shows it the same way).">
        <PostArticle post={previewPost} />
      </Dialog>
      <Dialog open={saveTpl !== null} onClose={() => setSaveTpl(null)} size="sm" title="Save as template" description="Keep the subject, summary, cover, theme and message to use again."
        footer={<><Button variant="ghost" onClick={() => setSaveTpl(null)}>Cancel</Button><Button loading={pending} disabled={(saveTpl ?? '').trim().length < 2} onClick={() => saveAsTemplate(saveTpl ?? '')} data-testid="save-template-confirm">Save template</Button></>}>
        <Field label="Template name">{(p) => <Input {...p} value={saveTpl ?? ''} maxLength={80} onChange={(e) => setSaveTpl(e.target.value)} autoFocus />}</Field>
      </Dialog>
    </div>
  );
}
