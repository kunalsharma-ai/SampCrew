'use client';
import { OFFER_LETTER_STATUS_LABEL, offerDate, type OfferDetection, type OfferLetterView, type OfferTemplateView } from '@crew/contracts';
import { Badge, Button, Card, CardBody, CardHeader, Dialog, EmptyState, Input, Select, Table, TBody, TD, TH, THead, TR } from '@crew/ui';
import { FileText, FileUp, Plus, Search } from 'lucide-react';
import Link from '@/components/app-link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { OfferLetterEditor } from './offer-letter-editor';
import { ImportWordDialog, TemplateDialog } from './template-dialog';

type Tab = 'letters' | 'templates';

export function OfferLettersView({ letters, templates, currency, tab, filters, openId }: {
  letters: OfferLetterView[]; templates: OfferTemplateView[]; currency: string; tab: Tab; filters: { q: string; status: string }; openId: string | null;
}) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  const [open, setOpen] = useState<OfferLetterView | 'new' | null>(() => letters.find((l) => l.id === openId) ?? null);
  const [editing, setEditing] = useState<OfferTemplateView | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<{ linked: OfferDetection[]; unlinked: string[] } | undefined>(undefined);
  const go = (next: Partial<{ tab: Tab; q: string; status: string }>) => {
    const p = new URLSearchParams({ tab, ...filters, ...next });
    for (const [k, v] of [...p.entries()]) if (!v || (k === 'tab' && v === 'letters')) p.delete(k);
    router.push(`/employees/offer-letters${p.size ? `?${p}` : ''}`);
  };
  const close = () => { setOpen(null); router.refresh(); };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Offer letters">
        {(['letters', 'templates'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go({ tab: t })}
            className={tab === t ? 'rounded-full border border-accent bg-accent px-3 py-1 text-xs text-accent-fg' : 'rounded-full border border-border px-3 py-1 text-xs text-fg hover:bg-bg-subtle'}>
            {t === 'letters' ? `Letters (${letters.length})` : `Templates (${templates.filter((x) => !x.archived).length})`}
          </button>
        ))}
        <span className="flex-1" />
        {tab === 'letters'
          ? <Button type="button" size="sm" onClick={() => setOpen('new')} data-testid="offer-new"><Plus className="size-4" aria-hidden /> New offer letter</Button>
          : <>
            <Button type="button" size="sm" variant="secondary" onClick={() => setImporting(true)} data-testid="offer-template-import"><FileUp className="size-4" aria-hidden /> Use my Word letter</Button>
            <Button type="button" size="sm" onClick={() => setEditing('new')} data-testid="offer-template-new"><Plus className="size-4" aria-hidden /> New template</Button>
          </>}
      </div>

      {tab === 'letters' ? (
        <Card>
          <CardHeader title="Letters" description="Most recently changed first. Letters started on Add employee are linked to the employee once they are added." />
          <CardBody className="grid gap-3">
            <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() }); }}>
              <Input aria-label="Search by name or letter number" placeholder="Search by name or OL number" value={q} onChange={(e) => setQ(e.target.value)} className="min-w-48 flex-1" />
              <Select aria-label="Status" value={filters.status} onChange={(e) => go({ status: e.target.value })} className="w-auto">
                <option value="">All statuses</option>
                <option value="draft">Drafts</option>
                <option value="final">Final</option>
              </Select>
              <Button type="submit" variant="secondary"><Search className="size-4" aria-hidden /> Search</Button>
            </form>
            {letters.length ? (
              <Table aria-label="Offer letters">
                <THead><TR><TH>Letter</TH><TH>Employee</TH><TH>Designation</TH><TH>Joining</TH><TH>Status</TH><TH>Emailed</TH><TH>Changed</TH></TR></THead>
                <TBody>
                  {letters.map((l) => (
                    <TR key={l.id}>
                      <TD><button type="button" className="font-medium text-accent hover:underline" onClick={() => setOpen(l)}>{l.code}</button><div className="text-xs text-fg-subtle">{l.templateName}</div></TD>
                      <TD>{l.employee ? <Link href={`/employees/${l.employee.id}`} className="hover:underline">{l.employee.name}</Link> : (l.values.employee_name || '—')}{!l.employee && <div className="text-xs text-fg-subtle">Not added yet</div>}</TD>
                      <TD>{l.values.designation || '—'}</TD>
                      <TD>{l.values.date_of_joining ? offerDate(l.values.date_of_joining) : '—'}</TD>
                      <TD><Badge tone={l.status === 'final' ? 'success' : 'neutral'}>{OFFER_LETTER_STATUS_LABEL[l.status]}</Badge></TD>
                      <TD>{l.sends[0] ? <span className="text-xs"><Badge tone={l.sends[0].status === 'failed' ? 'danger' : l.sends[0].status === 'not_sent' ? 'warning' : 'success'}>{l.sends[0].status === 'sent' ? 'Sent' : l.sends[0].status === 'failed' ? 'Failed' : l.sends[0].status === 'not_sent' ? 'Not sent' : 'Sending'}</Badge><span className="ml-1 text-fg-muted">{new Date(l.sends[0].at).toLocaleDateString()}</span></span> : <span className="text-xs text-fg-subtle">Not yet</span>}</TD>
                      <TD className="text-xs text-fg-muted">{new Date(l.updatedAt).toLocaleDateString()}{l.updatedBy ? ` · ${l.updatedBy}` : ''}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : <EmptyState icon={<FileText className="size-5" />} title="No offer letters" description="Make one on Add employee (Review step), or start one here." />}
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Templates" description="Your letter as each new one starts from it: letterhead, wording and clauses. Changing a template never changes letters already made." />
          <CardBody>
            <Table aria-label="Offer letter templates">
              <THead><TR><TH>Template</TH><TH>Title</TH><TH>Letterhead</TH><TH>Signed by</TH><TH>Letters</TH><TH /></TR></THead>
              <TBody>
                {templates.map((t) => (
                  <TR key={t.id}>
                    <TD><span className="font-medium">{t.name}</span> {t.isDefault && <Badge tone="info">Default</Badge>} {t.archived && <Badge>Archived</Badge>}</TD>
                    <TD>{t.title}</TD>
                    <TD className="text-xs">{t.design.letterhead ? 'PDF letterhead' : t.design.header ? 'Header picture' : 'Company name'}{t.design.importedFrom ? <div className="text-fg-subtle">From {t.design.importedFrom}</div> : null}</TD>
                    <TD>{[t.signatoryName, t.signatoryTitle].filter(Boolean).join(', ') || '—'}</TD>
                    <TD>{t.letters}</TD>
                    <TD className="text-right"><Button type="button" size="sm" variant="secondary" onClick={() => setEditing(t)}>Edit</Button></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardBody>
        </Card>
      )}

      <Dialog open={open !== null} onClose={close} size="xl" title={open === 'new' ? 'New offer letter' : open ? `Offer letter ${open.code}` : ''}
        description="Change the details, salary breakdown and clauses, preview the PDF on your letterhead, and send it to the employee with their welcome email.">
        {open !== null && <OfferLetterEditor key={open === 'new' ? 'new' : open.id} templates={templates} letter={open === 'new' ? null : open} currency={currency} />}
      </Dialog>
      {editing !== null && <TemplateDialog key={editing === 'new' ? 'new' : editing.id} template={editing === 'new' ? null : editing} report={report} onClose={() => { setEditing(null); setReport(undefined); router.refresh(); }} />}
      {importing && <ImportWordDialog onClose={() => { setImporting(false); router.refresh(); }} onOpen={(t, r) => { setImporting(false); setReport({ linked: r.linked, unlinked: r.unlinked }); setEditing(t); }} />}
    </div>
  );
}

