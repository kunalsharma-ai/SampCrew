'use server';
import { headers } from 'next/headers';

/**
 * Issue #197: an error in the browser (no server digest) still gets a support reference. The Web Portal's server log
 * keeps the reference with the page and the error, so support can find what happened from the code the person shares.
 */
export async function reportPageErrorAction(input: { reference: string; message: string; stack?: string; path?: string }) {
  const reference = String(input.reference).replace(/[^A-Za-z0-9-]/g, '').slice(0, 40);
  const path = String(input.path ?? '').slice(0, 300);
  const agent = (await headers()).get('user-agent')?.slice(0, 200) ?? '';
  console.error(`[page-error] reference=${reference} path=${path} message=${String(input.message).slice(0, 500)} agent=${agent}\n${String(input.stack ?? '').slice(0, 2000)}`);
  return { ok: true };
}
