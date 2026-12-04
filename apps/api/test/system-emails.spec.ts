import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { finishedEmail } from '../src/modules/mail-setup/email-templates';
import { MongoService } from '../src/platform/database/mongo.service';
import { NotificationService } from '../src/platform/notify/notification.service';
import { addMember, adminPool, createApp, createTenant, type TestDb, type TestTenant } from './helpers';

const walk = (dir: string, keep: (f: string) => boolean): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n === 'node_modules' ? [] : walk(p, keep)) : keep(p) ? [p] : [];
  });

/**
 * Issue #142: every email SampCrew writes itself has the standard design (heading, greeting, button, footer), the
 * right person and a working link; the same notice raised twice in a few minutes is emailed once.
 */
describe('System-generated emails (issue #142)', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('a notice by email greets the person, links to the page and is sent once', async () => {
    const m = await addMember(pool, t, { name: 'Priya Nair' });
    const notices = app.get(NotificationService);
    const db = app.get(MongoService);
    const notice = { membershipIds: [m.membershipId], kind: 'leave.approved', title: 'Leave approved', body: 'Your leave for 12 December was approved.', link: '/leave', email: true };
    await db.platform((tx) => notices.notify(tx, notice));
    await db.platform((tx) => notices.notify(tx, notice));
    // A different notice for the same person still goes out.
    await db.platform((tx) => notices.notify(tx, { ...notice, body: 'Your leave for 15 December was approved.' }));
    const mails = await pool.find('email_messages', { tenant_id: t.id, to_email: m.email, template: 'leave.approved' });
    expect(mails).toHaveLength(2);
    const text = String(mails[0]!.text_body);
    expect(text).toMatch(/^Hello Priya,\n\nYour leave for 1[25] December was approved\.\n\nOpen in SampCrew: http:\/\/localhost:3000\/leave\n\n--\n/);

    const made = await db.platform((tx) => finishedEmail(tx, mails[0] as never));
    expect(made.subject).toBe('Leave approved');
    expect(made.html).toContain('>Leave approved</td>');
    expect(made.html).toContain('<a href="http://localhost:3000/leave" style="display:inline-block');
    expect(made.html).toContain(`This email was sent to ${m.email}.`);
  });

  it('emails people wrote and finished designs keep their own form', async () => {
    const db = app.get(MongoService);
    const base = { tenant_id: t.id, to_email: 'x@acme.example', subject: 'Hi', text_body: 'Hello' };
    expect((await db.platform((tx) => finishedEmail(tx, { ...base, template: 'comm.new', comm_account_id: 'acc' }))).html).toBeNull();
    expect((await db.platform((tx) => finishedEmail(tx, { ...base, template: 'communication.broadcast' }))).html).toBeNull();
    expect((await db.platform((tx) => finishedEmail(tx, { ...base, template: 'salary.payslip', html_body: '<p>Payslip</p>' }))).html).toBe('<p>Payslip</p>');
  });

  it('every page a notice links to exists in the Web Portal', () => {
    const root = join(__dirname, '..', '..', '..');
    const web = join(root, 'apps', 'web', 'app');
    const routes = walk(web, (f) => /[/\\](page|route)\.tsx?$/.test(f)).map((f) =>
      relative(web, f).split(/[/\\]/).slice(0, -1).filter((s) => !(s.startsWith('(') && s.endsWith(')')) && !s.startsWith('@')),
    );
    const matches = (link: string) => {
      const segs = link.split(/[?#]/)[0]!.split('/').filter(Boolean);
      return routes.some((r) => {
        const catchAll = r.length && /^\[\[?\.\.\./.test(r[r.length - 1]!);
        if (!catchAll && r.length !== segs.length) return false;
        if (catchAll && segs.length < r.length - 1) return false;
        return r.every((a, i) => a.startsWith('[') || a === segs[i] || segs[i] === ':p');
      });
    };
    const links = new Set<string>();
    for (const f of walk(join(root, 'apps', 'api', 'src'), (p) => p.endsWith('.ts'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/link: [`']([^`']+)[`']/g)) {
        const l = m[1]!.replace(/\$\{[^}]+\}/g, ':p');
        if (l.startsWith('/')) links.add(l);
      }
    }
    expect(links.size).toBeGreaterThan(30);
    expect([...links].filter((l) => !matches(l))).toEqual([]);
  });
});
