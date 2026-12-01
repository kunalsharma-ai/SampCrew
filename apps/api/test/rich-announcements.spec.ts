import type { INestApplication } from '@nestjs/common';
import { ANNOUNCEMENT_TEMPLATES, cleanPostStyle } from '@crew/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { postEmail } from '../src/modules/helpdesk/announcement-email';
import { safePostHtml } from '../src/modules/helpdesk/post-html';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

/** Rich announcements (1 December 2026): subject and summary, cover, pictures, pasted templates, templates, email. */
describe('rich announcements', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  const people: Record<string, { email: string; membershipId: string }> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => api(app, tokens[who]);
  const ok = (res: { status: number; body: unknown }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as Record<string, any>;
  };
  const fails = (res: { status: number; body: any }, status: number, code?: string) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    if (code) expect(res.body.error.code).toBe(code);
  };
  const upload = async (name: string, type: string, bytes: Buffer) =>
    ok(await as('hr').post('/announcements/files').attach('file', bytes, { filename: name, contentType: type }), 201) as { id: string; href: string };

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool);
    people.hr = await addMember(pool, t, { roles: ['hr_admin'], name: 'Hana HR' });
    people.asha = await addMember(pool, t, { name: 'Asha' });
    people.bala = await addMember(pool, t, { name: 'Bala' });
    tokens.hr = (await loginWithMfa(app, pool, people.hr.email)).accessToken;
    tokens.asha = (await login(app, people.asha.email)).accessToken;
  });
  afterAll(async () => {
    await app?.close();
  });

  it('keeps a pasted template’s look but nothing that can run, track or vanish in a theme', () => {
    const pasted = `
      <html><head><style>p{color:red}</style><script>alert(1)</script></head><body>
      <h1 style="text-align:center;font-family:Calibri;color:#C00000">Happy Diwali</h1>
      <p class="MsoNormal" style="color:windowtext;margin:0" onclick="steal()">Dear <b style="font-weight:700">team</b>, <span style="color:#ff9900;background:yellow">lights!</span></p>
      <center>Centred line</center>
      <table border="1"><tr><th colspan="2">Day</th></tr><tr><td style="background-color:#ffffff;color:#000">Diwali</td><td>Closed</td></tr></table>
      <img src="https://tracker.example.com/pixel.gif"><img src="/announcement-files/11111111-2222-4333-8444-555555555555" alt="Diyas" width="600" onerror="x()">
      <a href="javascript:alert(1)">bad</a> <a href="https://example.com">good</a>
      <iframe src="https://evil.example.com"></iframe><form><input name="x"></form><svg><script>1</script></svg>
      </body></html>`;
    const clean = safePostHtml(pasted);
    expect(clean).toContain('<h1 style="text-align:center;color:#c00000">Happy Diwali</h1>');
    // Near-black text from the source page is dropped (it would vanish in the dark theme); real colours stay.
    expect(clean).toContain('<p>Dear <b style="font-weight:700">team</b>, <span style="color:#ff9900;background-color:#ffff00">lights!</span></p>');
    expect(clean).toContain('<p style="text-align:center">Centred line</p>');
    expect(clean).toContain('<th colspan="2">Day</th>');
    expect(clean).toContain('<td>Diwali</td>');
    expect(clean).toContain('<img src="/announcement-files/11111111-2222-4333-8444-555555555555?view=1" alt="Diyas" width="600" />');
    expect(clean).toContain('<span>bad</span> <a href="https://example.com" target="_blank" rel="noopener noreferrer">good</a>');
    for (const bad of ['script', 'onclick', 'onerror', 'tracker.example.com', 'javascript:', 'iframe', 'form', 'input', 'svg', 'Calibri', 'MsoNormal', '<style']) expect(clean).not.toContain(bad);
    expect(cleanPostStyle('color:#fff;background-color:#000;font-size:72px;position:absolute')).toBe('');
    expect(cleanPostStyle('font-size:11pt;color:rgb(192, 0, 0)')).toBe('font-size:15px;color:#c00000');
  });

  it('keeps every ready template the same after cleaning, so what HR sees is what people get', () => {
    expect(ANNOUNCEMENT_TEMPLATES.length).toBeGreaterThanOrEqual(12);
    expect(ANNOUNCEMENT_TEMPLATES.find((x) => x.id === 'builtin:diwali')).toMatchObject({ theme: 'diwali', category: 'celebration' });
    const norm = (h: string) => h.replace(/<(br|hr)>/g, '<$1 />');
    for (const tpl of ANNOUNCEMENT_TEMPLATES) expect(safePostHtml(tpl.html), tpl.name).toBe(norm(tpl.html));
  });

  it('publishes a full post: subject, summary, cover, pictures in the body, attachments, theme', async () => {
    fails(await as('asha').post('/announcements').send({ title: 'Hi there', body: 'x' }), 403);
    const cover = await upload('diwali-cover.png', 'image/png', PNG);
    const inline = await upload('diyas.png', 'image/png', PNG);
    const pdf = await upload('holiday-list.pdf', 'application/pdf', Buffer.from('%PDF-1.4 holidays'));
    // The cover must be a picture.
    fails(await as('hr').post('/announcements').send({ title: 'Happy Diwali', html: '<p>Hi</p>', coverFileId: pdf.id }), 400, 'not_a_picture');
    const html = `<h2 style="text-align:center">Happy Diwali</h2><p>Office closed on <b>Friday</b>.</p><img src="${inline.href}" alt="Diyas"><img src="https://x.example.com/a.png">`;
    const id = ok(await as('hr').post('/announcements').send({
      title: 'Happy Diwali from all of us', summary: 'Holidays, the celebration and safety tips.', html, coverFileId: cover.id, theme: 'diwali', fileIds: [pdf.id],
      audience: { all: true }, category: 'celebration',
    }), 201).id;
    const draft = await pool.one('announcements', { id });
    expect(draft).toMatchObject({ summary: 'Holidays, the celebration and safety tips.', theme: 'diwali', cover_file_id: cover.id, image_ids: [inline.id], send_email: false });
    expect(draft!.body_html).toBe(`<h2 style="text-align:center">Happy Diwali</h2><p>Office closed on <b>Friday</b>.</p><img src="/announcement-files/${inline.id}?view=1" alt="Diyas" />`);
    ok(await as('hr').post(`/announcements/${id}/publish`));

    const feed = ok(await as('asha').get('/announcements')) as unknown as Record<string, any>[];
    expect(feed[0]).toMatchObject({ title: 'Happy Diwali from all of us', summary: 'Holidays, the celebration and safety tips.', theme: 'diwali', cover: { id: cover.id, href: `/announcement-files/${cover.id}` } });
    // The phone app shows the cover and pictures with short signed links.
    expect(Object.keys(feed[0]!.media).sort()).toEqual([cover.id, inline.id].sort());
    expect(feed[0]!.media[cover.id]).toMatch(new RegExp(`^/api/v1/files/comm/${cover.id}\\?exp=\\d+&sig=`));
    // People in the audience can open the cover and pictures; another workspace cannot.
    ok(await as('asha').post(`/announcements/files/${inline.id}/link`));
    ok(await as('asha').post(`/announcements/files/${cover.id}/link`));
    const other = await createTenant(pool);
    const stranger = await addMember(pool, other, { name: 'Stranger' });
    fails(await api(app, (await login(app, stranger.email)).accessToken).post(`/announcements/files/${inline.id}/link`), 404);

    // After publishing, a new cover or summary is a new version; changing the theme is not.
    const base = { title: 'Happy Diwali from all of us', summary: 'Holidays, the celebration and safety tips.', html, coverFileId: cover.id, fileIds: [pdf.id], audience: { all: true }, category: 'celebration' as const };
    expect(ok(await as('hr').put(`/announcements/${id}`).send({ ...base, theme: 'festive' })).version).toBe(1);
    expect(ok(await as('hr').put(`/announcements/${id}`).send({ ...base, theme: 'festive', summary: 'Updated plan.' })).version).toBe(2);
    await expect(pool.update('announcements', { id }, { $set: { cover_file_id: null } })).rejects.toThrow(/cannot be reworded/);
  });

  it('a post can be a picture only, such as a festival poster', async () => {
    const poster = await upload('poster.png', 'image/png', PNG);
    const id = ok(await as('hr').post('/announcements').send({ title: 'Holi poster', summary: 'Rang barse!', html: `<img src="/announcement-files/${poster.id}">`, audience: { all: true } }), 201).id;
    expect(await pool.one('announcements', { id })).toMatchObject({ body: 'Rang barse!', image_ids: [poster.id] });
  });

  it('emails the post to the audience with its pictures inside and attachments attached, once per version', async () => {
    const cover = await upload('cover.png', 'image/png', PNG);
    const pdf = await upload('plan.pdf', 'application/pdf', Buffer.from('%PDF-1.4 plan'));
    const id = ok(await as('hr').post('/announcements').send({
      title: 'Town hall on Friday', summary: 'Agenda and how to join.', html: '<p>See you there!</p>', coverFileId: cover.id, theme: 'company', fileIds: [pdf.id],
      audience: { membershipIds: [people.asha!.membershipId, people.bala!.membershipId] }, sendEmail: true, priority: 'urgent', requiresAck: true,
    }), 201).id;
    ok(await as('hr').post(`/announcements/${id}/publish`));
    const rows = await pool.find('announcement_emails', { announcement_id: id });
    expect(rows.map((r) => r.address).sort()).toEqual([people.asha!.email, people.bala!.email].sort());
    const msg = (await pool.one('email_messages', { id: rows[0]!.email_message_id }))!;
    expect(msg).toMatchObject({ subject: 'Town hall on Friday', template: 'communication.announcement' });
    expect(msg.html_body).toContain(`cid:cover-${cover.id}`);
    expect(msg.html_body).toContain('Open and acknowledge in SampCrew');
    expect(msg.attachments.map((a: { filename: string; cid?: string }) => [a.filename, a.cid ?? null])).toEqual([['cover.png', `cover-${cover.id}`], ['plan.pdf', null]]);
    // The urgent notification does not send a second, plain email.
    expect(await pool.count('email_messages', { to_email: people.asha!.email, template: { $ne: 'communication.announcement' }, subject: /Town hall/ })).toBe(0);
    // Sending again reaches only people not yet emailed this version.
    expect(ok(await as('hr').post(`/announcements/${id}/email`)).emailed).toBe(0);
    await pool.update('email_messages', { id: rows[0]!.email_message_id }, { $set: { status: 'skipped', last_error: 'Email delivery is not set up' } });
    const detail = ok(await as('hr').get(`/announcements/manage/${id}`));
    expect(detail.emailCounts).toMatchObject({ queued: 1, not_sent: 1 });
    expect(detail.people.every((p: { email: unknown }) => p.email)).toBe(true);
    fails(await as('asha').post(`/announcements/${id}/email`), 403);
  });

  it('builds a designed email with a solid colour first and pictures as cid parts', () => {
    const e = postEmail({
      title: 'Diwali <wishes>', summary: 'Lights', html: '<p>Hi</p><img src="/announcement-files/11111111-2222-4333-8444-555555555555?view=1" alt="x" /><table><tr><th>A</th></tr></table>', body: 'Hi', theme: 'diwali',
      categoryLabel: 'Celebration', publisherName: 'Hana HR', companyName: 'Acme', link: 'https://app.example.com/announcements/1', coverFileId: null,
      inlineImageIds: ['11111111-2222-4333-8444-555555555555'], attached: [{ name: 'a.pdf', size: 2048 }], linkedOnly: [{ name: 'big.zip', size: 30_000_000 }], requiresAck: false,
    });
    expect(e.html).toContain('bgcolor="#a3261a"');
    expect(e.html).toContain('Diwali &lt;wishes&gt;');
    expect(e.html).toContain('src="cid:img-11111111-2222-4333-8444-555555555555"');
    expect(e.html).toContain('big.zip');
    expect(e.text).toContain('Open it in SampCrew: https://app.example.com/announcements/1');
  });

  it('lets Super Workspace and HR Workspace keep their own templates beside the ready ones', async () => {
    const list = ok(await as('hr').get('/announcements/templates')) as unknown as { id: string; builtIn: boolean }[];
    expect(list.some((x) => x.id === 'builtin:diwali')).toBe(true);
    fails(await as('asha').get('/announcements/templates'), 403);
    const cover = await upload('sweets.png', 'image/png', PNG);
    const id = ok(await as('hr').post('/announcements/templates').send({
      name: 'Our Diwali', title: 'Happy Diwali, Acme family!', summary: 'Sweets at 4 pm', html: '<h2>Diwali</h2><p>Sweets at <b>4 pm</b><script>x</script></p>', theme: 'diwali', category: 'celebration', coverFileId: cover.id,
    }), 201).id;
    const mine = (ok(await as('hr').get('/announcements/templates')) as unknown as Record<string, any>[])[0]!;
    expect(mine).toMatchObject({ id, builtIn: false, group: 'saved', name: 'Our Diwali', html: '<h2>Diwali</h2><p>Sweets at <b>4 pm</b></p>', coverFileId: cover.id, createdByName: 'Hana HR' });
    ok(await as('hr').put(`/announcements/templates/${id}`).send({ name: 'Our Diwali 2026', title: 'Happy Diwali!', html: '<p>Sweets</p>' }));
    expect(await pool.one('announcement_templates', { id })).toMatchObject({ name: 'Our Diwali 2026', cover_file_id: null });
    fails(await as('asha').delete(`/announcements/templates/${id}`), 403);
    expect((await as('hr').delete(`/announcements/templates/${id}`)).status).toBe(204);
    expect(await pool.count('announcement_templates', { id })).toBe(0);
  });
});
