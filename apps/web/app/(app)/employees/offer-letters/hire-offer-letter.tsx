'use client';
import { OFFER_LETTER_STATUS_LABEL, type OfferLetterView, type OfferSalaryLine, type OfferTemplateView } from '@crew/contracts';
import { Badge, Button } from '@crew/ui';
import { ChevronDown, ChevronUp, FileSignature } from 'lucide-react';
import { useEffect, useState } from 'react';
import { offerLettersForDraftAction } from './actions';
import { OfferLetterEditor } from './offer-letter-editor';

/**
 * The offer letter on Add employee's Review step (3 December 2026, Kunal): made from a template with the details of
 * the form, edited, saved as a draft with the hire draft (so a hire finished later finds it again) and downloaded.
 * The wizard links it to the employee when the hire completes.
 */
export function HireOfferLetter({ templates, hireDraftId, prefill, prefillSalary, currency, onLetter }: {
  templates: OfferTemplateView[];
  hireDraftId: string | null;
  prefill: Record<string, string>;
  /** The salary breakdown of the Compensation step, for the letter's salary table. */
  prefillSalary: OfferSalaryLine[];
  currency: string;
  onLetter: (letter: OfferLetterView | null) => void;
}) {
  const [letter, setLetter] = useState<OfferLetterView | null>(null);
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(!hireDraftId);

  // A hire draft resumed later shows the letter started with it.
  useEffect(() => {
    if (!hireDraftId) return;
    let live = true;
    void offerLettersForDraftAction(hireDraftId).then((r) => {
      if (!live) return;
      const found = r.ok && r.data?.length ? r.data.find((l) => !l.employee) ?? null : null;
      setLetter(found);
      onLetter(found);
      setLoaded(true);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hireDraftId]);

  return (
    <section className="rounded-xl border border-border p-4" data-testid="hire-offer-letter">
      <div className="flex flex-wrap items-center gap-2">
        <FileSignature className="size-4 text-fg-muted" aria-hidden />
        <h4 className="text-sm font-semibold">Offer letter</h4>
        {letter ? <><span className="text-xs text-fg-muted">{letter.code}</span><Badge tone={letter.status === 'final' ? 'success' : 'neutral'}>{OFFER_LETTER_STATUS_LABEL[letter.status]}</Badge></> : <span className="text-xs text-fg-subtle">Optional</span>}
        <span className="flex-1" />
        <Button type="button" size="sm" variant="secondary" onClick={() => setOpen((o) => !o)} disabled={!loaded} data-testid="hire-offer-toggle">
          {open ? <><ChevronUp className="size-3.5" aria-hidden /> Hide</> : letter ? <><ChevronDown className="size-3.5" aria-hidden /> Open letter</> : <><ChevronDown className="size-3.5" aria-hidden /> Create offer letter</>}
        </Button>
      </div>
      {!open && <p className="mt-1 text-xs text-fg-muted">{letter ? 'Saved with this hire. Open it to change details, salary or clauses, or preview the PDF. It is attached to the welcome email when you send the invitation.' : 'Make your company offer letter, filled in with the details above: name, designation, reporting manager, joining date and the salary breakdown. Change anything, add clauses, preview the PDF, and send it with the welcome email.'}</p>}
      {open && (
        <div className="mt-3">
          <OfferLetterEditor templates={templates} letter={letter} prefill={prefill} prefillSalary={prefillSalary} hireDraftId={hireDraftId} currency={currency} hideSend
            onSaved={(l) => { setLetter(l); onLetter(l); }} />
        </div>
      )}
    </section>
  );
}
