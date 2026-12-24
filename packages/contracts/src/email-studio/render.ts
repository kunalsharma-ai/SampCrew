import type { StudioDesignKey } from './catalog';
import { studioDesign, type StudioDesign } from './designs';
import type { StudioBlock, StudioBrand } from './schemas';
import { fillHtml, fillText, studioEscape as esc, studioValue, type StudioVars } from './variables';

export interface StudioRenderInput {
  design: StudioDesignKey;
  useBrandColours?: boolean;
  subject: string;
  preheader?: string;
  blocks: readonly StudioBlock[];
  /** Own HTML instead of blocks (custom HTML permission). */
  html?: string | null;
  vars: StudioVars;
  brand: StudioBrand;
  /** Where the illustrations are served (…/email-studio/art). */
  artBaseUrl: string;
  /** What SampCrew wrote for this activity, as HTML (the "SampCrew message" block). */
  messageHtml?: string | null;
  unsubscribeUrl?: string | null;
  /** Why the person gets this email, in the footer. */
  footerNote?: string | null;
}

export interface StudioRendered {
  subject: string;
  html: string;
  text: string;
}

const TONES: Record<string, { bg: string; fg: string; dark: string }> = {
  success: { bg: '#dcfce7', fg: '#166534', dark: '#16a34a' },
  warning: { bg: '#fef3c7', fg: '#92400e', dark: '#d97706' },
  danger: { bg: '#fee2e2', fg: '#991b1b', dark: '#dc2626' },
  info: { bg: '#dbeafe', fg: '#1e40af', dark: '#2563eb' },
  neutral: { bg: '#e5e7eb', fg: '#374151', dark: '#6b7280' },
};

const FONTS: Record<string, string> = {
  modern: "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif",
  classic: "Arial,'Helvetica Neue',Helvetica,sans-serif",
  serif: "Georgia,'Times New Roman',serif",
  rounded: "'Trebuchet MS','Segoe UI',Arial,sans-serif",
};

/** Text with **bold**, *italic*, [label](link) and line breaks, after the variables are filled and escaped. */
export function inlineMarkup(raw: string, vars: StudioVars, linkColour: string): string {
  let s = fillHtml(raw, vars);
  s = s.replace(
    /\[([^\]]{1,200})\]\(((?:https?:\/\/|mailto:|tel:)[^)\s]{1,1500})\)/g,
    (_, label: string, href: string) => `<a href="${href}" style="color:${linkColour};text-decoration:underline">${label}</a>`,
  );
  s = s.replace(/\*\*([^*]{1,500})\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\n]{1,300})\*/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<"]{4,1500})/g, (_, pre: string, href: string) => `${pre}<a href="${href}" style="color:${linkColour};text-decoration:underline">${href}</a>`);
  return s;
}

const paragraphs = (raw: string, vars: StudioVars, d: StudioDesign, size: number, align: string, colour: string) =>
  raw
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;font-size:${size}px;line-height:1.6;color:${colour};text-align:${align}">${inlineMarkup(p, vars, d.link ?? d.accent).replace(/\n/g, '<br>')}</p>`)
    .join('');

/** A link value that is safe in href: a filled variable must still be a web, mail or phone link. */
function href(raw: string | undefined, vars: StudioVars): string {
  const v = fillText(raw ?? '', vars).trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(v) ? esc(v) : '';
}

/** White or near-black text, whichever reads better on a colour (#rrggbb). */
export function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111827' : '#ffffff';
}

/** Issue #199: the colour of each part chosen in Branding, over the design (after the brand colours). */
function applyColours(d: StudioDesign, brand: StudioBrand): StudioDesign {
  const c = brand.colours ?? {};
  const out: StudioDesign = { ...d };
  if (c.header) Object.assign(out, { header: d.header === 'dark' ? 'dark' : 'band', headerBg: c.header, headerText: readableOn(c.header), stripes: undefined });
  if (c.background) Object.assign(out, { page: c.background, pageGradient: undefined });
  if (c.card) Object.assign(out, { card: c.card });
  if (c.heading) Object.assign(out, { heading: c.heading });
  if (c.text) Object.assign(out, { text: c.text });
  if (c.button) Object.assign(out, { buttonBg: c.button });
  if (c.link) Object.assign(out, { link: c.link });
  if (c.footer) Object.assign(out, { footerBg: c.footer, footerText: readableOn(c.footer) === '#ffffff' ? '#e5e7eb' : '#4b5563' });
  return out;
}

