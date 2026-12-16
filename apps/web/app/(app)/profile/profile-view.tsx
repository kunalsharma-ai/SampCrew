'use client';
import { ACCOUNT_TYPES, BLOOD_GROUPS, indiaIdError, PROOF_DOCUMENTS_MAX, EDUCATION_LEVEL_LABELS, EDUCATION_LEVELS, MARITAL_STATUSES, PROFILE_SECTION_LABELS } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardHeader, Checkbox, cn, DatePicker, Field, FormFieldRules, GeoAddressFields, Input, Select, type Tone } from '@crew/ui';
import { Camera, Clock, Download, FileUp, Lock, Pencil, Plus, Send, ShieldCheck, Trash2 } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { RoleTags } from '@/components/role-tags';
import { RoleTagsEditor } from '@/components/role-tags-editor';
import { SubNav } from '@/components/sub-nav';
import { ProfessionalForm, type ProfessionalOptions } from './professional-form';
import { useFormRules } from '@/lib/form-rules';
import type { ActionResult } from '@/lib/api';
import { photoUrl } from '@/lib/photo';
import type { FullProfile, PostalAddressView, ProfileSectionKey } from '@/lib/types';
import { ProfileChangeList } from '@/components/profile-changes';
import { cancelProfileUpdateAction, discardDraftAction, discardDraftSectionAction, draftPhotoAction, editProfileSectionAction, saveDraftSectionAction, submitDraftAction, uploadProfileDocumentAction } from './actions';

