import { z } from 'zod';
import { ANNOUNCEMENT_CATEGORIES, ANNOUNCEMENT_PRIORITIES, ANNOUNCEMENT_THEMES, type AnnouncementCategory, type AnnouncementTheme } from './schemas/helpdesk';

/**
 * Rich announcements (1 December 2026, Kunal): an announcement reads like a full post, not a small card. It has a
 * subject, a short summary, a cover (a picture, or a designed banner in one of the themes below), a rich body that
 * keeps the formatting of a pasted template (headings, colours, tables, pictures), attachments, and it can also go
 * out as an email. Super Workspace and HR Workspace start from ready templates (Diwali, Holi, Christmas ...) or their
 * own. Shared by the API (cleaning, email), the Web Portal (editor, post view) and the phone app (post view).
 */

// Themes: the designed banner shown when an announcement has no cover picture (and behind the title when it has one).


export interface AnnouncementThemeSpec {
  label: string;
  /** Three gradient stops, dark enough everywhere for white text (checked by a test). */
  colors: [string, string, string];
  /** A big decoration on the banner. */
  motif: string;
}

/** Each theme's banner. "none" uses the member's own theme colours on screen and the company blue in email. */
export const ANNOUNCEMENT_THEME_SPECS: Record<AnnouncementTheme, AnnouncementThemeSpec> = {
  none: { label: 'Plain', colors: ['#3730a3', '#4f46e5', '#6d28d9'], motif: '📣' },
  diwali: { label: 'Diwali lights', colors: ['#5b0a1f', '#a3261a', '#b45309'], motif: '🪔' },
  festive: { label: 'Festive colours', colors: ['#86198f', '#be185d', '#c2410c'], motif: '🎉' },
  celebration: { label: 'Celebration', colors: ['#4c1d95', '#7e22ce', '#be185d'], motif: '🎊' },
  holiday: { label: 'Holiday', colors: ['#0c4a6e', '#0369a1', '#0f766e'], motif: '🏖️' },
  winter: { label: 'Christmas and winter', colors: ['#14532d', '#166534', '#991b1b'], motif: '🎄' },
  company: { label: 'Company news', colors: ['#1e1b4b', '#3730a3', '#1d4ed8'], motif: '🏢' },
  wellbeing: { label: 'Wellbeing', colors: ['#064e3b', '#047857', '#0f766e'], motif: '🌿' },
  safety: { label: 'Safety and alerts', colors: ['#7f1d1d', '#b91c1c', '#b45309'], motif: '⚠️' },
};

export const themeGradient = (t: AnnouncementTheme | null | undefined, angle = 125) => {
  const c = ANNOUNCEMENT_THEME_SPECS[t ?? 'none']?.colors ?? ANNOUNCEMENT_THEME_SPECS.none.colors;
  return `linear-gradient(${angle}deg, ${c[0]} 0%, ${c[1]} 55%, ${c[2]} 100%)`;
};

// Cleaning rich text --------------------------------------------------------------------------------------------

/** Tags an announcement body keeps (anything else is unwrapped to its text; scripts and styles are dropped). */
export const POST_TAGS = [
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'mark', 'small', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
  'blockquote', 'a', 'div', 'span', 'hr', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'pre', 'code',
] as const;

/** Pictures in the body are files uploaded to SampCrew; outside pictures are dropped (they could track readers). */
export const POST_IMAGE_SRC = /^\/announcement-files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\?view=1)?$/;
const IMAGE_SRC_ANYWHERE = /\/announcement-files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