function applyBrand(base: StudioDesign, brand: StudioBrand, use: boolean): StudioDesign {
  return applyColours(applyBrandColours(base, brand, use), brand);
}

function applyBrandColours(base: StudioDesign, brand: StudioBrand, use: boolean): StudioDesign {
  const font = brand.font ? FONTS[brand.font]! : null;
  const d = { ...base, ...(font ? { font, headingFont: brand.font === 'serif' ? FONTS.serif! : font } : {}) };
  if (!use || !brand.primary) return d;
  const second = brand.secondary ?? brand.primary;
  const darkHeader = base.header === 'band' || base.header === 'gradient';
  return {
    ...d,
    accent: brand.primary,
    accent2: second,
    heading: base.key === 'dark_premium' ? base.heading : brand.primary,
    ...(darkHeader ? { headerBg: brand.primary } : {}),
    stripes: base.stripes ? [brand.primary, second, ...base.stripes.slice(2)] : undefined,
  };
}

function button(label: string, link: string, d: StudioDesign, align: string, colour?: string): string {
  if (!link) return '';
  const bg = colour ?? d.buttonBg ?? d.accent;
  const radius = d.button === 'pill' ? 999 : d.button === 'square' ? 0 : 8;
  const outline = d.button === 'outline';
  const gradient = d.button === 'pill' && !colour && !d.buttonBg && d.accent2 !== d.accent ? `background-image:linear-gradient(135deg,${bg},${d.accent2});` : '';
  const cell = outline ? `border:2px solid ${bg};border-radius:${radius}px;` : `background-color:${bg};${gradient}border-radius:${radius}px;`;
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="${align}" style="margin:6px ${align === 'center' ? 'auto' : '0'} 18px"><tr><td ${outline ? '' : `bgcolor="${bg}"`} style="${cell}mso-padding-alt:12px 26px">` +
    `<a href="${link}" target="_blank" style="display:inline-block;padding:13px 28px;font-family:${d.font};font-size:15px;font-weight:bold;line-height:1.2;color:${outline ? bg : d.buttonBg ? readableOn(d.buttonBg) : d.accentText};text-decoration:none;border-radius:${radius}px">${label}</a></td></tr></table>`
  );
}

function block(b: StudioBlock, d: StudioDesign, ctx: StudioRenderInput, pad: string): string {
  const v = ctx.vars;
  const row = (inner: string, extra = '') => `<tr><td class="sc-pad" style="padding:${pad};${extra}">${inner}</td></tr>`;
  switch (b.type) {
    case 'hero': {
      const src = b.imageUrl ? href(b.imageUrl, v) : b.art ? `${ctx.artBaseUrl}/${b.art}.png` : '';
      if (!src) return '';
      const title = b.title ? `<div style="font-family:${d.headingFont};font-size:22px;font-weight:bold;color:${d.heading};margin-top:12px">${fillHtml(b.title, v)}</div>` : '';
      const sub = b.subtitle ? `<div style="font-size:14px;color:${d.muted};margin-top:6px">${fillHtml(b.subtitle, v)}</div>` : '';
      return `<tr><td align="center" bgcolor="${d.heroBg}" style="background-color:${d.heroBg};padding:26px 24px 22px;text-align:center"><img src="${src}" width="${b.imageUrl ? 552 : 240}" alt="" style="display:block;margin:0 auto;border:0;outline:none;width:100%;max-width:${b.imageUrl ? 552 : 240}px;height:auto">${title}${sub}</td></tr><tr><td style="height:24px;font-size:0;line-height:0">&nbsp;</td></tr>`;
    }
    case 'heading': {
      const size = b.size === 's' ? 17 : b.size === 'm' ? 20 : 24;
      return row(
        `<h1 style="margin:0;font-family:${d.headingFont};font-size:${size}px;line-height:1.3;font-weight:bold;color:${d.heading};text-align:${b.align}">${fillHtml(b.text, v)}</h1>`,
        'padding-bottom:10px',
      );
    }
    case 'text':
      return row(paragraphs(b.text, v, d, b.size, b.align, d.text), 'padding-bottom:2px');
    case 'message': {
      const m = ctx.messageHtml ?? (v.message ? paragraphs(String(v.message), {}, d, 15, 'left', d.text) : '');
      if (!m) return '';
      return row(`<div style="font-size:15px;line-height:1.6;color:${d.text}">${m}</div>`, 'padding-bottom:4px');
    }
    case 'button': {
      const link = href(b.url, v);
      return link ? row(button(fillHtml(b.label, v), link, d, b.align, b.colour), 'padding-top:6px;padding-bottom:0') : '';
    }
    case 'info': {
      const rows = b.rows
        .map(
          (r, i) =>
            `<tr><td style="padding:9px 14px;font-size:13px;color:${d.muted};width:40%;${i ? `border-top:1px solid ${d.border};` : ''}">${fillHtml(r.label, v)}</td><td style="padding:9px 14px;font-size:14px;font-weight:bold;color:${d.text};${i ? `border-top:1px solid ${d.border};` : ''}">${fillHtml(r.value, v)}</td></tr>`,
        )
        .join('');
      const title = b.title ? `<div style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:${d.muted};margin:0 0 8px">${fillHtml(b.title, v)}</div>` : '';
      return row(
        `${title}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${d.infoBg}" style="background-color:${d.infoBg};border:1px solid ${d.border};border-radius:${Math.min(d.radius, 12)}px;border-collapse:separate">${rows}</table>`,
        'padding-bottom:16px',
      );
    }
    case 'status': {
      const t = TONES[b.tone]!;
      return row(
        `<span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${t.bg};color:${t.fg};font-size:12px;font-weight:bold;letter-spacing:.04em;text-transform:uppercase">&#9679;&nbsp;${fillHtml(b.label, v)}</span>`,
        'padding-bottom:12px',
      );
    }
    case 'progress': {
      const n = Math.max(0, Math.min(100, Math.round(Number(fillText(b.value, v).replace(/[^0-9.]/g, '')) || 0)));
      return row(
        `<div style="font-size:13px;color:${d.muted};margin-bottom:6px">${fillHtml(b.label, v)}: <strong style="color:${d.text}">${n}%</strong></div>` +
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate"><tr>` +
          (n > 0
            ? `<td width="${n}%" height="10" bgcolor="${d.accent}" style="background-color:${d.accent};border-radius:999px 0 0 999px;font-size:0;line-height:0;${n === 100 ? 'border-radius:999px;' : ''}">&nbsp;</td>`
            : '') +
          (n < 100 ? `<td height="10" bgcolor="${d.border}" style="background-color:${d.border};border-radius:${n ? '0 999px 999px 0' : '999px'};font-size:0;line-height:0">&nbsp;</td>` : '') +
          '</tr></table>',
        'padding-bottom:16px',
      );
    }
    case 'divider':
      return b.style === 'space'
        ? row('&nbsp;', 'padding-top:4px;padding-bottom:4px;font-size:0;line-height:0')
        : row(`<div style="border-top:${b.style === 'dots' ? '2px dotted' : '1px solid'} ${d.border};font-size:0;line-height:0">&nbsp;</div>`, 'padding-top:8px;padding-bottom:14px');
    case 'image': {
      const src = href(b.url, v);
      if (!src) return '';
      const img = `<img src="${src}" width="${b.width}" alt="${esc(fillText(b.alt, v))}" style="display:block;border:0;outline:none;width:100%;max-width:${b.width}px;height:auto;margin:${b.align === 'center' ? '0 auto' : b.align === 'right' ? '0 0 0 auto' : '0'}">`;
      const link = b.link ? href(b.link, v) : '';
      return row(link ? `<a href="${link}" target="_blank">${img}</a>` : img, 'padding-bottom:16px');
    }
    case 'columns': {
      const w = Math.floor(100 / b.columns.length);
      const cells = b.columns
        .map((c) => {
          const img =
            c.imageUrl && href(c.imageUrl, v) ? `<img src="${href(c.imageUrl, v)}" width="160" alt="" style="display:block;border:0;width:100%;max-width:160px;height:auto;margin:0 0 10px">` : '';
          return `<td class="sc-col" width="${w}%" valign="top" style="padding:0 8px 12px;vertical-align:top">${img}<div style="font-family:${d.headingFont};font-size:15px;font-weight:bold;color:${d.heading};margin:0 0 6px">${fillHtml(c.title, v)}</div><div style="font-size:14px;line-height:1.55;color:${d.text}">${inlineMarkup(c.text, v, d.link ?? d.accent).replace(/\n/g, '<br>')}</div></td>`;
        })
        .join('');
      return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>`, 'padding-left:16px;padding-right:16px;padding-bottom:6px');
    }
    case 'callout': {
      const t = TONES[b.tone]!;
      return row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="${t.bg}" style="background-color:${t.bg};border-left:4px solid ${t.dark};border-radius:6px;padding:14px 16px;font-size:14px;line-height:1.55;color:${t.fg}">${inlineMarkup(b.text, v, t.fg).replace(/\n/g, '<br>')}</td></tr></table>`,
        'padding-bottom:16px',
      );
    }
    case 'spacer':
      return `<tr><td style="height:${b.height}px;font-size:0;line-height:0">&nbsp;</td></tr>`;
    case 'signature': {
      const brand = ctx.brand;
      const img = brand.signatureUrl ? `<img src="${esc(brand.signatureUrl)}" width="180" alt="" style="display:block;border:0;width:100%;max-width:180px;height:auto;margin:6px 0">` : '';
      const textSig = brand.signatureText ? inlineMarkup(brand.signatureText, v, d.link ?? d.accent).replace(/\n/g, '<br>') : `Regards,<br><strong>${esc(studioValue(v, 'company_name'))}</strong>`;
      return row(`<div style="font-size:14px;line-height:1.6;color:${d.text};margin-top:4px">${textSig}</div>${img}`, 'padding-top:10px;padding-bottom:18px');
    }
    case 'social': {
      const links = Object.entries(ctx.brand.socials).filter(([, u]) => u && /^https?:\/\//.test(u));
      if (!links.length) return '';
      const names: Record<string, string> = { website: 'Website', linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X', youtube: 'YouTube' };
      return row(
        links
          .map(
            ([k, u]) =>
              `<a href="${esc(u!)}" target="_blank" style="display:inline-block;margin:0 6px 6px 0;padding:6px 12px;border-radius:999px;border:1px solid ${d.border};color:${d.accent};font-size:12px;font-weight:bold;text-decoration:none">${names[k] ?? k}</a>`,
          )
          .join(''),
        'padding-bottom:12px;text-align:center',
      );
    }
  }
}

