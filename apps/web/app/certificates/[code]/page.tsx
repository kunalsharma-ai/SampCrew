import type { CertificateVerification } from '@crew/contracts';
import { Card } from '@crew/ui';
import { Award, ShieldAlert, ShieldCheck } from 'lucide-react';
import { notFound } from 'next/navigation';
import { api, ApiError } from '@/lib/api';

const long = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/** The public page behind a certificate's QR code: says whether it is genuine and what it was issued for. */
export default async function CertificateCheckPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9-]{8,40}$/.test(code)) notFound();
  let c: CertificateVerification;
  try {
    c = await api<CertificateVerification>(`/certificates/${encodeURIComponent(code)}`, { auth: false });
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      return (
        <Card className="ln-pop grid justify-items-center gap-3 p-8 text-center" data-testid="certificate-unknown">
          <span className="grid size-14 place-items-center rounded-full bg-danger/10 text-danger"><ShieldAlert className="size-7" aria-hidden /></span>
          <h1 className="text-xl font-semibold">No certificate with this code</h1>
          <p className="text-sm text-fg-muted">Check the code on the certificate and try again. A certificate that cannot be found here was not issued through SampCrew.</p>
        </Card>
      );
    }
    throw e;
  }
  const ok = c.valid;
  return (
    <Card className="ln-pop overflow-hidden" data-testid="certificate-check">
      <div className={ok ? 'bg-gradient-to-br from-emerald-500 to-teal-600 p-6 text-white' : 'bg-gradient-to-br from-rose-500 to-red-600 p-6 text-white'}>
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-full bg-white/20">{ok ? <ShieldCheck className="size-6" aria-hidden /> : <ShieldAlert className="size-6" aria-hidden />}</span>
          <div>
            <h1 className="text-xl font-semibold" data-testid="certificate-status">{ok ? 'Genuine certificate' : 'This certificate was withdrawn'}</h1>
            <p className="text-sm opacity-90">{ok ? `Issued by ${c.companyName}` : `${c.companyName} withdrew it${c.revokedAt ? ` on ${long(c.revokedAt)}` : ''}. It is no longer valid.`}</p>
          </div>
        </div>
      </div>
      <dl className="grid gap-4 p-6 sm:grid-cols-2">
        <div className="sm:col-span-2"><dt className="text-xs text-fg-subtle">Awarded to</dt><dd className="text-2xl font-semibold">{c.employeeName}</dd></div>
        <div className="sm:col-span-2"><dt className="text-xs text-fg-subtle">Course</dt><dd className="inline-flex items-center gap-2 font-medium"><Award className="size-4 text-amber-500" aria-hidden />{c.courseTitle}</dd></div>
        {c.category && <div><dt className="text-xs text-fg-subtle">Category</dt><dd className="font-medium">{c.category}</dd></div>}
        <div><dt className="text-xs text-fg-subtle">Completed on</dt><dd className="font-medium">{long(c.completedOn)}</dd></div>
        {c.scorePercent !== null && <div><dt className="text-xs text-fg-subtle">Score</dt><dd className="font-medium">{c.scorePercent}%</dd></div>}
        <div><dt className="text-xs text-fg-subtle">Certificate ID</dt><dd className="font-mono text-sm">{c.certificateNo}</dd></div>
        <div><dt className="text-xs text-fg-subtle">Issued</dt><dd className="font-medium">{long(c.issuedAt)}</dd></div>
      </dl>
    </Card>
  );
}