/** The uploaded pictures a body shows, in order, each once. */
export function postImageIds(html: string | null | undefined): string[] {
  return [...new Set([...(html ?? '').matchAll(IMAGE_SRC_ANYWHERE)].map((m) => m[1]!))];
}

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  maroon: '#800000', navy: '#000080', teal: '#008080', gray: '#808080', grey: '#808080', silver: '#c0c0c0', gold: '#ffd700', pink: '#ffc0cb',
  crimson: '#dc143c', darkred: '#8b0000', darkgreen: '#006400', darkblue: '#00008b', magenta: '#ff00ff', fuchsia: '#ff00ff', cyan: '#00ffff',
  lime: '#00ff00', olive: '#808000', brown: '#a52a2a', indigo: '#4b0082', violet: '#ee82ee', coral: '#ff7f50', tomato: '#ff6347', salmon: '#fa8072',
  orangered: '#ff4500', darkorange: '#ff8c00', goldenrod: '#daa520', khaki: '#f0e68c', lightyellow: '#ffffe0', lightblue: '#add8e6', lightgreen: '#90ee90',
  lightpink: '#ffb6c1', lavender: '#e6e6fa', beige: '#f5f5dc', ivory: '#fffff0', windowtext: '#000000', royalblue: '#4169e1', seagreen: '#2e8b57',
};

/** A CSS colour as [r, g, b] (hex, rgb(), rgba() or a common name), or null when it is not one of those. */
export function parseColor(value: string): [number, number, number] | null {
  const v = value.trim().toLowerCase();
  const hex = NAMED[v] ?? v;
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(hex);
  if (m) {
    const h = m[1]!.length === 3 ? m[1]!.split('').map((c) => c + c).join('') : m[1]!;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(?:0?\.\d+|1|0|1\.0+)\s*)?\)$/.exec(v);
  if (m) {
    const rgb = [Number(m[1]), Number(m[2]), Number(m[3])] as [number, number, number];
    return rgb.every((n) => n <= 255) ? rgb : null;
  }
  return null;
}

/** Relative luminance (0 black to 1 white), as WCAG defines it. */
function rgbLuminance([r, g, b]: [number, number, number]): number {
  const ch = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

const hex = ([r, g, b]: [number, number, number]) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;

/**
 * The inline styles a body keeps, so a pasted template keeps its look but stays readable in light, dark and colourful
 * themes: text colours that are neither near black nor near white (those come from the source document's own page
 * and would vanish on the other theme), light highlight colours (shown with dark text), alignment, bold, italic,
 * underline and a font size between 12 and 32 pixels. Everything else (fonts, margins, positions, url()) is dropped.
 */
export function cleanPostStyle(style: string | null | undefined): string {
  if (!style) return '';
  const out: string[] = [];
  for (const decl of style.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).replace(/!important/i, '').trim().toLowerCase();
    if (!value || /url\(|expression|javascript:|[<>"]/.test(value)) continue;
    if (prop === 'color') {
      const c = parseColor(value);
      if (c && rgbLuminance(c) > 0.04 && rgbLuminance(c) < 0.8) out.push(`color:${hex(c)}`);
    } else if (prop === 'background-color' || prop === 'background') {
      const c = parseColor(value);
      if (c && rgbLuminance(c) > 0.35 && rgbLuminance(c) < 0.95) out.push(`background-color:${hex(c)}`);
    } else if (prop === 'text-align') {
      if (['left', 'right', 'center', 'justify'].includes(value)) out.push(`text-align:${value}`);
    } else if (prop === 'font-weight') {
      if (value === 'bold' || value === 'bolder' || (/^\d{3}$/.test(value) && Number(value) >= 600)) out.push('font-weight:700');
    } else if (prop === 'font-style') {
      if (value === 'italic') out.push('font-style:italic');
    } else if (prop === 'text-decoration' || prop === 'text-decoration-line') {
      if (value.includes('underline')) out.push('text-decoration:underline');
      else if (value.includes('line-through')) out.push('text-decoration:line-through');
    } else if (prop === 'font-size') {
      const m = /^(\d+(?:\.\d+)?)(px|pt|em|rem)$/.exec(value);
      if (m) {
        const px = Number(m[1]) * (m[2] === 'pt' ? 4 / 3 : m[2] === 'px' ? 1 : 16);
        if (px >= 12 && px <= 48) out.push(`font-size:${Math.round(Math.min(px, 32))}px`);
      }
    }
  }
  return [...new Set(out)].join(';');
}

// Input ---------------------------------------------------------------------------------------------------------

/** A saved template (Super Workspace and HR Workspace keep their own beside the ready ones). */
export const announcementTemplateInput = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(''),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(300).default(''),
  html: z.string().max(300_000).refine((h) => h.replace(/<[^>]+>/g, '').trim().length > 0 || /<img\b/i.test(h), { message: 'Write the message' }),
  category: z.enum(ANNOUNCEMENT_CATEGORIES).default('general'),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).default('normal'),
  theme: z.enum(ANNOUNCEMENT_THEMES).default('none'),
  coverFileId: z.uuid().nullable().default(null),
});
export type AnnouncementTemplateInput = z.infer<typeof announcementTemplateInput>;