function header(d: StudioDesign, brand: StudioBrand, vars: StudioVars): string {
  const name = esc(studioValue(vars, 'company_name'));
  const align = brand.logoAlign;
  if (brand.headerMode === 'letterhead' && brand.letterheadUrl)
    return `<tr><td style="padding:0;font-size:0;line-height:0"><img src="${esc(brand.letterheadUrl)}" width="600" alt="${name}" style="display:block;border:0;width:100%;max-width:600px;height:auto"></td></tr>`;
  if (brand.headerMode === 'image' && brand.headerUrl)
    return `<tr><td style="padding:0;font-size:0;line-height:0"><img src="${esc(brand.headerUrl)}" width="600" alt="${name}" style="display:block;border:0;width:100%;max-width:600px;height:auto"></td></tr>`;
  const logo = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" width="${brand.logoWidth}" alt="${name}" style="display:${align === 'center' ? 'block' : 'inline-block'};border:0;outline:none;height:auto;width:100%;max-width:${brand.logoWidth}px;${align === 'center' ? 'margin:0 auto' : ''}">`
    : '';
  const title = `<span style="font-family:${d.headingFont};font-size:${logo ? 14 : 19}px;font-weight:bold;letter-spacing:.01em;color:${d.headerText}">${logo ? (brand.tagline ? esc(brand.tagline) : '') : name}</span>`;
  const inner = logo ? `${logo}${brand.tagline ? `<div style="margin-top:6px">${title}</div>` : ''}` : title;
  const stripe = (d.stripes ?? []).map((c) => `<td height="6" bgcolor="${c}" style="background-color:${c};font-size:0;line-height:0">&nbsp;</td>`).join('');
  switch (d.header) {
    case 'gradient':
      return `<tr><td class="sc-pad" align="${align}" bgcolor="${d.headerBg}" style="background-color:${d.headerBg};background-image:linear-gradient(135deg,${d.headerBg} 0%,${d.accent2} 100%);padding:26px 32px;text-align:${align}">${inner}</td></tr>`;
    case 'band':
    case 'dark':
      return `<tr><td class="sc-pad" align="${align}" bgcolor="${d.headerBg}" style="background-color:${d.headerBg};padding:22px 32px;text-align:${align};${d.header === 'dark' ? `border-bottom:3px solid ${d.accent};` : ''}">${inner}</td></tr>`;
    case 'centered':
      return `<tr><td class="sc-pad" align="center" style="padding:34px 32px 18px;text-align:center">${logo || title}${logo && brand.tagline ? `<div style="margin-top:8px">${title}</div>` : ''}<div style="width:48px;border-top:2px solid ${d.accent};margin:18px auto 0;font-size:0;line-height:0">&nbsp;</div></td></tr>`;
    case 'stripes':
      return `<tr><td style="padding:0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${stripe}</tr></table></td></tr><tr><td class="sc-pad" align="${align}" style="padding:22px 32px 6px;text-align:${align}">${inner}</td></tr>`;
    default:
      return `<tr><td class="sc-pad" align="${align}" style="padding:22px 32px;text-align:${align};border-bottom:1px solid ${d.border}">${inner}</td></tr>`;
  }
}

