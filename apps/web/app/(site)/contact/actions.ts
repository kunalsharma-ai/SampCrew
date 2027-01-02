'use server';
import { websiteEnquiryInput } from '@crew/contracts';
import { headers } from 'next/headers';

const API_URL = process.env.CREW_API_URL ?? 'http://localhost:4000';

export type EnquiryResult = { ok: true } | { ok: false; message: string; fieldErrors?: Record<string, string> };

/** Sends the contact form to the API, which stores it for the SampCrew team (Console > Website > Enquiries). */
export async function sendEnquiryAction(input: unknown): Promise<EnquiryResult> {
  const parsed = websiteEnquiryInput.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0] ?? 'form')] ??= i.message;
    return { ok: false, message: 'Please check the highlighted fields.', fieldErrors };
  }
  const h = await headers();
  try {
    const res = await fetch(`${API_URL}/api/v1/public/website/enquiries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': h.get('x-forwarded-for') ?? '', 'user-agent': h.get('user-agent') ?? '' },
      body: JSON.stringify(parsed.data),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 429) return { ok: false, message: 'Too many messages from here. Please try again in a few minutes.' };
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string; fieldErrors?: Record<string, string> } | null;
      return { ok: false, message: body?.message ?? 'We could not send your message. Please try again.', fieldErrors: body?.fieldErrors };
    }
    return { ok: true };
  } catch {
    return { ok: false, message: 'We could not reach SampCrew just now. Please try again in a moment.' };
  }
}