export interface AnnouncementTemplate {
  /** "builtin:<key>" for a ready template, else the saved template's id. */
  id: string;
  builtIn: boolean;
  /** Festivals and occasions, Company and HR, or the workspace's own. */
  group: 'occasions' | 'company' | 'saved';
  name: string;
  description: string;
  title: string;
  summary: string;
  html: string;
  category: AnnouncementCategory;
  priority: 'normal' | 'important' | 'urgent';
  theme: AnnouncementTheme;
  coverFileId: string | null;
  coverHref?: string | null;
  createdByName?: string | null;
  updatedAt?: string | null;
}

// Ready templates -----------------------------------------------------------------------------------------------

const t = (
  key: string, group: 'occasions' | 'company', name: string, description: string, theme: AnnouncementTheme, category: AnnouncementCategory,
  title: string, summary: string, html: string, priority: 'normal' | 'important' | 'urgent' = 'normal',
): AnnouncementTemplate => ({ id: `builtin:${key}`, builtIn: true, group, name, description, title, summary, html: html.replace(/\n\s*/g, ''), category, priority, theme, coverFileId: null });

const centre = (s: string) => `<p style="text-align:center">${s}</p>`;

/**
 * Ready templates. Square-bracketed parts ([date], [time] ...) are for the writer to fill in. Each one keeps only
 * formatting the body allows, so what the writer sees in the editor is what people see.
 */
