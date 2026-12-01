import { ANNOUNCEMENT_THEME_SPECS, type AnnouncementTheme, htmlToText } from '@crew/contracts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface PostEmailInput {
  title: string;
  summary: string;
  html: string | null;
  body: string;
  theme: AnnouncementTheme;
  categoryLabel: string;
  publisherName: string | null;
  companyName: string;
  /** Where the post opens in the Web Portal. */
  link: string;
  /** Pictures sent inside the email (cover and body), by file id. */
  coverFileId: string | null;
  inlineImageIds: string[];
  /** Attachments that are attached to the email, and those too big to attach (linked instead). */
  attached: { name: string; size: number }[];
  linkedOnly: { name: string; size: number }[];
  requiresAck: boolean;
}

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * The email copy of an announcement: a designed header in the announcement's theme (a solid colour first, for mail
 * apps that do not show gradients), the cover picture, the subject and summary, the body with its pictures (sent
 * inside the email as cid: parts, so they show without loading anything from outside), the attachments and a button
 * to open it in SampCrew. Tables only and inline styles, which every mail app shows.
 */
export function postEmail(p: PostEmailInput): { html: string; text: string } {
  const theme = ANNOUNCEMENT_THEME_SPECS[p.theme] ?? ANNOUNCEMENT_THEME_SPECS.none;
  const [c0, c1, c2] = theme.colors;
  const inline = new Set(p.inlineImageIds);
  const body = (p.html ?? `<p>${esc(p.body).replace(/\n/g, '<br>')}</p>`)
    .replace(/<img\b([^>]*?)src="\/announcement-files\/([0-9a-f-]{36})(?:\?view=1)?"([^>]*?)\s*\/?>/g, (_m, a: string, id: string, b: string) =>
      inline.has(id) ? `<img${a}src="cid:img-${id}"${b} style="max-width:100%;height:auto;border-radius:8px">` : '')
    .replace(/<table>/g, '<table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#e5e7eb;width:100%;font-size:14px">')
    .replace(/<th>/g, '<th style="background:#f3f4f6;text-align:left">')
    .replace(/<blockquote>/g, `<blockquote style="margin:12px 0;padding:8px 14px;border-left:4px solid ${c1};background:#f9fafb;color:#374151">`)
    .replace(/<hr \/>/g, '<hr style="border:0;border-top:1px solid #e5e7eb;margin:16px 0">');
  const files = [...p.attached.map((f) => `📎 ${esc(f.name)} <span style="color:#6b7280">(${size(f.size)}, attached)</span>`), ...p.linkedOnly.map((f) => `📎 ${esc(f.name)} <span style="color:#6b7280">(${size(f.size)}, open it in SampCrew)</span>`)];
  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 0;font-family:Segoe UI,Helvetica,Arial,sans-serif">
<tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb">
<tr><td bgcolor="${c1}" style="background:${c1};background-image:linear-gradient(125deg,${c0} 0%,${c1} 55%,${c2} 100%);padding:28px 32px;color:#ffffff">
<div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.85">${esc(p.companyName)} · ${esc(p.categoryLabel)}</div>
<div style="font-size:26px;line-height:1.25;font-weight:700;margin-top:8px">${esc(p.title)} <span style="font-size:24px">${theme.motif}</span></div>
${p.summary ? `<div style="font-size:15px;line-height:1.5;margin-top:8px;opacity:0.95">${esc(p.summary)}</div>` : ''}
</td></tr>
${p.coverFileId ? `<tr><td><img src="cid:cover-${p.coverFileId}" alt="" width="640" style="display:block;width:100%;height:auto"></td></tr>` : ''}
<tr><td style="padding:24px 32px;color:#111827;font-size:15px;line-height:1.6">${body}</td></tr>
${files.length ? `<tr><td style="padding:0 32px 16px"><div style="border-top:1px solid #e5e7eb;padding-top:12px;font-size:13px;line-height:1.8">${files.join('<br>')}</div></td></tr>` : ''}
<tr><td style="padding:8px 32px 28px">
<a href="${esc(p.link)}" style="display:inline-block;background:${c1};color:#ffffff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px">${p.requiresAck ? 'Open and acknowledge in SampCrew' : 'Open in SampCrew'}</a>
${p.publisherName ? `<div style="color:#6b7280;font-size:12px;margin-top:14px">Posted by ${esc(p.publisherName)}</div>` : ''}
</td></tr>
</table>
<div style="color:#9ca3af;font-size:11px;margin-top:12px">Sent by your HR team through SampCrew.</div>
</td></tr></table>`;
  const text = [
    p.title, p.summary, '', p.html ? htmlToText(p.html) : p.body, '',
    ...[...p.attached, ...p.linkedOnly].map((f) => `Attachment: ${f.name}`),
    `${p.requiresAck ? 'Open and acknowledge' : 'Open'} it in SampCrew: ${p.link}`, '', '--', 'Sent by your HR team through SampCrew.',
  ].filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
  return { html, text };
}