function footer(d: StudioDesign, ctx: StudioRenderInput): string {
  const b = ctx.brand;
  const v = ctx.vars;
  const lines = [
    b.footerText ? inlineMarkup(b.footerText, v, d.footerText).replace(/\n/g, '<br>') : '',
    [esc(studioValue(v, 'company_name')), b.address ? esc(b.address) : ''].filter(Boolean).join(' · '),
    [
      b.phone ? esc(b.phone) : '',
      b.email ? `<a href="mailto:${esc(b.email)}" style="color:${d.footerText}">${esc(b.email)}</a>` : '',
      b.website ? `<a href="${esc(b.website)}" style="color:${d.footerText}">${esc(b.website.replace(/^https?:\/\//, ''))}</a>` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    b.registration ? esc(b.registration) : '',
    ctx.footerNote ? esc(ctx.footerNote) : '',
    ctx.unsubscribeUrl ? `<a href="${esc(ctx.unsubscribeUrl)}" style="color:${d.footerText};text-decoration:underline">Unsubscribe from these emails</a>` : '',
  ].filter(Boolean);
  const img = b.footerUrl ? `<img src="${esc(b.footerUrl)}" width="600" alt="" style="display:block;border:0;width:100%;max-width:600px;height:auto">` : '';
  const note = b.disclaimer?.trim() ? `<div style="margin-top:12px;font-size:10.5px;line-height:1.5;font-style:italic;opacity:.85">${inlineMarkup(b.disclaimer, v, d.footerText).replace(/\n/g, '<br>')}</div>` : '';
  return `${img ? `<tr><td style="padding:0;font-size:0;line-height:0">${img}</td></tr>` : ''}<tr><td class="sc-pad" bgcolor="${d.footerBg}" style="background-color:${d.footerBg};padding:20px 32px 24px;font-size:12px;line-height:1.6;color:${d.footerText};text-align:center">${lines.join('<br>')}${note}</td></tr>`;
}

/** The finished email: subject, HTML and a plain-text copy. */
export function renderStudioEmail(ctx: StudioRenderInput): StudioRendered {
  const d = applyBrand(studioDesign(ctx.design), ctx.brand, Boolean(ctx.useBrandColours));
  const subject = fillText(ctx.subject, ctx.vars).replace(/\s+/g, ' ').trim().slice(0, 300) || studioValue(ctx.vars, 'notice_title');
  const pre = fillText(ctx.preheader ?? '', ctx.vars).trim();
  const pad = '0 32px 14px';
  const body = ctx.html
    ? `<tr><td style="padding:0">${fillHtml(ctx.html.replace(/\{\{\s*message\s*\}\}/g, '\u0000MSG\u0000'), ctx.vars).replace('\u0000MSG\u0000', ctx.messageHtml ?? '')}</td></tr>`
    : [
        ctx.blocks.find((b) => !b.hidden)?.type === 'hero' ? '' : `<tr><td style="height:${d.header === 'centered' ? 10 : 28}px;font-size:0;line-height:0">&nbsp;</td></tr>`,
        ...ctx.blocks.filter((b) => !b.hidden).map((b) => block(b, d, ctx, pad)),
      ].join('');
  const banner = ctx.brand.bannerUrl
    ? `<tr><td style="padding:0;font-size:0;line-height:0"><img src="${esc(ctx.brand.bannerUrl)}" width="600" alt="" style="display:block;border:0;width:100%;max-width:600px;height:auto"></td></tr>`
    : '';
  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="${d.key === 'dark_premium' ? 'dark' : 'light'}"><meta name="supported-color-schemes" content="${d.key === 'dark_premium' ? 'dark' : 'light'}">
<title>${esc(subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><style>body,table,td,a,h1,p,span,div{font-family:Arial,Helvetica,sans-serif!important}</style><![endif]-->
<style>
body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
table{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0}img{-ms-interpolation-mode:bicubic}a{text-decoration:none}
@media only screen and (max-width:620px){.sc-card{width:100%!important;border-radius:0!important}.sc-pad{padding-left:20px!important;padding-right:20px!important}.sc-col{display:block!important;width:100%!important;padding:0 0 14px!important}.sc-outer{padding:0!important}h1{font-size:21px!important}}
</style>
</head>
<body style="margin:0;padding:0;background-color:${d.page}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${esc(pre)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${d.page}" style="background-color:${d.page};${d.pageGradient ? `background-image:${d.pageGradient};` : ''}">
<tr><td class="sc-outer" align="center" style="padding:28px 12px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" align="center"><tr><td><![endif]-->
<table role="presentation" class="sc-card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${d.card}" style="width:600px;max-width:600px;background-color:${d.card};border:1px solid ${d.border};border-radius:${d.radius}px;overflow:hidden;font-family:${d.font};color:${d.text}">
${header(d, ctx.brand, ctx.vars)}
${banner}
${body}
${footer(d, ctx)}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
  return { subject, html, text: plainText(ctx) };
}

/** The plain-text copy every email carries next to the HTML (and that text-only clients show). */
export function plainText(ctx: Pick<StudioRenderInput, 'blocks' | 'vars' | 'brand' | 'unsubscribeUrl' | 'html'> & { messageText?: string | null }): string {
  const v = ctx.vars;
  const strip = (s: string) => s.replace(/\*\*|(^|\s)\*/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
  const out: string[] = [];
  for (const b of ctx.html ? [] : ctx.blocks.filter((x) => !x.hidden)) {
    if (b.type === 'heading') out.push(fillText(b.text, v).toUpperCase());
    else if (b.type === 'text' || b.type === 'callout') out.push(strip(fillText(b.text, v)));
    else if (b.type === 'message' && (ctx.messageText ?? v.message)) out.push(String(ctx.messageText ?? v.message));
    else if (b.type === 'status') out.push(`[${fillText(b.label, v)}]`);
    else if (b.type === 'info') out.push(b.rows.map((r) => `${fillText(r.label, v)}: ${fillText(r.value, v)}`).join('\n'));
    else if (b.type === 'progress') out.push(`${fillText(b.label, v)}: ${fillText(b.value, v)}%`);
    else if (b.type === 'button') {
      const u = fillText(b.url, v);
      if (/^https?:/.test(u)) out.push(`${fillText(b.label, v)}: ${u}`);
    } else if (b.type === 'columns') out.push(b.columns.map((c) => `${fillText(c.title, v)}\n${strip(fillText(c.text, v))}`).join('\n\n'));
    else if (b.type === 'signature') out.push(ctx.brand.signatureText ? strip(fillText(ctx.brand.signatureText, v)) : `Regards,\n${studioValue(v, 'company_name')}`);
  }
  if (ctx.html) out.push(String(ctx.messageText ?? v.message ?? ''));
  out.push('--', [studioValue(v, 'company_name'), ctx.brand.address].filter(Boolean).join(', '));
  if (ctx.brand.disclaimer?.trim()) out.push(ctx.brand.disclaimer.trim());
  if (ctx.unsubscribeUrl) out.push(`Unsubscribe: ${ctx.unsubscribeUrl}`);
  return out.filter((x) => x.trim()).join('\n\n');
}

/** The inner part of a finished HTML email (its body), to place inside a design. */
export function innerBody(html: string): string {
  const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return (m ? m[1]! : html).trim();
}
