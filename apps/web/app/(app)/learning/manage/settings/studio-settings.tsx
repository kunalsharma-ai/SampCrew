'use client';
import { CERTIFICATE_LAYOUT_LABEL, CERTIFICATE_LAYOUTS, LEARNING_FILE_GROUP_KEYS, LEARNING_FILE_GROUPS, type CertificateSettings, type LearningSettings } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Checkbox, Field, Input, Select, Switch, Textarea, cn } from '@crew/ui';
import { Award, Eye, ImageIcon, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { useRunner } from '../../../recruitment/use-runner';
import { saveCertificateDesignAction, saveLearningSettingsAction } from '../../actions';
import type { StudioSettings } from '../../types';
import { UploadButton } from '../../upload';

const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Number(v) || 0));

/** Defaults for new courses, what may be uploaded, reminders, notifications and the optional AI helpers. */
export function LearningSettingsCard({ studio }: { studio: StudioSettings }) {
  const { pending, notice, run } = useRunner();
  const [s, setS] = useState<LearningSettings>(studio.settings);
  const d = s.defaults;
  const setD = (patch: Partial<LearningSettings['defaults']>) => setS({ ...s, defaults: { ...d, ...patch } });
  const r = s.reminders;
  const setR = (patch: Partial<LearningSettings['reminders']>) => setS({ ...s, reminders: { ...r, ...patch } });
  return (
    <Card data-testid="learning-settings">
      <CardHeader title="Learning settings" description="Defaults for new courses, what can be uploaded, reminders and the optional AI helpers. They apply to every HR Workspace." />
      <CardBody className="grid gap-6">
        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">Defaults for new courses</h3>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Pass mark (%)">{(p) => <Input {...p} type="number" min={0} max={100} value={d.passPercent} onChange={(e) => setD({ passPercent: num(e.target.value, 0, 100) })} data-testid="default-pass" />}</Field>
            <Field label="Attempts" hint="0: no limit">{(p) => <Input {...p} type="number" min={0} max={20} value={d.maxAttempts} onChange={(e) => setD({ maxAttempts: num(e.target.value, 0, 20) })} />}</Field>
            <Field label="Time limit (min)" hint="0: none">{(p) => <Input {...p} type="number" min={0} max={600} value={d.timeLimitMinutes} onChange={(e) => setD({ timeLimitMinutes: num(e.target.value, 0, 600) })} />}</Field>
            <Field label="Marks per question">{(p) => <Input {...p} type="number" min={0.5} max={100} step={0.5} value={d.marksPerQuestion} onChange={(e) => setD({ marksPerQuestion: Math.max(0.5, Math.min(100, Number(e.target.value) || 1)) })} />}</Field>
            <Field label="Due after (days)" hint="Empty: no deadline">{(p) => <Input {...p} type="number" min={1} max={365} value={d.dueDays ?? ''} onChange={(e) => setD({ dueDays: e.target.value ? num(e.target.value, 1, 365) : null })} />}</Field>
            <Field label="Results">{(p) => <Select {...p} value={d.resultRelease} onChange={(e) => setD({ resultRelease: e.target.value as 'auto' | 'manual' })}><option value="auto">Shown at once</option><option value="manual">HR releases them</option></Select>}</Field>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Checkbox label="Courses give a certificate" checked={d.certificate} onChange={(e) => setD({ certificate: e.target.checked })} />
            <Checkbox label="Lock the assessment until the learning is done" checked={d.gateAssessment} onChange={(e) => setD({ gateAssessment: e.target.checked })} />
          </div>
        </section>

        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">Files people can upload as course content</h3>
          <div className="flex flex-wrap gap-2">
            {LEARNING_FILE_GROUP_KEYS.map((k) => {
              const on = s.fileGroups.includes(k);
              return (
                <button key={k} type="button" aria-pressed={on} onClick={() => setS({ ...s, fileGroups: on ? s.fileGroups.filter((x) => x !== k) : [...s.fileGroups, k] })}
                  className={cn('rounded-full border px-3 py-1 text-xs transition-colors', on ? 'border-accent bg-accent text-accent-fg' : 'border-border text-fg-muted hover:border-accent/50')}>
                  {LEARNING_FILE_GROUPS[k].label}
                </button>
              );
            })}
          </div>
          <Field label="Largest file (MB)" hint="At most 50" className="max-w-40">{(p) => <Input {...p} type="number" min={1} max={50} value={s.maxUploadMb} onChange={(e) => setS({ ...s, maxUploadMb: num(e.target.value, 1, 50) })} />}</Field>
        </section>

        <section className="grid gap-3">
          <h3 className="text-sm font-semibold">Reminders and notifications</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Remind before the due date (days)" hint="0: no early reminder">{(p) => <Input {...p} type="number" min={0} max={30} value={r.dueSoonDays} onChange={(e) => setR({ dueSoonDays: num(e.target.value, 0, 30) })} />}</Field>
            <Field label="Remind about a waiting assessment after (days)" hint="When the learning is done but the quiz or assignment is not. 0: off">{(p) => <Input {...p} type="number" min={0} max={30} value={r.pendingAssessmentDays} onChange={(e) => setR({ pendingAssessmentDays: num(e.target.value, 0, 30) })} />}</Field>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Checkbox label="Remind people when a course is overdue" checked={r.overdue} onChange={(e) => setR({ overdue: e.target.checked })} />
            <Checkbox label="Remind people who can retake a failed quiz" checked={r.retake} onChange={(e) => setR({ retake: e.target.checked })} />
            <Checkbox label="Tell the course creator and assigner about progress" description="When a learner finishes the material, submits, passes or fails" checked={s.notifyCreator} onChange={(e) => setS({ ...s, notifyCreator: e.target.checked })} />
          </div>
        </section>

        <section className="grid gap-3 rounded-xl border border-border p-4">
          <h3 className="inline-flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-accent" aria-hidden />AI helpers (optional)</h3>
          {!studio.ai.available && <Alert tone="info">{studio.ai.reason ?? 'AI is not available for this workspace.'} The switches are saved and take effect once AI is available.</Alert>}
          <div className="flex items-start gap-3"><Switch checked={s.aiQuestions} onChange={(v) => setS({ ...s, aiQuestions: v })} label="AI writes draft questions" testId="ai-questions" /><span className="text-[0.8125rem]"><span className="font-medium">Draft questions from the course material</span><span className="block text-xs text-fg-muted">Course builders review, edit, reorder or delete every question before it is used.</span></span></div>
          <div className="flex items-start gap-3"><Switch checked={s.aiMarking} onChange={(v) => setS({ ...s, aiMarking: v })} label="AI suggests marks" /><span className="text-[0.8125rem]"><span className="font-medium">Suggest marks for written answers</span><span className="block text-xs text-fg-muted">Only a suggestion: the reviewer gives the marks.</span></span></div>
        </section>

        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        <Button className="w-fit" loading={pending} disabled={!studio.canEdit || !s.fileGroups.length} onClick={() => run(() => saveLearningSettingsAction(s))} data-testid="save-learning-settings">Save settings</Button>
      </CardBody>
    </Card>
  );
}

