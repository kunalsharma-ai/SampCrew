'use client';
import { PAYSLIP_EMAIL_BLOCK_LABEL, PAYSLIP_EMAIL_PLACEHOLDERS, type PayslipEmailTemplate } from '@crew/contracts';
import { Alert, Button, Card, CardBody, CardHeader, Input, Switch, Textarea } from '@crew/ui';
import { Field } from '../../field';
import { ArrowDown, ArrowUp, RotateCcw, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { previewTemplateAction, saveTemplateAction, testTemplateAction } from '../../actions';
import type { TemplateView } from '../../types';

export function EmailEditor({ data }: { data: TemplateView }) {
  const router = useRouter();
  const [t, setT] = useState<PayslipEmailTemplate>(data.template);
  const [preview, setPreview] = useState<{ subject: string; html: string; employee: string; month: string } | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [pending, start] = useTransition();
  const ro = !data.canEdit;
  const set = <K extends keyof PayslipEmailTemplate>(k: K, v: PayslipEmailTemplate[K]) => setT((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const id = setTimeout(async () => {
      const r = await previewTemplateAction(t, null);
      if (r.ok && r.data) { setPreview(r.data); setPreviewErr(null); } else if (!r.ok) setPreviewErr(r.message);
    }, 400);
    return () => clearTimeout(id);
  }, [t]);

  const move = (i: number, by: number) => setT((x) => { const b = [...x.blocks]; const [m] = b.splice(i, 1); b.splice(i + by, 0, m!); return { ...x, blocks: b }; });
  const act = (fn: () => Promise<{ ok: boolean; message?: string }>, ok: string) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { tone: 'success', text: ok } : { tone: 'danger', text: r.message ?? 'Something went wrong' });
    router.refresh();
  });

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" data-testid="payslip-email-editor">
      <div className="grid content-start gap-5">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        {ro && <Alert tone="info">Only the Super Workspace changes the payslip email (or an HR Workspace it allowed). You can preview and send a test.</Alert>}
        <Card>
          <CardHeader title="Email design" description={`Placeholders: ${PAYSLIP_EMAIL_PLACEHOLDERS.map((p) => `{{${p}}}`).join(' ')}`} />
          <CardBody className="grid gap-3">
            <Field label="Subject"><Input value={t.subject} disabled={ro} maxLength={150} onChange={(e) => set('subject', e.target.value)} /></Field>
            <Field label="Preview text (shown after the subject in the inbox)"><Input value={t.preheader} disabled={ro} maxLength={150} onChange={(e) => set('preheader', e.target.value)} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Heading"><Input value={t.heading} disabled={ro} maxLength={100} onChange={(e) => set('heading', e.target.value)} /></Field>
              <Field label="Greeting"><Input value={t.greeting} disabled={ro} maxLength={100} onChange={(e) => set('greeting', e.target.value)} /></Field>
            </div>
            <Field label="Opening paragraph"><Textarea rows={3} value={t.intro} disabled={ro} maxLength={1000} onChange={(e) => set('intro', e.target.value)} /></Field>
            <Field label="Custom message (an announcement, a thank-you)"><Textarea rows={2} value={t.message} disabled={ro} maxLength={1500} onChange={(e) => set('message', e.target.value)} /></Field>
            <Field label="Closing"><Input value={t.closing} disabled={ro} maxLength={300} onChange={(e) => set('closing', e.target.value)} /></Field>
            <Field label="Footer"><Textarea rows={2} value={t.footer} disabled={ro} maxLength={500} onChange={(e) => set('footer', e.target.value)} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field group label="Header colour"><div className="flex gap-2"><input type="color" aria-label="Header colour" value={t.headerColor} disabled={ro} onChange={(e) => set('headerColor', e.target.value.toUpperCase())} className="h-9 w-12 rounded border border-border" /><Input value={t.headerColor} disabled={ro} onChange={(e) => set('headerColor', e.target.value)} /></div></Field>
              <Field group label="Accent colour"><div className="flex gap-2"><input type="color" aria-label="Accent colour" value={t.accentColor} disabled={ro} onChange={(e) => set('accentColor', e.target.value.toUpperCase())} className="h-9 w-12 rounded border border-border" /><Input value={t.accentColor} disabled={ro} onChange={(e) => set('accentColor', e.target.value)} /></div></Field>
              <Field label="Sender name"><Input value={t.senderName} disabled={ro} maxLength={80} onChange={(e) => set('senderName', e.target.value)} placeholder="HR & Accounts" /></Field>
              <Field label="Replies go to"><Input value={t.replyTo ?? ''} disabled={ro} maxLength={200} onChange={(e) => set('replyTo', e.target.value || null)} placeholder="accounts@company.com" /></Field>
              <Field label="Contact name"><Input value={t.contactName} disabled={ro} maxLength={80} onChange={(e) => set('contactName', e.target.value)} /></Field>
              <Field label="Contact email"><Input value={t.contactEmail} disabled={ro} maxLength={200} onChange={(e) => set('contactEmail', e.target.value)} /></Field>
              <Field label="Contact phone"><Input value={t.contactPhone} disabled={ro} maxLength={40} onChange={(e) => set('contactPhone', e.target.value)} /></Field>
            </div>
            <Row label="Show the company logo" checked={t.showLogo} disabled={ro} onChange={(v) => set('showLogo', v)} />
            <Row label="Attach the payslip PDF" checked={t.attachPdf} disabled={ro} onChange={(v) => set('attachPdf', v)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Sections" description="Switch sections on or off and put them in order." />
          <CardBody className="grid gap-1.5">
            {t.blocks.map((b, i) => (
              <div key={b.key} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <button type="button" aria-label="Move up" disabled={ro || i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-fg-subtle disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
                <button type="button" aria-label="Move down" disabled={ro || i === t.blocks.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-fg-subtle disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
                <span className="flex-1">{PAYSLIP_EMAIL_BLOCK_LABEL[b.key]}</span>
                <Switch label={PAYSLIP_EMAIL_BLOCK_LABEL[b.key]} checked={b.enabled} disabled={ro} onChange={(v) => set('blocks', t.blocks.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} />
              </div>
            ))}
          </CardBody>
        </Card>
        <div className="flex flex-wrap gap-2">
          {!ro && <Button loading={pending} onClick={() => act(() => saveTemplateAction(t), 'Saved. Payslips from now on use this email.')} data-testid="email-save">Save email</Button>}
          {!ro && <Button variant="secondary" onClick={() => { setT(data.defaults); act(() => saveTemplateAction(null), 'The default payslip email is back.'); }}><RotateCcw className="size-4" aria-hidden />Restore default</Button>}
        </div>
      </div>

      <div className="grid content-start gap-5 xl:sticky xl:top-4">
        <Card>
          <CardHeader title="Preview" description={preview ? `With ${preview.employee}'s ${preview.month} payslip.` : 'With the latest calculated payslip.'} />
          <CardBody className="grid gap-3">
            {previewErr && <Alert tone="warning">{previewErr}</Alert>}
            {preview && (
              <>
                <div className="rounded-lg bg-bg-subtle px-3 py-2 text-sm"><span className="text-fg-muted">Subject: </span><span className="font-medium">{preview.subject}</span></div>
                <iframe title="Payslip email preview" srcDoc={preview.html} sandbox="" className="h-[44rem] w-full rounded-lg border border-border bg-white" data-testid="email-preview" />
              </>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Send a test to" className="min-w-[14rem] flex-1"><Input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@company.com" /></Field>
              <Button variant="secondary" loading={pending} disabled={!/^\S+@\S+\.\S+$/.test(to)} onClick={() => act(() => testTemplateAction(to, t), `Test email sent to ${to}.`)}><Send className="size-4" aria-hidden />Send test</Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Switch label={label} checked={checked} disabled={disabled} onChange={onChange} /></label>;
}
