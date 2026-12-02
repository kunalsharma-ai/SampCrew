'use client';
import type { InviteDelivery } from '@crew/contracts';
import { Alert, Badge, Button, Card, CardBody, CardHeader, Checkbox } from '@crew/ui';
import { Mail, Send } from 'lucide-react';
import Link from '@/components/app-link';
import { useEffect, useState, useTransition } from 'react';
import { DeliveryChoice } from '../../employees/hire-parts';
import { DocumentPicker, type PickedDocuments } from '../../onboarding-documents/document-picker';
import type { AssignOptions } from '../../onboarding-documents/types';
import { bulkInviteAction, importedPeopleAction, type ImportedPerson } from '../actions';

type Result = Awaited<ReturnType<typeof bulkInviteAction>>;

/**
 * After an employee import (Add Employee redesign, 1 December 2026): send the welcome email with a temporary password to
 * the people just added, to their work email, personal email or both, and ask each for the onboarding documents ticked.
 */
export function InviteImported({ jobId, onboardingOptions }: { jobId: string; onboardingOptions: AssignOptions | null }) {
  const [people, setPeople] = useState<ImportedPerson[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deliverTo, setDeliverTo] = useState<InviteDelivery>('work');
  const [docs, setDocs] = useState<PickedDocuments>({ templateId: null, itemIds: onboardingOptions?.items.filter((i) => i.requirement === 'mandatory').map((i) => i.id) ?? [] });
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    void importedPeopleAction(jobId).then((r) => {
      if (!r.ok || !r.data) { setPeople([]); return; }
      setPeople(r.data);
      // Everyone with a work email and no login yet starts ticked.
      setPicked(new Set(r.data.filter((p) => p.workEmail && !p.membershipId).map((p) => p.id)));
    });
  }, [jobId]);

  if (people === null) return <Card><CardBody><p className="text-[0.8125rem] text-fg-subtle">Loading the people this import added…</p></CardBody></Card>;
  if (!people.length) return null;
  const ready = people.filter((p) => picked.has(p.id));
  const noPersonal = deliverTo !== 'work' ? ready.filter((p) => !p.hasPersonalEmail).length : 0;
  const send = () => start(async () => {
    setResult(await bulkInviteAction({ employeeIds: [...picked], deliverTo, documentItemIds: docs.itemIds }));
    const r = await importedPeopleAction(jobId);
    if (r.ok && r.data) setPeople(r.data);
  });

  return (
    <Card data-testid="invite-imported">
      <CardHeader title="Send invitations" description="A welcome email to each person with their sign-in name (the work email), a temporary password, how to sign in and the documents to upload." />
      <CardBody className="grid gap-5">
        {result && (result.ok && result.data ? (
          <div data-testid="invite-result"><Alert tone={result.data.failed ? 'warning' : 'success'} title={`${result.data.sent} ${result.data.sent === 1 ? 'invitation' : 'invitations'} sent${result.data.failed ? `, ${result.data.failed} not sent` : ''}`}>
            {!result.data.mailReady && <p>Email is not set up for your company yet: the emails wait until it is. Set it up in Settings &gt; Email.</p>}
            {result.data.results.filter((x) => !x.ok).length > 0 && <ul className="mt-1 list-disc pl-5">{result.data.results.filter((x) => !x.ok).map((x) => <li key={x.employeeId}><strong>{x.name ?? 'Someone'}</strong>: {x.message}</li>)}</ul>}
          </Alert></div>
        ) : <Alert tone="danger">{result.ok ? 'Nothing was sent' : result.message}</Alert>)}
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[0.8125rem] font-medium">{picked.size} of {people.length} people selected</p>
            <div className="flex gap-3 text-xs">
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => setPicked(new Set(people.filter((p) => p.workEmail).map((p) => p.id)))}>Select all with a work email</button>
              <button type="button" className="text-fg-subtle hover:text-danger" onClick={() => setPicked(new Set())}>Clear</button>
            </div>
          </div>
          <div className="grid max-h-72 grid-cols-1 gap-1 overflow-y-auto rounded-xl border border-border p-2 sm:grid-cols-2" data-testid="invite-people">
            {people.map((p) => (
              <div key={p.id} className="flex items-start justify-between gap-2 rounded-lg px-2 py-1 hover:bg-bg-subtle">
                <Checkbox label={`${p.displayName} (${p.employeeCode})`} description={[p.workEmail ?? 'No work email: cannot be invited', p.hasPersonalEmail ? 'personal email on file' : 'no personal email'].join(' · ')} checked={picked.has(p.id)} disabled={!p.workEmail}
                  onChange={(e) => setPicked((cur) => { const n = new Set(cur); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n; })} />
                {p.invitedAt ? <Badge tone="success">Invited</Badge> : p.membershipId ? <Badge tone="neutral">Has a login</Badge> : null}
              </div>
            ))}
          </div>
        </div>
        <DeliveryChoice value={deliverTo} onChange={setDeliverTo} workEmail="each person's work email" personalEmail="each person's personal email" />
        {noPersonal > 0 && <p className="-mt-3 text-xs text-warning">{noPersonal} of the people selected have no personal email: their invitation is not sent until one is added, or send it to the work email.</p>}
        {onboardingOptions && (
          <div className="grid gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Documents to ask each person for</h4>
            <DocumentPicker options={onboardingOptions} value={docs} onChange={setDocs} plain />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} loading={pending} disabled={!picked.size} data-testid="send-invitations"><Send className="size-4" aria-hidden /> Send {picked.size} {picked.size === 1 ? 'invitation' : 'invitations'}</Button>
          <Link href={`/employees?importId=${jobId}`} className="inline-flex items-center gap-1 text-[0.8125rem] text-accent hover:underline"><Mail className="size-3.5" /> Invite people one by one from their profiles</Link>
        </div>
      </CardBody>
    </Card>
  );
}