type Tab = 'personal' | 'professional' | 'address' | 'emergency' | 'education' | 'employment' | 'skills' | 'bank' | 'identity';
const TABS: [Tab, string][] = [
  ['personal', 'Personal'], ['professional', 'Professional'], ['address', 'Address'], ['emergency', 'Emergency contacts'], ['education', 'Education'],
  ['employment', 'Previous employment'], ['skills', 'Skills & languages'], ['bank', 'Bank'], ['identity', 'Identity'],
];
const UPDATE_STATUS: Record<string, [string, Tone]> = {
  pending: ['Waiting for HR approval', 'warning'], info_requested: ['HR needs more information', 'danger'], rejected: ['Rejected by HR', 'danger'], approved: ['Approved', 'success'],
  partly_approved: ['Partly approved by HR', 'accent'],
};
const label = (v: string | null | undefined) => (v ? v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '—');
const day = (d: string | null | undefined) => (d ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d.length === 10 ? `${d}T00:00:00Z` : d)) : '—');
const EMPTY_ADDRESS: PostalAddressView = { line1: '', line2: '', city: '', state: '', postalCode: '', country: 'India' };
const addressText = (a: PostalAddressView | null | undefined) => (a ? [a.line1, a.line2, a.city, a.state, a.postalCode, a.country].filter((x) => x?.trim()).join(', ') : '') || '—';

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-fg-subtle">{k}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium">{v === null || v === undefined || v === '' ? '—' : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Chips({ items }: { items: string[] }) {
  return items.length ? <div className="flex flex-wrap gap-1.5">{items.map((i) => <Badge key={i} tone="neutral">{i}</Badge>)}</div> : <span>—</span>;
}

/** A free list of words (skills, languages): type and press Enter. */
function ListInput({ value, onChange, label: l }: { value: string[]; onChange: (v: string[]) => void; label: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setDraft('');
  };
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Input aria-label={`Add to ${l}`} value={draft} maxLength={80} placeholder="Type and press Enter" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <Button type="button" variant="secondary" onClick={add}>Add</Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-bg-subtle px-2.5 py-1 text-xs">
            {v}
            <button type="button" aria-label={`Remove ${v}`} className="text-fg-subtle hover:text-danger" onClick={() => onChange(value.filter((x) => x !== v))}>×</button>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Uploads a supporting file into the employee's documents and links it. */
function DocPicker({ employeeId, documentId, onChange, category, title }: { employeeId: string; documentId: string | null; onChange: (id: string | null) => void; category: string; title: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const upload = () => {
    const f = ref.current?.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.set('file', f);
    fd.set('category', category);
    fd.set('title', title);
    start(async () => {
      const r = await uploadProfileDocumentAction(employeeId, fd);
      if (r.ok && r.data) { onChange(r.data.id); setName(f.name); setError(null); } else if (!r.ok) setError(r.message);
      if (ref.current) ref.current.value = '';
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {documentId ? (
        <>
          <a className="inline-flex items-center gap-1 font-medium text-accent hover:underline" href={`/files/${documentId}`}><Download className="size-4" aria-hidden />{name ?? 'Attached file'}</a>
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>Remove</Button>
        </>
      ) : (
        <label className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-1.5 text-fg-muted hover:border-accent', pending && 'opacity-60')}>
          <FileUp className="size-4" aria-hidden />{pending ? 'Uploading…' : `Attach ${title.toLowerCase()}`}
          <input ref={ref} type="file" className="sr-only" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={upload} />
        </label>
      )}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}

/**
 * Supporting files for a section (10 December 2026, Kunal): address proof with an address change, a cancelled cheque or
 * any other bank document with bank details. Each file goes into the employee's documents and HR sees it in the request.
 */
function ProofFiles({ employeeId, ids, onChange, category, title, testId }: { employeeId: string; ids: string[]; onChange: (ids: string[]) => void; category: string; title: string; testId: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const upload = () => {
    const f = ref.current?.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.set('file', f);
    fd.set('category', category);
    fd.set('title', title);
    start(async () => {
      const r = await uploadProfileDocumentAction(employeeId, fd);
      if (r.ok && r.data) { onChange([...ids, r.data.id]); setNames((n) => ({ ...n, [r.data!.id]: f.name })); setError(null); } else if (!r.ok) setError(r.message);
      if (ref.current) ref.current.value = '';
    });
  };
  return (
    <div className="grid gap-2 text-sm" data-testid={testId}>
      {ids.length > 0 && (
        <ul className="grid gap-1">
          {ids.map((id, i) => (
            <li key={id} className="flex flex-wrap items-center gap-2">
              <a className="inline-flex items-center gap-1 font-medium text-accent hover:underline" href={`/files/${id}`}><Download className="size-4" aria-hidden />{names[id] ?? `${title} ${i + 1}`}</a>
              <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${title.toLowerCase()} ${i + 1}`} onClick={() => onChange(ids.filter((x) => x !== id))}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      {ids.length < PROOF_DOCUMENTS_MAX && (
        <label className={cn('inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-1.5 text-fg-muted hover:border-accent', pending && 'opacity-60')}>
          <FileUp className="size-4" aria-hidden />{pending ? 'Uploading…' : ids.length ? 'Attach another file' : `Attach ${title.toLowerCase()}`}
          <input ref={ref} type="file" className="sr-only" data-testid={`${testId}-input`} accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={upload} />
        </label>
      )}
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </div>
  );
}

/** Links to a section's supporting files, for the read-only view. */
function ProofLinks({ ids, title }: { ids: string[] | undefined; title: string }) {
  if (!ids?.length) return null;
  return <span className="flex flex-wrap gap-3">{ids.map((id, i) => <a key={id} className="text-accent hover:underline" href={`/files/${id}`}>{`${title} ${i + 1}`}</a>)}</span>;
}

export function ProfileView({ profile, tab: initialTab, options }: { profile: FullProfile; tab?: string; options?: ProfessionalOptions | null }) {
  const router = useRouter();
  const p = profile;
  const s = p.sections;
  const tab: Tab = TABS.some(([k]) => k === initialTab) ? (initialTab as Tab) : 'personal';
  const [editing, setEditing] = useState<ProfileSectionKey | 'professional' | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string; fields?: Record<string, string> } | null>(null);
  const [pending, start] = useTransition();
  const canEdit = (section: ProfileSectionKey) => (p.can.submit || (p.can.editDirect && (!['bank', 'identity'].includes(section) || p.can.editSensitive)));
  const base = p.self ? '/profile' : `/profile/${p.employee.id}`;

  // The employee's changes go into their draft, section by section; one Submit sends them all to HR together.
  const save = (section: ProfileSectionKey, data: unknown) => start(async () => {
    const r: ActionResult<unknown> = p.self ? await saveDraftSectionAction(section, data) : await editProfileSectionAction(p.employee.id, section, data);
    setNotice(r.ok ? { tone: 'success', text: r.message ?? 'Saved.' } : { tone: 'danger', text: r.message, fields: r.fieldErrors });
    if (r.ok) { setEditing(null); router.refresh(); }
  });

  const Update = ({ section }: { section: ProfileSectionKey }) => {
    const drafted = p.draft?.changes.filter((c) => c.section === section) ?? [];
    const u = p.updates[section];
    const showU = u && !(u.status === 'approved' && Date.now() - Date.parse(u.decidedAt ?? u.createdAt) > 7 * 864e5);
    if (!drafted.length && !showU) return null;
    const [text, tone] = u ? UPDATE_STATUS[u.status] ?? [u.status, 'neutral' as Tone] : ['', 'neutral' as Tone];
    return (
      <div className="mx-5 mb-4 grid gap-3">
        {drafted.length > 0 && (
          <div className="rounded-lg border border-dashed border-accent/50 bg-accent-subtle/30 p-3 text-sm" data-testid={`draft-${section}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent" dot>In your changes, not sent yet</Badge>
              <span className="text-xs text-fg-muted">Press “Submit to HR” at the top when you have finished.</span>
              <Button size="sm" variant="ghost" className="ml-auto" loading={pending} onClick={() => start(async () => { const r = await discardDraftSectionAction(section); setNotice(r.ok ? { tone: 'success', text: r.message ?? '' } : { tone: 'danger', text: r.message }); router.refresh(); })}>Undo</Button>
            </div>
            <ul className="mt-2 grid gap-1 text-xs text-fg-muted">
              {drafted.map((c) => <li key={c.id}><b className="text-fg">{c.label}:</b> {c.old ?? '—'} → <span className="font-medium text-accent">{c.new ?? 'removed'}</span></li>)}
            </ul>
          </div>
        )}
        {showU && u && (
          <div className="rounded-lg border border-border bg-bg-subtle p-3 text-sm" data-testid={`update-${section}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone} dot>{text}</Badge>
              <span className="text-xs text-fg-subtle">Sent {day(u.createdAt)}</span>
              <Link className="ml-auto text-xs font-medium text-accent hover:underline" href={`/profile/updates/${u.id}`}>{p.can.review && u.status === 'pending' ? 'Review' : 'Details'}</Link>
            </div>
            {u.remarks && u.status === 'info_requested' && <p className="mt-2 text-sm"><b>HR:</b> {u.remarks}</p>}
            <ul className="mt-2 grid gap-1 text-xs text-fg-muted">
              {u.changes.slice(0, 8).map((c) => (
                <li key={c.id}>
                  <b className="text-fg">{c.label}:</b> {c.old ?? '—'} → {c.new ?? '—'}
                  {c.decision === 'approved' && <span className="ml-1.5 font-medium text-success">Approved</span>}
                  {c.decision === 'rejected' && <span className="ml-1.5 font-medium text-danger">Rejected{c.reason ? `: ${c.reason}` : ''}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  const header = (section: ProfileSectionKey, title: string, description?: string) => (
    <CardHeader
      title={title}
      description={description ?? (p.self ? 'Changes go to HR for approval before they replace what is on record.' : undefined)}
      action={canEdit(section) && editing !== section ? <Button size="sm" variant="secondary" onClick={() => { setNotice(null); setEditing(section); }}><Pencil className="size-3.5" />{p.self ? 'Update' : 'Edit'}</Button> : undefined}
    />
  );

  const src = photoUrl({ id: p.employee.id, photoUpdatedAt: p.employee.photoUpdatedAt });
  return (
    <div className="grid gap-6">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-5 bg-gradient-to-br from-accent/10 via-transparent to-transparent p-6">
          <div className="relative shrink-0">
            {src ? <img src={src} alt="" className="size-20 rounded-2xl object-cover" /> : <div className="grid size-20 place-items-center rounded-2xl bg-accent text-2xl font-semibold text-accent-fg" aria-hidden>{p.employee.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</div>}
            {p.self && <PhotoPicker pending={p.employee.pendingPhoto ?? null} onDone={(r) => { setNotice(r); router.refresh(); }} />}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-semibold" data-testid="profile-legal-name">{p.employee.legalName || p.employee.name}</h2>
            {p.employee.preferredName && <div className="text-[0.8125rem] text-fg-muted">Preferred name: {p.employee.preferredName}</div>}
            <p className="text-sm text-fg-muted">{[p.professional.designation, p.professional.department, p.employee.code].filter(Boolean).join(' · ')}</p>
            {(p.roleTags?.length || p.can.editTags) ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <RoleTags tags={p.roleTags} size="md" />
                {p.can.editTags && <RoleTagsEditor employeeId={p.employee.id} name={p.employee.legalName || p.employee.name} tags={p.roleTags ?? []} designation={p.professional.designation} department={p.professional.department} compact />}
              </div>
            ) : null}
            {!p.self && <Link className="mt-1 inline-block text-sm font-medium text-accent hover:underline" href={`/employees/${p.employee.id}`}>Employee record, documents and job history</Link>}
          </div>
          <div className="grid w-full max-w-xs gap-1.5 sm:w-64">
            <div className="flex justify-between text-sm"><span className="text-fg-muted">Profile complete</span><span className="font-semibold tabular" data-testid="profile-completeness">{p.completeness}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-bg-subtle" role="progressbar" aria-valuenow={p.completeness} aria-valuemin={0} aria-valuemax={100} aria-label="Profile complete">
              <div className="h-full rounded-full bg-accent transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${p.completeness}%` }} />
            </div>
            <p className="text-xs text-fg-subtle">{(Object.entries(p.filled) as [ProfileSectionKey, boolean][]).filter(([, v]) => !v).map(([k]) => PROFILE_SECTION_LABELS[k]).join(', ') || 'Every section has details.'}{Object.values(p.filled).some((v) => !v) ? ' still to fill in.' : ''}</p>
          </div>
        </div>
      </Card>

      {p.self && <ChangesPanel profile={p} />}
      <SubNav label="Profile sections" items={TABS.map(([k, l]) => ({ href: `${base}?tab=${k}`, label: l, alert: k !== 'professional' && (['info_requested', 'rejected', 'partly_approved'].includes(p.updates[k as ProfileSectionKey]?.status ?? '') || !!p.draft?.sections.includes(k)) }))} current={`${base}?tab=${tab}`} />
      {notice && (
        <Alert tone={notice.tone}>
          {notice.text}
          {notice.fields && <ul className="mt-1 list-disc pl-5 text-xs">{Object.entries(notice.fields).slice(0, 8).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>}
        </Alert>
      )}

      {tab === 'personal' && (
        <Card>
          {header('personal', 'Personal details')}
          <Update section="personal" />
          {editing === 'personal' ? <PersonalForm value={s.personal} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('personal', d)} /> : (
            <Rows rows={[
              ['Legal name', [s.personal.firstName, s.personal.middleName, s.personal.lastName].filter(Boolean).join(' ')], ['Preferred name', s.personal.preferredName], ['Date of birth', day(s.personal.dateOfBirth)],
              ['Gender', label(s.personal.gender)], ['Personal phone', s.personal.phone], ['Personal email', s.personal.personalEmail], ['Nationality', s.personal.nationality],
              ['Marital status', label(s.personal.maritalStatus)], ['Blood group', s.personal.bloodGroup],
            ]} />
          )}
        </Card>
      )}

      {tab === 'professional' && (
        <Card>
          <CardHeader
            title="Professional details"
            description={p.self ? 'Set by HR. Ask HR if anything here is wrong.' : (p.can.editJob || p.can.editContact) ? 'You can change these directly. Job changes are kept in the job history and the employee is told.' : undefined}
            action={(p.can.editJob || p.can.editContact) && options ? (editing !== 'professional' && <Button size="sm" variant="secondary" data-testid="edit-professional" onClick={() => { setNotice(null); setEditing('professional'); }}><Pencil className="size-3.5" />Edit</Button>) : <Badge tone="neutral"><Lock className="size-3" aria-hidden /> HR managed</Badge>}
          />
          <ManagerCards p={p} />
          {editing === 'professional' && options ? <ProfessionalForm profile={p} options={options} onDone={() => setEditing(null)} /> : <Rows rows={[
            ['Employee ID', p.professional.employeeCode], ['Designation', p.professional.designation], ['Department', p.professional.department],
            ['Workspace access', p.professional.workspaceAccess ?? 'None (no login)'], ['Reporting manager', p.professional.manager],
            ['Employment type', label(p.professional.employmentType)], ['Status', label(p.professional.status)], ['Date of joining', day(p.professional.dateOfJoining)],
            ['Confirmation date', day(p.professional.confirmationDate ?? p.professional.probationEndDate)], ['Work email', p.professional.workEmail], ['Grade', p.professional.grade],
            ['Office location', p.professional.location ? <>{p.professional.location.name}{p.professional.location.address && <div className="text-xs font-normal text-fg-muted">{p.professional.location.address}</div>}</> : null],
            ...((p.professional.workOffices?.length ?? 0) > 1 ? [['Offices you may work from', p.professional.workOffices!.map((o) => o.name).join(', ')] as [string, string]] : []),
            ['Company', p.professional.company ? <>{p.professional.company.name}{p.professional.company.address && <div className="text-xs font-normal text-fg-muted">{p.professional.company.address}</div>}</> : null],
            ['Shift', p.professional.shift ? `${p.professional.shift.name} (${p.professional.shift.start} to ${p.professional.shift.end})` : 'Standard hours'],
            ['Working days', p.professional.workingDays.join(', ')],
            ['Office phone', p.professional.officePhone],
          ]} />}
        </Card>
      )}

      {tab === 'address' && (
        <Card>
          {header('address', 'Address')}
          <Update section="address" />
          {editing === 'address' ? <AddressForm employeeId={p.employee.id} value={s.address} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('address', d)} /> : (
            <Rows rows={[['Current address', addressText(s.address?.current)], ['Permanent address', s.address?.permanentSameAsCurrent ? (s.address?.current ? 'Same as current address' : '—') : addressText(s.address?.permanent)], ['Address proof', <ProofLinks key="p" ids={s.address?.proofDocumentIds} title="Address proof" />]]} />
          )}
        </Card>
      )}

      {tab === 'emergency' && (
        <Card>
          {header('emergency', 'Emergency contacts', 'Who to call if something happens at work. Up to three people.')}
          <Update section="emergency" />
          {editing === 'emergency' ? <EmergencyForm value={s.emergency} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('emergency', d)} /> : (
            s.emergency?.contacts.length ? (
              <ul className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
                {s.emergency.contacts.map((c, i) => (
                  <li key={i} className="rounded-lg border border-border p-3 text-sm"><div className="font-medium">{c.name}</div><div className="text-fg-muted">{c.relationship}</div><div className="mt-1 tabular">{c.phone}</div>{c.email && <div className="text-fg-muted">{c.email}</div>}</li>
                ))}
              </ul>
            ) : <p className="px-5 pb-5 text-sm text-fg-muted">No emergency contact yet.</p>
          )}
        </Card>
      )}

      {tab === 'education' && (
        <Card>
          {header('education', 'Education')}
          <Update section="education" />
          {editing === 'education' ? <EducationForm employeeId={p.employee.id} value={s.education} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('education', d)} /> : (
            <div className="grid gap-3 px-5 pb-5">
              <div className="text-sm"><span className="text-fg-subtle">Highest qualification: </span><b>{s.education?.highestQualification ?? '—'}</b></div>
              {s.education?.records.length ? (
                <ul className="grid gap-2">
                  {s.education.records.map((r, i) => (
                    <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                      <div><div className="font-medium">{EDUCATION_LEVEL_LABELS[r.level as keyof typeof EDUCATION_LEVEL_LABELS] ?? r.level}{r.degree ? `: ${r.degree}` : ''}</div><div className="text-fg-muted">{r.institution}{r.yearCompleted ? `, ${r.yearCompleted}` : ''}</div></div>
                      <div className="flex items-center gap-3">{r.percentage !== null && <Badge tone="accent">{r.percentage}%</Badge>}{r.documentId && <a className="text-xs font-medium text-accent hover:underline" href={`/files/${r.documentId}`}>Certificate</a>}</div>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-fg-muted">No education records yet.</p>}
            </div>
          )}
        </Card>
      )}

      {tab === 'employment' && (
        <Card>
          {header('employment', 'Previous employment')}
          <Update section="employment" />
          {editing === 'employment' ? <EmploymentForm employeeId={p.employee.id} value={s.employment} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('employment', d)} /> : (
            <div className="grid gap-3 px-5 pb-5">
              <div className="text-sm"><span className="text-fg-subtle">Total work experience before joining: </span><b>{s.employment?.totalExperienceMonths !== null && s.employment?.totalExperienceMonths !== undefined ? `${Math.floor(s.employment.totalExperienceMonths / 12)} years ${s.employment.totalExperienceMonths % 12} months` : '—'}</b></div>
              {s.employment?.records.length ? (
                <ol className="grid gap-2">
                  {s.employment.records.map((r, i) => (
                    <li key={i} className="rounded-lg border border-border p-3 text-sm">
                      <div className="font-medium">{r.company}{r.designation ? `, ${r.designation}` : ''}</div>
                      <div className="text-fg-muted">{day(r.from)} to {r.to ? day(r.to) : 'present'}{r.reasonForLeaving ? ` · ${r.reasonForLeaving}` : ''}</div>
                      {r.documentId && <a className="text-xs font-medium text-accent hover:underline" href={`/files/${r.documentId}`}>Relieving letter / document</a>}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-sm text-fg-muted">No previous employment recorded.</p>}
            </div>
          )}
        </Card>
      )}

      {tab === 'skills' && (
        <Card>
          {header('skills', 'Skills & languages')}
          <Update section="skills" />
          {editing === 'skills' ? <SkillsForm value={s.skills} pending={pending} self={p.self} onCancel={() => setEditing(null)} onSave={(d) => save('skills', d)} /> : (
            <Rows rows={[['Skills', <Chips key="s" items={s.skills?.skills ?? []} />], ['Languages', <Chips key="l" items={s.skills?.languages ?? []} />], ['Certifications', <Chips key="c" items={s.skills?.certifications ?? []} />]]} />
          )}
        </Card>
      )}

      {tab === 'bank' && (
        <Card>
          {header('bank', 'Bank details', 'Used for salary payments. Only you, HR and Finance can see it; numbers are encrypted and shown masked.')}
          <Update section="bank" />
          {s.bank && 'hidden' in s.bank && s.bank.hidden ? <SensitiveHidden /> : editing === 'bank' ? <BankForm employeeId={p.employee.id} pending={pending} self={p.self} current={s.bank && !('hidden' in s.bank && s.bank.hidden) ? s.bank : null} onCancel={() => setEditing(null)} onSave={(d) => save('bank', d)} /> : (
            s.bank && !s.bank.hidden ? (
              <Rows rows={[['Account holder', s.bank.accountHolderName], ['Bank', s.bank.bankName], ['Branch', s.bank.branchName], ['Account number', <span key="a" className="tabular">{s.bank.accountNumber}</span>], ['IFSC', s.bank.ifsc], ['Account type', label(s.bank.accountType)], ['Cheque / documents', <ProofLinks key="p" ids={s.bank.proofDocumentIds} title="Bank document" />]]} />
            ) : <p className="px-5 pb-5 text-sm text-fg-muted">No bank details yet.</p>
          )}
        </Card>
      )}

      {tab === 'identity' && (
        <Card>
          {header('identity', 'Identity numbers', 'Aadhaar, PAN and other government IDs, with proof. Numbers are encrypted and shown masked.')}
          <Update section="identity" />
          {s.identity && 'hidden' in s.identity && s.identity.hidden ? <SensitiveHidden /> : editing === 'identity' ? <IdentityForm employeeId={p.employee.id} pending={pending} self={p.self} current={s.identity && !s.identity.hidden ? s.identity : null} onCancel={() => setEditing(null)} onSave={(d) => save('identity', d)} /> : (
            s.identity && !s.identity.hidden ? (
              <Rows rows={[
                ['Aadhaar', <span key="a" className="tabular">{s.identity.aadhaar ?? '—'}</span>], ['PAN', <span key="p" className="tabular">{s.identity.pan ?? '—'}</span>],
                ['Other ID', s.identity.otherIdType ? `${s.identity.otherIdType}: ${s.identity.otherIdNumber ?? ''}` : null],
                ['Identity proof', s.identity.identityDocumentId ? <a key="i" className="text-accent hover:underline" href={`/files/${s.identity.identityDocumentId}`}>Open file</a> : null],
                ['Address proof', s.identity.addressProofDocumentId ? <a key="d" className="text-accent hover:underline" href={`/files/${s.identity.addressProofDocumentId}`}>Open file</a> : null],
              ]} />
            ) : <p className="px-5 pb-5 text-sm text-fg-muted">No identity details yet.</p>
          )}
        </Card>
      )}
    </div>
  );
}

/**
 * The employee's own changes (1 December 2026, Kunal): everything saved but not sent yet, one Submit that sends it all
 * to HR as one request, then what is waiting for HR and how HR decided.
 */
function ChangesPanel({ profile: p }: { profile: FullProfile }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const d = p.draft;
  const open = p.openUpdate;
  const last = p.lastUpdate;
  const current = photoUrl({ id: p.employee.id, photoUpdatedAt: p.employee.photoUpdatedAt });
  const act = (fn: () => Promise<ActionResult<unknown>>) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { tone: 'success', text: r.message ?? 'Done.' } : { tone: 'danger', text: r.message });
    if (r.ok) { setNote(''); router.refresh(); }
  });
  if (!d && !open && !last && !msg) return null;
  return (
    <div className="grid gap-3">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {d && (
        <Card className="overflow-hidden border-accent/40" data-testid="profile-draft">
          <div className="flex flex-wrap items-center gap-3 bg-gradient-to-r from-accent/15 via-accent/5 to-transparent px-5 py-4">
            <span className="grid size-10 place-items-center rounded-xl bg-accent text-accent-fg"><Send className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[0.9375rem] font-semibold" data-testid="draft-title">{d.count} {d.count === 1 ? 'change' : 'changes'} ready to send to HR</h2>
              <p className="text-xs text-fg-muted">{d.sectionLabels.join(', ')}. Nothing on your profile changes until HR approves.{open ? ' They join your request already waiting for HR.' : ''}</p>
            </div>
          </div>
          <div className="grid gap-4 px-5 py-4">
            <ProfileChangeList compact changes={d.changes} photoSrc={{ old: current, new: d.photo ? `/profile-update-photos/draft?v=${encodeURIComponent(d.updatedAt)}` : null }} />
            <Field label="Note for HR (optional)">{(fp) => <Input {...fp} value={note} maxLength={500} placeholder="For example: I moved house last month" onChange={(e) => setNote(e.target.value)} />}</Field>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" loading={pending} onClick={() => act(() => discardDraftAction())}>Discard all</Button>
              <Button loading={pending} onClick={() => act(() => submitDraftAction(note.trim() || undefined))} data-testid="submit-profile-changes"><Send className="size-4" />Submit to HR</Button>
            </div>
          </div>
        </Card>
      )}
      {open && (
        <Alert tone={open.status === 'info_requested' ? 'warning' : 'info'} title={open.status === 'info_requested' ? 'HR needs more information' : `${open.counts.total} ${open.counts.total === 1 ? 'change is' : 'changes are'} waiting for HR approval`}>
          <span data-testid="open-update">
            {open.status === 'info_requested' ? <>{open.remarks} Make the changes and press Submit to HR again. </> : <>Sent {day(open.createdAt)}: {open.sectionLabel}. </>}
            <Link className="font-medium underline" href={`/profile/updates/${open.id}`}>See every change</Link>
          </span>
        </Alert>
      )}
      {last && (
        <Alert tone={last.status === 'approved' ? 'success' : last.status === 'rejected' ? 'danger' : 'warning'} title={`HR decided: ${last.outcome ?? ''}`}>
          <span data-testid="last-update">
            {last.changes.filter((c) => c.decision === 'rejected').slice(0, 4).map((c) => <span key={c.id} className="block">Rejected: <b>{c.label}</b>{c.reason ? `, ${c.reason}` : ''}</span>)}
            <Link className="font-medium underline" href={`/profile/updates/${last.id}`}>See every change</Link>
          </span>
        </Alert>
      )}
    </div>
  );
}

/**
 * The person's reporting manager and HR manager as cards with their photo and role tags (1 December 2026), so someone
 * new knows at once who they report to and who looks after them in HR.
 */
function ManagerCards({ p }: { p: FullProfile }) {
  const pro = p.professional;
  const cards = [
    { key: 'manager', heading: 'Reporting manager', id: pro.managerEmployeeId, name: pro.managerName ?? pro.manager, designation: pro.managerDesignation, tags: pro.managerRoleTags, photoAt: pro.managerPhotoUpdatedAt, tone: 'from-sky-500/15' },
    { key: 'hr', heading: 'HR manager', id: pro.hrManagerEmployeeId, name: pro.hrManager, designation: pro.hrManagerDesignation, tags: pro.hrManagerRoleTags, photoAt: pro.hrManagerPhotoUpdatedAt, tone: 'from-rose-500/15' },
  ];
  return (
    <div className="grid gap-3 px-5 pb-4 sm:grid-cols-2" data-testid="manager-cards">
      {cards.map((c) => {
        const src = c.id ? photoUrl({ id: c.id, photoUpdatedAt: c.photoAt ?? null }) : null;
        const body = (
          <div className={cn('flex items-center gap-3 rounded-xl border border-border bg-gradient-to-br to-transparent p-3 transition-shadow hover:shadow-md', c.tone)} data-testid={`manager-card-${c.key}`}>
            {src ? <img src={src} alt="" className="size-11 rounded-full object-cover ring-2 ring-white/70" /> : (
              <div className="grid size-11 shrink-0 place-items-center rounded-full bg-accent/15 text-sm font-semibold text-accent" aria-hidden>{c.name ? c.name.split(' ').map((w) => w[0]).slice(0, 2).join('') : '?'}</div>
            )}
            <div className="min-w-0">
              <div className="text-[0.6875rem] font-semibold uppercase tracking-wide text-fg-subtle">{c.heading}</div>
              <div className="truncate text-sm font-semibold">{c.name ?? 'Not set yet'}</div>
              {c.designation && <div className="truncate text-xs text-fg-muted">{c.designation}</div>}
              <RoleTags tags={c.tags} size="xs" className="mt-1" />
            </div>
          </div>
        );
        return c.id && !p.self ? <Link key={c.key} href={`/profile/${c.id}`} className="block">{body}</Link> : <div key={c.key}>{body}</div>;
      })}
    </div>
  );
}

/** The employee picks a new photo: it joins their changes and replaces the current photo once HR approves. */
function PhotoPicker({ pending: waiting, onDone }: { pending: { requestId: string; status: string } | null; onDone: (n: { tone: 'success' | 'danger'; text: string }) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, start] = useTransition();
  const pick = () => {
    const f = ref.current?.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.set('file', f);
    start(async () => {
      const r = await draftPhotoAction(fd);
      onDone(r.ok ? { tone: 'success', text: r.message ?? 'New photo added to your changes.' } : { tone: 'danger', text: r.message });
      if (ref.current) ref.current.value = '';
    });
  };
  return (
    <>
      <label className={cn('absolute -bottom-1.5 -right-1.5 grid size-8 cursor-pointer place-items-center rounded-full border-2 border-surface bg-accent text-accent-fg shadow-card hover:opacity-90', busy && 'opacity-60')} title="Change photo">
        <Camera className="size-4" aria-hidden /><span className="sr-only">Change photo</span>
        <input ref={ref} type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={pick} data-testid="photo-input" />
      </label>
      {waiting && (
        <span className="absolute -left-1.5 -top-1.5 grid size-6 place-items-center rounded-full border-2 border-surface bg-warning text-white" title={waiting.status === 'draft' ? 'New photo in your changes, not sent yet' : 'New photo waiting for HR'} data-testid="photo-pending">
          <Clock className="size-3.5" aria-hidden />
        </span>
      )}
    </>
  );
}

function SensitiveHidden() {
  return <p className="flex items-center gap-2 px-5 pb-5 text-sm text-fg-muted"><ShieldCheck className="size-4 text-accent" aria-hidden />Recorded. Only the employee, HR and Finance can see these details.</p>;
}

type FormProps<T> = { value: T; pending: boolean; self: boolean; onCancel: () => void; onSave: (data: unknown) => void };

function FormFooter({ pending, self, onCancel, onSave, disabled }: { pending: boolean; self: boolean; onCancel: () => void; onSave: () => void; disabled?: boolean }) {
  return (
    <div className="order-last grid gap-3 border-t border-border pt-4 md:col-span-full">
      {self && <p className="text-xs text-fg-muted">This keeps your changes on this page. Change any other section too, then press <b>Submit to HR</b> once: HR gets one request with everything.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button loading={pending} disabled={disabled} onClick={onSave}>{self ? 'Add to my changes' : 'Save'}</Button>
      </div>
    </div>
  );
}

function PersonalForm({ value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['personal']>) {
  const [v, setV] = useState(value);
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  // The Employee profile form as the Super Workspace set it up (Form management, issue #91).
  const form = useFormRules('employee_profile');
  const missing = form.rules.filter((r) => r.visible && r.required && r.key in v && !String((v as Record<string, unknown>)[r.key] ?? '').trim()).map((r) => r.label);
  return (
    <FormFieldRules rules={form.managed}>
    <div className="grid gap-4 px-5 pb-5 md:grid-cols-3">
      {missing.length > 0 && <Alert tone="warning" className="md:col-span-full">Fill in: {missing.join(', ')}.</Alert>}
      <Field fieldKey="firstName" help={form.help('firstName')} style={form.order('firstName')} label={form.label('firstName', 'First name')} required>{(fp) => <Input {...fp} value={v.firstName} maxLength={80} onChange={(e) => set({ firstName: e.target.value })} />}</Field>
      <Field label="Middle name">{(fp) => <Input {...fp} value={v.middleName ?? ''} maxLength={80} onChange={(e) => set({ middleName: e.target.value || null })} />}</Field>
      {form.show('lastName') && <Field fieldKey="lastName" help={form.help('lastName')} style={form.order('lastName')} label={form.label('lastName', 'Last name')} required={form.required('lastName')} hint={form.hint('lastName')}>{(fp) => <Input {...fp} placeholder={form.placeholder('lastName')} value={v.lastName} maxLength={80} onChange={(e) => set({ lastName: e.target.value })} />}</Field>}
      {form.show('preferredName') && <Field fieldKey="preferredName" help={form.help('preferredName')} style={form.order('preferredName')} label={form.label('preferredName', 'Preferred name')} required={form.required('preferredName')} hint={form.hint('preferredName')}>{(fp) => <Input {...fp} placeholder={form.placeholder('preferredName')} value={v.preferredName ?? ''} maxLength={80} onChange={(e) => set({ preferredName: e.target.value || null })} />}</Field>}
      {form.show('dateOfBirth') && <Field fieldKey="dateOfBirth" help={form.help('dateOfBirth')} style={form.order('dateOfBirth')} label={form.label('dateOfBirth', 'Date of birth')} required={form.required('dateOfBirth')} hint={form.hint('dateOfBirth')}>{(fp) => <DatePicker {...fp} value={v.dateOfBirth ?? ''} max={new Date().toISOString().slice(0, 10)} openTo="1995-01-01" onChange={(x) => set({ dateOfBirth: x || null })} calendarLabel="Choose date of birth" />}</Field>}
      {form.show('gender') && <Field fieldKey="gender" help={form.help('gender')} style={form.order('gender')} label={form.label('gender', 'Gender')} required={form.required('gender')} hint={form.hint('gender')}>{(fp) => <Select {...fp} value={v.gender ?? ''} onChange={(e) => set({ gender: e.target.value || null })}><option value="">Not given</option><option value="female">Female</option><option value="male">Male</option><option value="non_binary">Non-binary</option><option value="undisclosed">Prefer not to say</option></Select>}</Field>}
      {form.show('phone') && <Field fieldKey="phone" help={form.help('phone')} style={form.order('phone')} label={form.label('phone', 'Personal phone')} required={form.required('phone')} hint={form.hint('phone')}>{(fp) => <Input {...fp} type="tel" value={v.phone ?? ''} maxLength={40} placeholder={form.placeholder('phone', '+91 98200 12345')} onChange={(e) => set({ phone: e.target.value || null })} />}</Field>}
      {form.show('personalEmail') && <Field fieldKey="personalEmail" help={form.help('personalEmail')} style={form.order('personalEmail')} label={form.label('personalEmail', 'Personal email')} required={form.required('personalEmail')} hint={form.hint('personalEmail')}>{(fp) => <Input {...fp} type="email" placeholder={form.placeholder('personalEmail')} value={v.personalEmail ?? ''} maxLength={254} onChange={(e) => set({ personalEmail: e.target.value || null })} />}</Field>}
      <Field label="Nationality">{(fp) => <Input {...fp} value={v.nationality ?? ''} maxLength={60} onChange={(e) => set({ nationality: e.target.value || null })} />}</Field>
      <Field label="Marital status">{(fp) => <Select {...fp} value={v.maritalStatus ?? ''} onChange={(e) => set({ maritalStatus: e.target.value || null })}><option value="">Not given</option>{MARITAL_STATUSES.map((m) => <option key={m} value={m}>{label(m)}</option>)}</Select>}</Field>
      <Field label="Blood group">{(fp) => <Select {...fp} value={v.bloodGroup ?? ''} onChange={(e) => set({ bloodGroup: e.target.value || null })}><option value="">Not given</option>{BLOOD_GROUPS.map((b) => <option key={b} value={b}>{b}</option>)}</Select>}</Field>
      <FormFooter pending={pending} self={self} disabled={missing.length > 0} onCancel={onCancel} onSave={() => onSave(v)} />
    </div>
    </FormFieldRules>
  );
}

function AddressFields({ value, onChange, legend, testId, onProblems }: { value: PostalAddressView; onChange: (v: PostalAddressView) => void; legend: string; testId: string; onProblems: (n: number) => void }) {
  const set = (patch: Partial<PostalAddressView>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="grid gap-3 md:col-span-full md:grid-cols-3" data-testid={testId}>
      <legend className="mb-1 text-sm font-semibold">{legend}</legend>
      <Field className="md:col-span-2" label="Address line 1">{(fp) => <Input {...fp} value={value.line1} maxLength={200} onChange={(e) => set({ line1: e.target.value })} />}</Field>
      <Field label="Address line 2">{(fp) => <Input {...fp} value={value.line2} maxLength={200} onChange={(e) => set({ line2: e.target.value })} />}</Field>
      {/* Country > State > City > PIN code from the predefined list (10 December 2026); profiles keep the country by name. */}
      <GeoAddressFields countryAs="name" testId={testId} value={value} onChange={(g) => onChange({ ...value, ...g })} onProblems={(p) => onProblems(Object.keys(p).length)} />
    </fieldset>
  );
}

function AddressForm({ employeeId, value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['address']> & { employeeId: string }) {
  const [proofs, setProofs] = useState<string[]>(value?.proofDocumentIds ?? []);
  const [current, setCurrent] = useState(value?.current ?? EMPTY_ADDRESS);
  const [same, setSame] = useState(value?.permanentSameAsCurrent ?? true);
  const [permanent, setPermanent] = useState(value?.permanent ?? EMPTY_ADDRESS);
  const [problems, setProblems] = useState({ current: 0, permanent: 0 });
  const blocked = problems.current > 0 || (!same && problems.permanent > 0);
  return (
    <div className="grid gap-4 px-5 pb-5 md:grid-cols-3">
      <AddressFields legend="Current residential address" testId="address-current" value={current} onChange={setCurrent} onProblems={(n) => setProblems((p) => ({ ...p, current: n }))} />
      <Checkbox className="md:col-span-full" label="My permanent address is the same" checked={same} onChange={(e) => setSame(e.target.checked)} />
      {!same && <AddressFields legend="Permanent address" testId="address-permanent" value={permanent} onChange={setPermanent} onProblems={(n) => setProblems((p) => ({ ...p, permanent: n }))} />}
      <div className="grid gap-1.5 md:col-span-full">
        <span className="text-sm font-medium">Address proof</span>
        <span className="text-xs text-fg-muted">A utility bill, rent agreement, passport or Aadhaar page showing the new address. PDF or image, up to {PROOF_DOCUMENTS_MAX} files.</span>
        <ProofFiles employeeId={employeeId} ids={proofs} onChange={setProofs} category="address_proof" title="Address proof" testId="address-proof" />
      </div>
      <FormFooter pending={pending} self={self} disabled={blocked} onCancel={onCancel} onSave={() => onSave({ current, permanentSameAsCurrent: same, permanent: same ? null : permanent, proofDocumentIds: proofs })} />
    </div>
  );
}

function EmergencyForm({ value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['emergency']>) {
  const [list, setList] = useState(value?.contacts.length ? value.contacts : [{ name: '', relationship: '', phone: '', email: null as string | null }]);
  const set = (i: number, patch: Partial<(typeof list)[number]>) => setList(list.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <div className="grid gap-4 px-5 pb-5">
      {list.map((c, i) => (
        <fieldset key={i} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-[repeat(4,minmax(0,1fr))_auto] md:items-end">
          <legend className="px-1 text-xs font-semibold text-fg-muted">Contact {i + 1}</legend>
          <Field label="Name" required>{(fp) => <Input {...fp} value={c.name} maxLength={120} onChange={(e) => set(i, { name: e.target.value })} />}</Field>
          <Field label="Relationship" required>{(fp) => <Input {...fp} value={c.relationship} maxLength={60} placeholder="Spouse, parent…" onChange={(e) => set(i, { relationship: e.target.value })} />}</Field>
          <Field label="Phone" required>{(fp) => <Input {...fp} type="tel" value={c.phone} maxLength={40} onChange={(e) => set(i, { phone: e.target.value })} />}</Field>
          <Field label="Email">{(fp) => <Input {...fp} type="email" value={c.email ?? ''} maxLength={254} onChange={(e) => set(i, { email: e.target.value || null })} />}</Field>
          <Button variant="ghost" size="sm" aria-label={`Remove contact ${i + 1}`} onClick={() => setList(list.filter((_, k) => k !== i))}><Trash2 className="size-4" /></Button>
        </fieldset>
      ))}
      {list.length < 3 && <div><Button size="sm" variant="secondary" onClick={() => setList([...list, { name: '', relationship: '', phone: '', email: null }])}><Plus className="size-4" />Add contact</Button></div>}
      <FormFooter pending={pending} self={self} onCancel={onCancel} onSave={() => onSave({ contacts: list })} />
    </div>
  );
}

function EducationForm({ employeeId, value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['education']> & { employeeId: string }) {
  type R = NonNullable<FullProfile['sections']['education']>['records'][number];
  const blank: R = { level: 'graduation', degree: null, institution: '', yearCompleted: null, percentage: null, documentId: null };
  const [highest, setHighest] = useState(value?.highestQualification ?? '');
  const [records, setRecords] = useState<R[]>(value?.records.length ? value.records : [blank]);
  const set = (i: number, patch: Partial<R>) => setRecords(records.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const num = (v: string) => (v === '' ? null : Number(v));
  return (
    <div className="grid gap-4 px-5 pb-5">
      <Field label="Highest qualification">{(fp) => <Input {...fp} value={highest} maxLength={120} placeholder="For example B.Tech in Mechanical Engineering" onChange={(e) => setHighest(e.target.value)} />}</Field>
      {records.map((r, i) => (
        <fieldset key={i} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-6">
          <legend className="px-1 text-xs font-semibold text-fg-muted">Record {i + 1}</legend>
          <Field label="Level">{(fp) => <Select {...fp} value={r.level} onChange={(e) => set(i, { level: e.target.value })}>{EDUCATION_LEVELS.map((l) => <option key={l} value={l}>{EDUCATION_LEVEL_LABELS[l]}</option>)}</Select>}</Field>
          <Field label="Degree / course">{(fp) => <Input {...fp} value={r.degree ?? ''} maxLength={120} onChange={(e) => set(i, { degree: e.target.value || null })} />}</Field>
          <Field className="md:col-span-2" label="School / university" required>{(fp) => <Input {...fp} value={r.institution} maxLength={160} onChange={(e) => set(i, { institution: e.target.value })} />}</Field>
          <Field label="Year">{(fp) => <Input {...fp} type="number" min={1950} max={2100} value={r.yearCompleted ?? ''} onChange={(e) => set(i, { yearCompleted: num(e.target.value) })} />}</Field>
          <Field label="Percentage">{(fp) => <Input {...fp} type="number" min={0} max={100} step={0.01} value={r.percentage ?? ''} onChange={(e) => set(i, { percentage: num(e.target.value) })} />}</Field>
          <div className="flex items-center justify-between gap-2 md:col-span-6">
            <DocPicker employeeId={employeeId} documentId={r.documentId} onChange={(id) => set(i, { documentId: id })} category="certificate" title="Certificate" />
            <Button variant="ghost" size="sm" aria-label={`Remove record ${i + 1}`} onClick={() => setRecords(records.filter((_, k) => k !== i))}><Trash2 className="size-4" /></Button>
          </div>
        </fieldset>
      ))}
      <div><Button size="sm" variant="secondary" onClick={() => setRecords([...records, blank])}><Plus className="size-4" />Add education</Button></div>
      <FormFooter pending={pending} self={self} onCancel={onCancel} onSave={() => onSave({ highestQualification: highest || null, records })} />
    </div>
  );
}

function EmploymentForm({ employeeId, value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['employment']> & { employeeId: string }) {
  type R = NonNullable<FullProfile['sections']['employment']>['records'][number];
  const blank: R = { company: '', designation: null, from: '', to: null, lastSalary: null, reasonForLeaving: null, documentId: null };
  const [months, setMonths] = useState(value?.totalExperienceMonths ?? null);
  const [records, setRecords] = useState<R[]>(value?.records ?? []);
  const set = (i: number, patch: Partial<R>) => setRecords(records.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="grid gap-4 px-5 pb-5">
      <div className="grid grid-cols-2 gap-3 sm:w-80">
        <Field label="Experience: years">{(fp) => <Input {...fp} type="number" min={0} max={60} value={months === null ? '' : Math.floor(months / 12)} onChange={(e) => setMonths(e.target.value === '' ? null : Number(e.target.value) * 12 + ((months ?? 0) % 12))} />}</Field>
        <Field label="months">{(fp) => <Input {...fp} type="number" min={0} max={11} value={months === null ? '' : months % 12} onChange={(e) => setMonths(Math.floor((months ?? 0) / 12) * 12 + Number(e.target.value || 0))} />}</Field>
      </div>
      {records.map((r, i) => (
        <fieldset key={i} className="grid gap-3 rounded-lg border border-border p-3 md:grid-cols-4">
          <legend className="px-1 text-xs font-semibold text-fg-muted">Employer {i + 1}</legend>
          <Field label="Company" required>{(fp) => <Input {...fp} value={r.company} maxLength={160} onChange={(e) => set(i, { company: e.target.value })} />}</Field>
          <Field label="Designation">{(fp) => <Input {...fp} value={r.designation ?? ''} maxLength={120} onChange={(e) => set(i, { designation: e.target.value || null })} />}</Field>
          <Field label="From" required>{(fp) => <DatePicker {...fp} value={r.from} onChange={(x) => set(i, { from: x })} calendarLabel="Choose the start date" />}</Field>
          <Field label="To">{(fp) => <DatePicker {...fp} value={r.to ?? ''} min={r.from || undefined} onChange={(x) => set(i, { to: x || null })} calendarLabel="Choose the end date" />}</Field>
          <Field label="Last salary (yearly, optional)">{(fp) => <Input {...fp} type="number" min={0} value={r.lastSalary ?? ''} onChange={(e) => set(i, { lastSalary: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
          <Field className="md:col-span-2" label="Reason for leaving">{(fp) => <Input {...fp} value={r.reasonForLeaving ?? ''} maxLength={300} onChange={(e) => set(i, { reasonForLeaving: e.target.value || null })} />}</Field>
          <div className="flex items-end justify-between gap-2">
            <DocPicker employeeId={employeeId} documentId={r.documentId} onChange={(id) => set(i, { documentId: id })} category="other" title="Relieving letter" />
            <Button variant="ghost" size="sm" aria-label={`Remove employer ${i + 1}`} onClick={() => setRecords(records.filter((_, k) => k !== i))}><Trash2 className="size-4" /></Button>
          </div>
        </fieldset>
      ))}
      <div><Button size="sm" variant="secondary" onClick={() => setRecords([...records, blank])}><Plus className="size-4" />Add employer</Button></div>
      <FormFooter pending={pending} self={self} onCancel={onCancel} onSave={() => onSave({ totalExperienceMonths: months, records })} />
    </div>
  );
}

function SkillsForm({ value, pending, self, onCancel, onSave }: FormProps<FullProfile['sections']['skills']>) {
  const [skills, setSkills] = useState(value?.skills ?? []);
  const [languages, setLanguages] = useState(value?.languages ?? []);
  const [certifications, setCertifications] = useState(value?.certifications ?? []);
  return (
    <div className="grid gap-4 px-5 pb-5 md:grid-cols-3">
      <div className="grid gap-1.5"><span className="text-sm font-medium">Skills</span><ListInput label="skills" value={skills} onChange={setSkills} /></div>
      <div className="grid gap-1.5"><span className="text-sm font-medium">Languages</span><ListInput label="languages" value={languages} onChange={setLanguages} /></div>
      <div className="grid gap-1.5"><span className="text-sm font-medium">Professional certifications</span><ListInput label="certifications" value={certifications} onChange={setCertifications} /></div>
      <FormFooter pending={pending} self={self} onCancel={onCancel} onSave={() => onSave({ skills, languages, certifications })} />
    </div>
  );
}

function BankForm({ employeeId, current, pending, self, onCancel, onSave }: { employeeId: string; current: { accountHolderName: string | null; bankName: string | null; branchName: string | null; accountType: string | null; proofDocumentIds?: string[] } | null; pending: boolean; self: boolean; onCancel: () => void; onSave: (d: unknown) => void }) {
  const [proofs, setProofs] = useState<string[]>(current?.proofDocumentIds ?? []);
  const [v, setV] = useState({ accountHolderName: current?.accountHolderName ?? '', bankName: current?.bankName ?? '', accountNumber: '', ifsc: '', branchName: current?.branchName ?? '', accountType: current?.accountType ?? 'savings' });
  const [confirm, setConfirm] = useState('');
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  const mismatch = confirm.length > 0 && confirm !== v.accountNumber;
  return (
    <div className="grid gap-4 px-5 pb-5 md:grid-cols-3">
      <Alert tone="info" className="md:col-span-full">Enter the full account number again, even if only the branch changed. It is encrypted as soon as it reaches SampCrew.</Alert>
      <Field label="Account holder name" required>{(fp) => <Input {...fp} value={v.accountHolderName} maxLength={120} onChange={(e) => set({ accountHolderName: e.target.value })} />}</Field>
      <Field label="Bank name" required>{(fp) => <Input {...fp} value={v.bankName} maxLength={120} onChange={(e) => set({ bankName: e.target.value })} />}</Field>
      <Field label="Branch">{(fp) => <Input {...fp} value={v.branchName} maxLength={120} onChange={(e) => set({ branchName: e.target.value })} />}</Field>
      <Field label="Account number" required>{(fp) => <Input {...fp} inputMode="numeric" autoComplete="off" value={v.accountNumber} maxLength={34} onChange={(e) => set({ accountNumber: e.target.value.replace(/\s/g, '') })} />}</Field>
      <Field label="Account number again" required error={mismatch ? 'The numbers do not match' : undefined}>{(fp) => <Input {...fp} inputMode="numeric" autoComplete="off" value={confirm} maxLength={34} onChange={(e) => setConfirm(e.target.value.replace(/\s/g, ''))} />}</Field>
      <Field label="IFSC" required>{(fp) => <Input {...fp} value={v.ifsc} maxLength={15} placeholder="SBIN0001234" onChange={(e) => set({ ifsc: e.target.value.toUpperCase() })} />}</Field>
      <Field label="Account type">{(fp) => <Select {...fp} value={v.accountType} onChange={(e) => set({ accountType: e.target.value })}>{ACCOUNT_TYPES.map((a) => <option key={a} value={a}>{a === 'nre' || a === 'nro' ? a.toUpperCase() : label(a)}</option>)}</Select>}</Field>
      <div className="grid gap-1.5 md:col-span-full">
        <span className="text-sm font-medium">Cancelled cheque or other bank document</span>
        <span className="text-xs text-fg-muted">A cancelled cheque, passbook front page or bank letter, plus anything else that supports the change. PDF or image, up to {PROOF_DOCUMENTS_MAX} files.</span>
        <ProofFiles employeeId={employeeId} ids={proofs} onChange={setProofs} category="other" title="Cancelled cheque" testId="bank-proof" />
      </div>
      <FormFooter pending={pending} disabled={mismatch || !v.accountNumber || confirm !== v.accountNumber} self={self} onCancel={onCancel} onSave={() => onSave({ ...v, branchName: v.branchName || null, proofDocumentIds: proofs })} />
    </div>
  );
}

function IdentityForm({ employeeId, current, pending, self, onCancel, onSave }: { employeeId: string; current: { otherIdType: string | null; identityDocumentId: string | null; addressProofDocumentId: string | null } | null; pending: boolean; self: boolean; onCancel: () => void; onSave: (d: unknown) => void }) {
  const [v, setV] = useState({ aadhaar: '', pan: '', otherIdType: current?.otherIdType ?? '', otherIdNumber: '', identityDocumentId: current?.identityDocumentId ?? null, addressProofDocumentId: current?.addressProofDocumentId ?? null });
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  const aadhaarError = indiaIdError('aadhaar', v.aadhaar);
  const panError = indiaIdError('pan', v.pan);
  return (
    <div className="grid gap-4 px-5 pb-5 md:grid-cols-2">
      <Alert tone="info" className="md:col-span-full">Enter every number you want on record. A box left empty clears that number.</Alert>
      <Field label="Aadhaar number" hint="Exactly 12 digits" error={aadhaarError ?? undefined}>{(fp) => <Input {...fp} data-testid="identity-aadhaar" inputMode="numeric" autoComplete="off" value={v.aadhaar} maxLength={14} onChange={(e) => set({ aadhaar: e.target.value })} />}</Field>
      <Field label="PAN" hint="5 letters, 4 digits, 1 letter, like ABCDE1234F" error={panError ?? undefined}>{(fp) => <Input {...fp} data-testid="identity-pan" autoComplete="off" value={v.pan} maxLength={10} onChange={(e) => set({ pan: e.target.value.toUpperCase() })} />}</Field>
      <Field label="Other government ID">{(fp) => <Input {...fp} value={v.otherIdType} maxLength={60} placeholder="Passport, voter ID, driving licence" onChange={(e) => set({ otherIdType: e.target.value })} />}</Field>
      <Field label="Its number">{(fp) => <Input {...fp} autoComplete="off" value={v.otherIdNumber} maxLength={40} onChange={(e) => set({ otherIdNumber: e.target.value })} />}</Field>
      <div className="grid gap-1.5"><span className="text-sm font-medium">Identity document</span><DocPicker employeeId={employeeId} documentId={v.identityDocumentId} onChange={(id) => set({ identityDocumentId: id })} category="id_proof" title="Identity proof" /></div>
      <div className="grid gap-1.5"><span className="text-sm font-medium">Address proof</span><DocPicker employeeId={employeeId} documentId={v.addressProofDocumentId} onChange={(id) => set({ addressProofDocumentId: id })} category="address_proof" title="Address proof" /></div>
      <FormFooter pending={pending} self={self} disabled={!!aadhaarError || !!panError} onCancel={onCancel} onSave={() => onSave({ aadhaar: v.aadhaar || null, pan: v.pan || null, otherIdType: v.otherIdType || null, otherIdNumber: v.otherIdNumber || null, identityDocumentId: v.identityDocumentId, addressProofDocumentId: v.addressProofDocumentId })} />
    </div>
  );
}