/** The company's certificate: its own name, logo, colours, wording, signatory and layout, with a live preview. */
export function CertificateDesignCard({ studio }: { studio: StudioSettings }) {
  const { pending, notice, run } = useRunner();
  const [c, setC] = useState<CertificateSettings>(studio.certificate);
  const [shown, setShown] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<CertificateSettings>) => setC({ ...c, ...patch });
  const preview = () => { setShown(true); requestAnimationFrame(() => form.current?.submit()); };
  const primary = c.primaryColor ?? studio.company.brandColor;
  return (
    <Card data-testid="certificate-design">
      <CardHeader title="Certificate design" description="Every certificate carries your company’s own name, logo and colours, a unique number and a QR code anyone can scan to check it is genuine." />
      <CardBody className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid content-start gap-4">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[0.8125rem] font-medium">Layout</legend>
            <div className="grid grid-cols-3 gap-2">
              {CERTIFICATE_LAYOUTS.map((l) => (
                <button key={l} type="button" aria-pressed={c.layout === l} onClick={() => set({ layout: l })} data-testid={`layout-${l}`}
                  className={cn('grid gap-1.5 rounded-xl border-2 p-2 text-xs transition-colors', c.layout === l ? 'border-accent bg-accent/5' : 'border-border hover:border-accent/40')}>
                  <span aria-hidden className="relative block aspect-[1.414] overflow-hidden rounded-md bg-white shadow-inner" style={{ border: l === 'classic' ? `4px solid ${primary}` : undefined, background: l === 'elegant' ? '#fbf8ef' : '#fff' }}>
                    {l === 'modern' && <span className="absolute inset-y-0 left-0 w-1/4" style={{ background: primary }} />}
                    {l === 'elegant' && <span className="absolute inset-1.5 rounded-sm border" style={{ borderColor: c.accentColor }} />}
                    <span className="absolute left-1/2 top-[30%] h-1 w-1/2 -translate-x-1/2 rounded" style={{ background: primary }} />
                    <span className="absolute left-1/2 top-[48%] h-1.5 w-1/3 -translate-x-1/2 rounded bg-slate-700" />
                    <span className="absolute bottom-[14%] left-1/2 size-3 -translate-x-1/2 rounded-full" style={{ background: c.accentColor }} />
                  </span>
                  {CERTIFICATE_LAYOUT_LABEL[l]}
                </button>
              ))}
            </div>
          </fieldset>
          <Field label="Company name on certificates" hint={`Empty: ${studio.company.name}`}>{(p) => <Input {...p} value={c.companyName} placeholder={studio.company.name} onChange={(e) => set({ companyName: e.target.value })} maxLength={120} data-testid="cert-company" />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Title">{(p) => <Input {...p} value={c.title} onChange={(e) => set({ title: e.target.value })} maxLength={80} />}</Field>
            <Field label="Line above the name">{(p) => <Input {...p} value={c.presentedText} onChange={(e) => set({ presentedText: e.target.value })} maxLength={120} />}</Field>
          </div>
          <Field label="Text after the name" hint="{course}, {score}, {date} and {category} are filled in">{(p) => <Textarea {...p} rows={2} value={c.bodyText} onChange={(e) => set({ bodyText: e.target.value })} maxLength={400} />}</Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Main colour" hint={c.primaryColor ? undefined : 'Your brand colour'}>
              {(p) => <span className="flex items-center gap-2"><input type="color" aria-label="Main colour" value={primary} onChange={(e) => set({ primaryColor: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-border" /><Input {...p} value={primary} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && set({ primaryColor: e.target.value })} className="font-mono" /></span>}
            </Field>
            <Field label="Accent colour">
              {(p) => <span className="flex items-center gap-2"><input type="color" aria-label="Accent colour" value={c.accentColor} onChange={(e) => set({ accentColor: e.target.value })} className="h-9 w-12 cursor-pointer rounded border border-border" /><Input {...p} value={c.accentColor} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && set({ accentColor: e.target.value })} className="font-mono" /></span>}
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Signatory name">{(p) => <Input {...p} value={c.signatoryName} onChange={(e) => set({ signatoryName: e.target.value })} maxLength={120} />}</Field>
            <Field label="Signatory title">{(p) => <Input {...p} value={c.signatoryTitle} onChange={(e) => set({ signatoryTitle: e.target.value })} maxLength={120} placeholder="For example, Head of People" />}</Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {([['logoFileId', 'Logo', studio.company.signatureLogo ? 'Empty: your email-signature logo' : 'PNG or JPEG'], ['signatureFileId', 'Signature image', 'A scanned signature (PNG with a clear background works best)']] as const).map(([key, label, hint]) => (
              <div key={key} className="grid gap-1.5 rounded-xl border border-border p-3">
                <span className="text-[0.8125rem] font-medium">{label}</span>
                <div className="flex items-center gap-2">
                  {c[key] ? <img src={`/learning-files/${c[key]}`} alt={label} className="h-12 max-w-28 rounded object-contain" /> : <span className="grid h-12 w-16 place-items-center rounded bg-bg-subtle"><ImageIcon className="size-5 text-fg-subtle" aria-hidden /></span>}
                  <UploadButton purpose="branding" accept="image/png,image/jpeg" label={c[key] ? 'Replace' : 'Upload'} variant="ghost" onUploaded={(f) => set({ [key]: f.id })} testId={`upload-${key}`} />
                  {c[key] && <Button size="sm" variant="ghost" onClick={() => set({ [key]: null })}>Remove</Button>}
                </div>
                <span className="text-xs text-fg-muted">{hint}</span>
              </div>
            ))}
          </div>
          <Checkbox label="Show the score on certificates" checked={c.showScore} onChange={(e) => set({ showScore: e.target.checked })} />
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={preview} data-testid="preview-certificate"><Eye className="size-4" aria-hidden />Preview</Button>
            <Button loading={pending} disabled={!studio.canEdit} onClick={() => run(() => saveCertificateDesignAction(c))} data-testid="save-certificate-design"><Award className="size-4" aria-hidden />Save design</Button>
          </div>
        </div>
        <div className="grid content-start gap-2">
          <form ref={form} method="post" action="/learning-certificate-preview" target="certificate-preview" className="hidden">
            <input type="hidden" name="design" value={JSON.stringify(c)} readOnly />
          </form>
          <div className="relative overflow-hidden rounded-2xl border border-border bg-bg-subtle shadow-sm">
            <iframe name="certificate-preview" title="Certificate preview" className={cn('aspect-[1.414] w-full bg-white', !shown && 'hidden')} data-testid="certificate-preview" />
            {!shown && (
              <button type="button" onClick={preview} className="grid aspect-[1.414] w-full place-items-center text-sm text-fg-muted hover:text-fg">
                <span className="grid justify-items-center gap-2"><Eye className="size-8 text-accent" aria-hidden />See a sample certificate in this design</span>
              </button>
            )}
          </div>
          <p className="text-xs text-fg-muted">The preview uses your name and a sample course. Certificates already issued keep their details and show the current design when downloaded.</p>
        </div>
      </CardBody>
    </Card>
  );
}