export const ANNOUNCEMENT_TEMPLATES: AnnouncementTemplate[] = [
  t('diwali', 'occasions', 'Diwali wishes and holidays', 'Wishes, office holidays, celebration plan and safety tips', 'diwali', 'celebration',
    'Happy Diwali from all of us! 🪔', 'Office holidays, our Diwali celebration and a few tips for a safe festival.', `
    <h2 style="text-align:center">May this Diwali light up your home with joy ✨</h2>
    ${centre('Dear team, as homes fill with diyas, rangoli and sweets, we wish you and your family a <b>happy, safe and prosperous Diwali</b>. Thank you for the energy you bring every day.')}
    <hr>
    <h3>🗓️ Office holidays</h3>
    <table><thead><tr><th>Day</th><th>Date</th><th>Office</th></tr></thead><tbody>
    <tr><td>Dhanteras</td><td>[date]</td><td>Open (leave early at 4 pm)</td></tr>
    <tr><td>Diwali (Lakshmi Puja)</td><td>[date]</td><td><b>Closed</b></td></tr>
    <tr><td>Govardhan Puja</td><td>[date]</td><td><b>Closed</b></td></tr>
    <tr><td>Bhai Dooj</td><td>[date]</td><td>Optional holiday</td></tr>
    </tbody></table>
    <h3>🎉 Our office celebration</h3>
    <ul><li><b>When:</b> [date], from [time]</li><li><b>Where:</b> [place]</li><li><b>What:</b> rangoli contest, diya painting, best ethnic dress, sweets and a surprise or two</li></ul>
    <p>Teams can register for the rangoli contest with <b>[name]</b> by <b>[date]</b>.</p>
    <h3>🧯 Celebrate safely</h3>
    <ul><li>Keep a bucket of water or sand close when lighting diyas and crackers.</li><li>Choose green crackers and keep the noise down after 10 pm.</li><li>Keep pets and little ones away from fireworks.</li></ul>
    <blockquote>Wishing you light, laughter and lots of mithai. Shubh Deepavali!</blockquote>
    <p>Warm wishes,<br><b>[Your name]</b><br>[Team]</p>`),
  t('holi', 'occasions', 'Holi celebration', 'Colours, office plan and a safe, skin-friendly Holi', 'festive', 'celebration',
    'Happy Holi! Let’s celebrate the festival of colours 🌈', 'Our Holi celebration plan, the office holiday and tips for a safe Holi.', `
    <h2 style="text-align:center">Rang barse! Happy Holi 🎨</h2>
    ${centre('May your life be as bright as the colours of Holi. Here is how we are celebrating together.')}
    <h3>🗓️ Holiday</h3><p>The office is closed on <b>[date]</b> for Holi.</p>
    <h3>🎉 Office celebration</h3>
    <ul><li><b>When:</b> [date], [time]</li><li><b>Where:</b> [place]</li><li>Organic colours, thandai, gujiya and music</li></ul>
    <h3>🌿 Play safe</h3>
    <ul><li>Use herbal colours and oil your hair and skin first.</li><li>Ask before you colour someone.</li><li>Keep your phone and laptop in a zip bag.</li></ul>
    <p>With warm wishes,<br><b>[Your name]</b></p>`),
  t('christmas', 'occasions', 'Christmas and year-end', 'Wishes, Secret Santa, office closure over the holidays', 'winter', 'celebration',
    'Merry Christmas and happy holidays! 🎄', 'Secret Santa, our year-end party and who is around over the holidays.', `
    <h2 style="text-align:center">Merry Christmas! 🎅</h2>
    ${centre('Thank you for a wonderful year. We wish you and your loved ones a joyful Christmas and a restful break.')}
    <h3>🎁 Secret Santa</h3><p>Sign up with <b>[name]</b> by <b>[date]</b>. Gift budget: <b>[amount]</b>. Gifts are exchanged at the party.</p>
    <h3>🥳 Year-end party</h3><ul><li><b>When:</b> [date], [time]</li><li><b>Where:</b> [place]</li><li>Dress code: something red or green!</li></ul>
    <h3>🗓️ Over the holidays</h3><p>The office is closed from <b>[date]</b> to <b>[date]</b>. For anything urgent, contact <b>[name, phone]</b>.</p>
    <p>Season’s greetings,<br><b>[Your name]</b></p>`),
  t('new-year', 'occasions', 'New Year wishes', 'A warm welcome to the new year with what is coming', 'celebration', 'celebration',
    'Happy New Year [year]! 🎆', 'Thank you for the year gone by, and a look at what is ahead.', `
    <h2 style="text-align:center">Here’s to a brilliant [year]! 🥂</h2>
    ${centre('Thank you for everything you made possible last year. We are excited about what we will build together next.')}
    <h3>🌟 Looking back</h3><ul><li>[Highlight 1]</li><li>[Highlight 2]</li><li>[Highlight 3]</li></ul>
    <h3>🚀 Looking ahead</h3><ul><li>[Plan 1]</li><li>[Plan 2]</li></ul>
    <p>Wishing you health, happiness and success,<br><b>[Your name]</b></p>`),
  t('eid', 'occasions', 'Eid Mubarak', 'Eid wishes and the office holiday', 'wellbeing', 'celebration',
    'Eid Mubarak! 🌙', 'Warm Eid wishes and the office holiday.', `
    <h2 style="text-align:center">Eid Mubarak 🌙✨</h2>
    ${centre('May this Eid bring peace, happiness and prosperity to you and your family.')}
    <p>The office is closed on <b>[date]</b> for Eid. Colleagues observing the festival can also take an optional holiday on <b>[date]</b>.</p>
    <p>Warm wishes,<br><b>[Your name]</b></p>`),
  t('independence-day', 'occasions', 'Independence Day', 'Flag hoisting, holiday and celebration', 'festive', 'event',
    'Happy Independence Day! 🇮🇳', 'Join us for the flag hoisting, and the office holiday.', `
    <h2 style="text-align:center">Jai Hind! 🇮🇳</h2>
    ${centre('Let us celebrate the spirit of freedom together.')}
    <h3>🏳️ Flag hoisting</h3><ul><li><b>When:</b> [date], [time]</li><li><b>Where:</b> [place]</li><li>Dress code: white or tricolour</li></ul>
    <p>The office is closed for the rest of the day.</p>
    <p>Regards,<br><b>[Your name]</b></p>`),
  t('republic-day', 'occasions', 'Republic Day', 'Republic Day wishes and holiday', 'company', 'holiday',
    'Happy Republic Day! 🇮🇳', 'Republic Day wishes and the office holiday.', `
    <h2 style="text-align:center">Happy Republic Day 🇮🇳</h2>
    ${centre('Celebrating the constitution that unites us.')}
    <p>The office is closed on <b>[date]</b>. A short flag hoisting is at <b>[time]</b> at <b>[place]</b> for everyone in town.</p>
    <p>Regards,<br><b>[Your name]</b></p>`),
  t('office-holiday', 'occasions', 'Office holiday or closure', 'Any holiday or closure, with who to call for urgent work', 'holiday', 'holiday',
    'Office closed on [date] for [reason]', 'The office is closed; here is who to contact for anything urgent.', `
    <h2>🏖️ The office is closed on [date]</h2>
    <p>Our offices will be closed on <b>[date]</b> for <b>[reason]</b>. We reopen on <b>[date]</b> at the usual time.</p>
    <table><thead><tr><th>Team</th><th>Urgent contact</th><th>Phone</th></tr></thead><tbody>
    <tr><td>IT</td><td>[name]</td><td>[phone]</td></tr><tr><td>Facilities</td><td>[name]</td><td>[phone]</td></tr><tr><td>HR</td><td>[name]</td><td>[phone]</td></tr>
    </tbody></table>
    <p>Enjoy the break!<br><b>[Your name]</b></p>`),
  t('birthdays', 'occasions', 'Birthdays and work anniversaries', 'Celebrate this month’s birthdays and anniversaries', 'celebration', 'celebration',
    'Celebrating our [month] stars 🎂', 'Birthdays and work anniversaries this month. Join us for cake!', `
    <h2 style="text-align:center">🎂 Happy birthday and happy anniversary! 🎉</h2>
    <h3>🎈 Birthdays</h3><ul><li><b>[Name]</b>, [date]</li><li><b>[Name]</b>, [date]</li></ul>
    <h3>🏆 Work anniversaries</h3><ul><li><b>[Name]</b>, [N] years</li><li><b>[Name]</b>, [N] years</li></ul>
    <p>Join us for cake on <b>[date]</b> at <b>[time]</b> in <b>[place]</b>.</p>`),
  t('welcome', 'company', 'Welcome new joiners', 'Introduce new colleagues to everyone', 'celebration', 'general',
    'Please welcome our new colleagues! 👋', 'Say hello to the people who joined us this week.', `
    <h2>👋 Welcome aboard!</h2>
    <p>We are delighted to welcome our new colleagues. Please say hello and help them settle in.</p>
    <table><thead><tr><th>Name</th><th>Role</th><th>Team</th><th>Location</th></tr></thead><tbody>
    <tr><td><b>[Name]</b></td><td>[Role]</td><td>[Team]</td><td>[Location]</td></tr>
    <tr><td><b>[Name]</b></td><td>[Role]</td><td>[Team]</td><td>[Location]</td></tr>
    </tbody></table>
    <blockquote>Fun fact: [something about them]</blockquote>`),
  t('town-hall', 'company', 'Town hall or event invite', 'Agenda, time, place and how to join', 'company', 'event',
    'You’re invited: [event] on [date]', 'Agenda, timing and how to join. Bring your questions!', `
    <h2>📅 [Event name]</h2>
    <ul><li><b>Date:</b> [date]</li><li><b>Time:</b> [time]</li><li><b>Where:</b> [place] or online at [link]</li></ul>
    <h3>Agenda</h3>
    <ol><li>Welcome and highlights, [speaker]</li><li>Business update, [speaker]</li><li>Awards and recognition</li><li>Open questions</li></ol>
    <p>Send your questions to <b>[name]</b> in advance, or ask on the day.</p>`, 'important'),
  t('achievement', 'company', 'Achievement or award', 'Celebrate a team or person’s win', 'celebration', 'celebration',
    'Congratulations to [name or team]! 🏆', 'A big win worth celebrating together.', `
    <h2 style="text-align:center">🏆 A big congratulations!</h2>
    ${centre('We are proud to share that <b>[name or team]</b> has [achievement].')}
    <h3>Why it matters</h3><p>[A few lines on the impact.]</p>
    <blockquote>“[A quote from the team or a leader]”</blockquote>
    <p>Please join us in congratulating them!</p>`),
  t('policy-update', 'company', 'Policy update', 'What changes, from when, and what people need to do', 'company', 'policy',
    'Update to our [policy name]', 'What is changing from [date] and what you need to do.', `
    <h2>📘 What is changing</h2>
    <p>From <b>[date]</b>, our <b>[policy name]</b> changes as follows:</p>
    <table><thead><tr><th>Before</th><th>From [date]</th></tr></thead><tbody><tr><td>[old rule]</td><td>[new rule]</td></tr><tr><td>[old rule]</td><td>[new rule]</td></tr></tbody></table>
    <h3>What you need to do</h3><ol><li>Read the attached policy.</li><li>Acknowledge this announcement.</li><li>Ask HR if anything is unclear.</li></ol>`, 'important'),
  t('safety', 'company', 'Safety notice or drill', 'A fire drill, an alert or safety reminder', 'safety', 'safety',
    'Safety notice: [topic]', 'Please read this safety notice and follow the steps.', `
    <h2>⚠️ [Topic]</h2>
    <p><b>When:</b> [date and time]<br><b>Where:</b> [place]</p>
    <h3>What to do</h3><ol><li>[Step 1]</li><li>[Step 2]</li><li>[Step 3]</li></ol>
    <p><b>Assembly point:</b> [place]. Fire wardens: [names].</p>`, 'urgent'),
  t('it-maintenance', 'company', 'IT maintenance', 'Planned downtime and what to expect', 'company', 'it',
    'Planned IT maintenance on [date]', '[System] is unavailable for a short time; plan your work around it.', `
    <h2>🛠️ Planned maintenance</h2>
    <table><tbody><tr><th>System</th><td>[system]</td></tr><tr><th>From</th><td>[date, time]</td></tr><tr><th>Until</th><td>[date, time]</td></tr><tr><th>Impact</th><td>[what will not work]</td></tr></tbody></table>
    <p>Please save your work before it starts. Questions? Contact <b>[IT contact]</b>.</p>`, 'important'),
  t('wellness', 'company', 'Wellness or health camp', 'A health check-up, yoga session or wellness week', 'wellbeing', 'benefits',
    'Wellness week: take care of yourself 🌿', 'Free health check-ups, yoga and more this week.', `
    <h2>🌿 Wellness week</h2>
    <ul><li>🩺 <b>Free health check-up</b>, [date], [place]</li><li>🧘 <b>Morning yoga</b>, [days], [time]</li><li>🥗 <b>Nutrition talk</b>, [date], [time]</li></ul>
    <p>Book your slot with <b>[name]</b> by <b>[date]</b>.</p>`),
];

export const templateByKey = (id: string) => ANNOUNCEMENT_TEMPLATES.find((x) => x.id === id) ?? null;
