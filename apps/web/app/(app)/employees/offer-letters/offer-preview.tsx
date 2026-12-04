'use client';
import { offerInlineRuns, type OfferBlock, type OfferTemplateDesignView } from '@crew/contracts';
import { cn } from '@crew/ui';
import { Fragment } from 'react';

/**
 * The letter as it will print, drawn from the same blocks as the PDF (contracts renderOfferBlocks): bold where marked,
 * headings, the salary breakdown table, page breaks and the footer line. The letterhead pictures show in the PDF
 * preview; here a band says where they go.
 */
export function OfferPaper({ title, blocks, design, company, testId = 'offer-letter-preview' }: {
  title: string;
  blocks: OfferBlock[];
  design?: OfferTemplateDesignView | null;
  company?: string;
  testId?: string;
}) {
  const letterhead = design?.letterhead || design?.header;
  return (
    <article className="mx-auto w-full max-w-[44rem] rounded-md border border-border bg-white text-[0.8125rem] leading-relaxed text-slate-900 shadow-sm" data-testid={testId}>
      {letterhead ? (
        <div className="rounded-t-md border-b border-dashed border-slate-300 bg-slate-50 px-6 py-3 text-center text-[0.6875rem] uppercase tracking-wide text-slate-500">
          Your letterhead{design?.letterhead ? ` (${design.letterhead.fileName})` : design?.header ? ` header (${design.header.fileName})` : ''} prints here
        </div>
      ) : design?.showCompanyName !== false && company ? (
        <div className="mx-8 mt-6 border-b border-slate-200 pb-2 text-base font-bold">{company}</div>
      ) : null}
      <div className="px-8 py-6">
        {title && <h4 className="mb-5 text-center text-[0.9375rem] font-bold">{title}</h4>}
        {blocks.map((b, i) => {
          if (b.type === 'gap') return <div key={i} className="h-3" />;
          if (b.type === 'pagebreak') return <div key={i} className="my-5 flex items-center gap-2 text-[0.6875rem] uppercase tracking-wide text-slate-400"><span className="h-px flex-1 bg-slate-200" /> New page <span className="h-px flex-1 bg-slate-200" /></div>;
          if (b.type === 'salary') return <SalaryTable key={i} table={b.table} />;
          return (
            <p key={i} className={cn('whitespace-pre-wrap', b.heading && 'font-bold')}>
              {offerInlineRuns(b.text).map((r, j) => <Fragment key={j}>{r.bold ? <strong>{r.text}</strong> : r.text}</Fragment>)}
            </p>
          );
        })}
      </div>
      {(design?.footerText || design?.footer) && (
        <div className="rounded-b-md border-t border-dashed border-slate-300 bg-slate-50 px-6 py-2 text-center text-[0.6875rem] text-slate-500">
          {design.footerText && <div className="whitespace-pre-wrap">{design.footerText}</div>}
          {design.footer && <div className="uppercase tracking-wide">Footer picture ({design.footer.fileName}) prints here</div>}
        </div>
      )}
    </article>
  );
}

function SalaryTable({ table }: { table: Extract<OfferBlock, { type: 'salary' }>['table'] }) {
  const last = table.sections.filter((s) => s.kind !== 'deduction').at(-1);
  return (
    <table className="my-2 w-full border-collapse text-[0.75rem]" data-testid="offer-salary-table">
      <thead><tr className="bg-teal-50"><th className="border border-slate-200 px-2 py-1 text-left">Component</th><th className="border border-slate-200 px-2 py-1 text-right">Monthly</th><th className="border border-slate-200 px-2 py-1 text-right">Annual</th></tr></thead>
      <tbody>
        {table.sections.map((s) => (
          <Fragment key={s.kind}>
            <tr className="bg-slate-50"><td colSpan={3} className="border border-slate-200 px-2 py-1 font-semibold">{s.title}</td></tr>
            {s.rows.map((r) => <tr key={r.label}><td className="border border-slate-200 py-1 pl-5 pr-2">{r.label}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{r.monthly}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{r.annual}</td></tr>)}
            {s.total && <tr className="font-semibold"><td className="border border-slate-200 px-2 py-1">{s.total.label}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{s.total.monthly}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{s.total.annual}</td></tr>}
            {s === last && <tr className="bg-teal-50 font-bold"><td className="border border-slate-200 px-2 py-1">Total cost to company (CTC)</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{table.ctc.monthly}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{table.ctc.annual}</td></tr>}
          </Fragment>
        ))}
        {table.takeHome && <tr className="bg-slate-50 font-semibold"><td className="border border-slate-200 px-2 py-1">Estimated take-home</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{table.takeHome.monthly}</td><td className="border border-slate-200 px-2 py-1 text-right tabular-nums">{table.takeHome.annual}</td></tr>}
      </tbody>
    </table>
  );
}

/** The real PDF (on the letterhead) in the page. */
export function PdfFrame({ src, title }: { src: string; title: string }) {
  return <iframe title={title} src={`${src}#view=FitH`} className="h-[70vh] w-full rounded-md border border-border bg-bg-subtle" data-testid="offer-pdf-frame" />;
}
