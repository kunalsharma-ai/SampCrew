'use client';
import { WEBSITE_ENQUIRY_SIZES, WEBSITE_ENQUIRY_TOPIC_LABELS, WEBSITE_ENQUIRY_TOPICS } from '@crew/contracts';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { sendEnquiryAction } from './actions';

/** The contact form. Answers are stored for the SampCrew team; the page and campaign tags are kept for conversion reports. */
export function ContactForm() {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  if (done) {
    return (
      <div className="sx-form" role="status" data-testid="enquiry-sent">
        <CircleCheck aria-hidden style={{ width: 40, height: 40, color: '#16a34a' }} />
        <h2 className="sx-h3">Thank you. Your message is with the SampCrew team.</h2>
        <p style={{ color: 'var(--muted-dark)', margin: 0 }}>We will reply to the email you gave us. If you already use SampCrew, you can also sign in and open Help &amp; Support.</p>
      </div>
    );
  }
  return (
    <form
      className="sx-form"
      noValidate
      data-testid="enquiry-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const q = new URLSearchParams(window.location.search);
        const utm: Record<string, string> = {};
        for (const k of ['source', 'medium', 'campaign', 'term', 'content']) { const v = q.get(`utm_${k}`); if (v) utm[k] = v.slice(0, 120); }
        const input = {
          name: String(f.get('name') ?? ''), email: String(f.get('email') ?? ''), company: String(f.get('company') ?? ''), phone: String(f.get('phone') ?? ''),
          companySize: String(f.get('companySize') ?? '') || undefined, topic: String(f.get('topic') ?? 'demo'), message: String(f.get('message') ?? ''),
          page: `${window.location.pathname}${document.referrer ? ` (from ${document.referrer.slice(0, 200)})` : ''}`.slice(0, 300), utm,
          website: String(f.get('website') ?? ''), consent: f.get('consent') === 'on' ? true : false,
        };
        setError(null); setFe({});
        start(async () => {
          const r = await sendEnquiryAction(input);
          if (r.ok) {
            setDone(true);
            (window as unknown as { dataLayer?: unknown[] }).dataLayer?.push({ event: 'generate_lead', form: 'contact', topic: input.topic });
          } else { setError(r.message); setFe(r.fieldErrors ?? {}); }
        });
      }}
    >
      {error && <p className="sx-alert sx-alert-bad" role="alert">{error}</p>}
      <div className="sx-form-2">
        <label>Full name<input name="name" autoComplete="name" required aria-invalid={!!fe.name} />{fe.name && <span className="sx-err">{fe.name}</span>}</label>
        <label>Work email<input name="email" type="email" autoComplete="email" required aria-invalid={!!fe.email} />{fe.email && <span className="sx-err">{fe.email}</span>}</label>
      </div>
      <div className="sx-form-2">
        <label>Company<input name="company" autoComplete="organization" required aria-invalid={!!fe.company} />{fe.company && <span className="sx-err">{fe.company}</span>}</label>
        <label>Phone (optional)<input name="phone" type="tel" autoComplete="tel" /></label>
      </div>
      <div className="sx-form-2">
        <label>Company size
          <select name="companySize" defaultValue=""><option value="">Choose</option>{WEBSITE_ENQUIRY_SIZES.map((s) => <option key={s} value={s}>{s} employees</option>)}</select>
        </label>
        <label>I would like
          <select name="topic" defaultValue="demo">{WEBSITE_ENQUIRY_TOPICS.map((t) => <option key={t} value={t}>{WEBSITE_ENQUIRY_TOPIC_LABELS[t]}</option>)}</select>
        </label>
      </div>
      <label>Message (optional)<textarea name="message" maxLength={3000} placeholder="Tell us about your company and what you would like to manage in SampCrew." /></label>
      <label className="sx-hp" aria-hidden>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      <label className="sx-check"><input type="checkbox" name="consent" required /> <span>I agree that SampCrew may contact me about this enquiry, as described in the <a href="/privacy-policy" style={{ color: '#b83280', fontWeight: 600 }}>privacy policy</a>.</span></label>
      {fe.consent && <span className="sx-err">{fe.consent}</span>}
      <button type="submit" className="sx-btn sx-btn-primary" disabled={pending} style={{ justifySelf: 'start' }}>{pending ? 'Sending…' : <>Send message <ArrowRight aria-hidden /></>}</button>
    </form>
  );
}
