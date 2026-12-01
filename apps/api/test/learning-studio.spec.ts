import type { INestApplication } from '@nestjs/common';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ProviderRequest } from '../src/modules/ai/ai-provider';
import { AiGatewayService } from '../src/modules/ai/ai-gateway.service';
import { toXlsx } from '../src/platform/export/tabular';
import { addMember, adminPool, api, createApp, createTenant, login, loginWithMfa, type TestDb, type TestTenant } from './helpers';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** A Word file whose questions use Word's automatic numbering (the numbers are not in the text). */
function docx(paragraphs: { text: string; level?: number }[]): Buffer {
  const p = paragraphs.map((x) => (x.level === undefined
    ? `<w:p><w:r><w:t>${x.text}</w:t></w:r></w:p>`
    : `<w:p><w:pPr><w:numPr><w:ilvl w:val="${x.level}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">${x.text}</w:t></w:r></w:p>`)).join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p}</w:body></w:document>`;
  return Buffer.from(zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8(xml) }));
}

/**
 * The simple Learning studio (spec "My Learning redesign"): Learning settings and the company's certificate design,
 * questionnaires pasted or uploaded from Word, Excel and CSV with their wording, options and marks kept, optional AI
 * questions, a course whose assessment stays locked until the learning is done, negative marking, results HR releases
 * by hand, the learner's My Tasks entry and My Goals goal following the course, and a branded certificate with a
 * public verification page that HR can withdraw.
 */
describe('Learning studio', () => {
  let app: INestApplication;
  let pool: TestDb;
  let t: TestTenant;
  let owner: string;
  const tok: Record<string, string> = {};
  const emp: Record<string, string> = {};
  const as = (who: string) => api(app, who === 'owner' ? owner : tok[who]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (res: { status: number; body: any }, status = 200) => {
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  let moduleId: string;
  let enrolment: string;
  let kunalMember: string;
  let verifyCode: string;
  let certificateId: string;
  let aiAsked: ProviderRequest[] = [];

  beforeAll(async () => {
    app = await createApp();
    pool = adminPool();
    t = await createTenant(pool, { plan: 'business' });
    owner = (await loginWithMfa(app, pool, t.ownerEmail)).accessToken;
    const kunal = await addMember(pool, t, { name: 'Kunal Sharma' });
    const priya = await addMember(pool, t, { name: 'Priya HR' });
    kunalMember = kunal.membershipId;
    emp.kunal = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Kunal', lastName: 'Sharma', dateOfJoining: '2025-01-06', probationMonths: 0, onboardingTemplateId: null, membershipId: kunal.membershipId }), 201).employee.id;
    tok.kunal = (await login(app, kunal.email)).accessToken;
    tok.priya = (await login(app, priya.email)).accessToken;
    // A stand-in for the Claude API that answers with questions written as the prompt asks.
    app.get(AiGatewayService).setProvider({
      name: 'anthropic', model: 'test-model',
      complete: async (req: ProviderRequest) => {
        aiAsked.push(req);
        return {
          text: JSON.stringify([
            { type: 'single', question: 'Where do you meet after a fire alarm?', options: ['Car park', 'Roof', 'Lift lobby'], correct: 'Car park', explanation: 'The handbook names the car park.' },
            { type: 'true_false', question: 'Lifts are safe in a fire.', correct: 'false' },
            { type: 'long', question: 'Describe how you would report a hazard.', correct: 'Tell the safety officer and log it.' },
          ]),
          inputTokens: 900, outputTokens: 300, model: 'test-model', refused: false,
        };
      },
    });
  });

  afterAll(async () => {
    app.get(AiGatewayService).setProvider(undefined);
    await app.close();
    await pool.end();
  });

  it('keeps Learning settings and the certificate design, changed only by the Super Workspace', async () => {
    const s = ok(await as('owner').get('/learning/settings'));
    expect(s).toMatchObject({ canEdit: true, settings: { defaults: { passPercent: 70, gateAssessment: true }, aiQuestions: false }, certificate: { title: 'Certificate of Completion', layout: 'classic' } });
    expect(s.company.name).toBeTruthy();
    expect((await as('kunal').put('/learning/settings').send(s.settings)).status).toBe(403);
    ok(await as('owner').put('/learning/settings').send({ ...s.settings, aiQuestions: true, defaults: { ...s.settings.defaults, passPercent: 60 } }));
    expect(ok(await as('owner').get('/learning/settings')).settings).toMatchObject({ aiQuestions: true, defaults: { passPercent: 60 } });
    // Learning's AI switch is the workspace's "Learning assistant" AI feature.
    expect((await pool.one('ai_settings', { tenant_id: t.id }))!.features.learning_assist).toBe(true);

    // The company's own logo and signature, never someone else's.
    const logo = ok(await as('owner').post('/learning/files?purpose=branding').attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' }), 201).id;
    expect((await as('kunal').post('/learning/files?purpose=branding').attach('file', PNG, { filename: 'x.png', contentType: 'image/png' })).status).toBe(403);
    const design = { companyName: 'Acme Safety Pvt Ltd', title: 'Certificate of Achievement', accentColor: '#C9A227', primaryColor: '#123456', layout: 'modern', signatoryName: 'Anita Rao', signatoryTitle: 'Head of People', logoFileId: logo };
    expect((await as('owner').put('/learning/settings/certificate').send({ ...design, accentColor: 'gold' })).status).toBe(422);
    ok(await as('owner').put('/learning/settings/certificate').send(design));
    const preview = await as('owner').post('/learning/settings/certificate/preview.pdf').send(design).buffer(true);
    expect(preview.status).toBe(200);
    expect(preview.headers['content-type']).toBe('application/pdf');
    expect(preview.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'learning.certificate_design_changed' })).toBe(1);
  });

  it('reads pasted questionnaires, keeping the wording, options, answers and marks', async () => {
    const r = ok(await as('owner').post('/learning/questions/import-text').send({
      defaultMarks: 5,
      text: [
        '1. Where is the fire assembly point? (4 marks)',
        'a) Car park *',
        'b) Roof',
        'c) Basement',
        '2. Which are classes of fire?',
        'A. Class A',
        'B. Class B',
        'C. Class Z',
        'Answer: A, B',
        '3. Lifts are safe to use in a fire. (True/False)',
        'Answer: False',
        '4. Explain how you would report a hazard at your desk.',
        'Marks: 10',
      ].join('\n'),
    }), 201);
    expect(r.questions).toHaveLength(4);
    expect(r.questions[0]).toMatchObject({ type: 'single', text: 'Where is the fire assembly point?', marks: 4 });
    expect(r.questions[0].options.map((o: { text: string }) => o.text)).toEqual(['Car park', 'Roof', 'Basement']);
    expect(r.questions[0].correct).toEqual([r.questions[0].options[0].id]);
    expect(r.questions[1]).toMatchObject({ type: 'multiple', marks: 5 });
    expect(r.questions[1].correct).toHaveLength(2);
    expect(r.questions[2]).toMatchObject({ type: 'true_false', correct: ['false'] });
    expect(r.questions[3]).toMatchObject({ type: 'long', marks: 10 });
    // Learners cannot use the authoring tools.
    expect((await as('kunal').post('/learning/questions/import-text').send({ text: '1. Q?\na) x *' })).status).toBe(403);
  });

  it('reads questionnaires from Word (with automatic numbering), Excel and CSV files', async () => {
    const word = ok(await as('owner').post('/learning/questions/import-file?defaultMarks=2').attach('file', docx([
      { text: 'Safety quiz' },
      { text: 'What number do you call in an emergency?', level: 0 },
      { text: '100', level: 1 },
      { text: '112 (correct)', level: 1 },
      { text: 'Fire doors may be propped open.', level: 0 },
      { text: 'Answer: False' },
    ]), { filename: 'quiz.docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 201);
    expect(word.questions.map((q: { text: string }) => q.text)).toEqual(['What number do you call in an emergency?', 'Fire doors may be propped open.']);
    expect(word.questions[0]).toMatchObject({ type: 'single', marks: 2 });
    expect(word.questions[1]).toMatchObject({ type: 'true_false', correct: ['false'] });

    const tpl = await as('owner').get('/learning/questions/template.xlsx').buffer(true);
    expect(tpl.status).toBe(200);
    expect(tpl.headers['content-type']).toContain('spreadsheetml');
    const sheet = toXlsx('Questions', [
      ['Question', 'Type', 'Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Option F', 'Correct answer', 'Marks', 'Explanation'],
      ['Where do we meet?', 'Multiple choice', 'Car park', 'Roof', '', '', '', '', 'A', 3, 'Always the car park'],
      ['Name one fire class', 'Short answer', '', '', '', '', '', '', '', 6, ''],
    ]);
    const xl = ok(await as('owner').post('/learning/questions/import-file').attach('file', sheet, { filename: 'q.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 201);
    expect(xl.questions).toHaveLength(2);
    expect(xl.questions[0]).toMatchObject({ type: 'single', marks: 3, explanation: 'Always the car park' });
    expect(xl.questions[1]).toMatchObject({ type: 'short', marks: 6 });
    const csv = ok(await as('owner').post('/learning/questions/import-file').attach('file', Buffer.from('Question,Type,Option A,Option B,Correct answer,Marks\n"Lifts are safe, true or false?",True/False,,,False,2\n'), { filename: 'q.csv', contentType: 'text/csv' }), 201);
    expect(csv.questions[0]).toMatchObject({ type: 'true_false', marks: 2, correct: ['false'] });
    expect((await as('owner').post('/learning/questions/import-file').attach('file', Buffer.from('MZ'), { filename: 'x.exe', contentType: 'application/octet-stream' })).status).toBe(400);
  });

  it('drafts questions with AI only from the material given, for the author to review', async () => {
    aiAsked = [];
    const r = ok(await as('owner').post('/learning/questions/generate').send({
      title: 'Fire safety', material: 'In a fire, leave by the stairs and meet at the car park. Never use the lifts. Report hazards to the safety officer.', counts: { single: 1, true_false: 1, long: 1 }, marksEach: 5,
    }), 201);
    expect(r.questions).toHaveLength(3);
    expect(r.questions[0]).toMatchObject({ type: 'single', marks: 5 });
    expect(r.questions[1]).toMatchObject({ type: 'true_false', correct: ['false'] });
    expect(r.questions[2]).toMatchObject({ type: 'long' });
    expect(aiAsked).toHaveLength(1);
    expect(aiAsked[0]!.user).toContain('meet at the car park');
    // Without material there is nothing to write from.
    expect((await as('owner').post('/learning/questions/generate').send({ counts: { single: 2 } })).status).toBe(400);
  });

  it('locks the assessment until the learning is done, and puts the course in My Tasks and My Goals', async () => {
    moduleId = ok(await as('owner').post('/learning/modules').send({
      title: 'Fire Safety Essentials', shortDescription: 'Five minutes that matter', category: 'Workplace Safety', creatorName: 'Anita Rao', certificate: true,
      objectives: ['Know the assembly point', 'Never use lifts in a fire'], sourceName: 'YouTube', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', priority: 'high', gateAssessment: true,
      blocks: [
        { id: 'read', kind: 'text', title: 'Read me', body: '<p>Meet at the car park.</p>', completion: 'manual' },
        {
          id: 'video', kind: 'video', title: 'Fire drill', source: { type: 'url', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, durationMinutes: 2, completion: 'full',
          chapters: [{ at: 0, title: 'Alarm', required: true }, { at: 60, title: 'Assembly', required: true }],
        },
        {
          id: 'quiz', kind: 'quiz', title: 'Fire quiz', settings: { passPercent: 60, maxAttempts: 3, showCorrectAnswers: true, showScore: true, allowRetake: true, finalAssessment: true, negativeMarking: 0.5, resultRelease: 'manual' },
          questions: [
            { id: 'q1', type: 'single', text: 'Assembly point?', options: [{ id: 'a', text: 'Car park' }, { id: 'b', text: 'Roof' }], correct: ['a'], marks: 4 },
            { id: 'q2', type: 'true_false', text: 'Use lifts?', correct: ['false'], marks: 4 },
            { id: 'q3', type: 'single', text: 'Who do you tell?', options: [{ id: 'a', text: 'Safety officer' }, { id: 'b', text: 'Nobody' }], correct: ['a'], marks: 2 },
          ],
        },
      ],
    }), 201).id;
    ok(await as('owner').post(`/learning/modules/${moduleId}/publish`).send({ note: 'v1' }), 201);
    ok(await as('owner').post(`/learning/modules/${moduleId}/assign`).send({ audience: { employeeIds: [emp.kunal] }, dueOn: inDays(10) }), 201);

    // One task and one goal, never twice.
    const tasks = ok(await as('kunal').get('/tasks?category=learning'));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ category: 'learning', title: 'Learning: Fire Safety Essentials', learningStage: 'not_started', priority: 'high', dueOn: inDays(10) });
    enrolment = ok(await as('kunal').get('/learning/my')).items[0].id;
    expect(tasks[0].link).toBe(`/learning/my/${enrolment}`);
    // The task and goal follow the course; they cannot be ticked off by hand.
    const tick = await as('kunal').post(`/tasks/${tasks[0].id}/progress`).send({ status: 'completed' });
    expect(tick.status).toBe(409);
    expect(tick.body.error.code).toBe('learning_task');
    const goals = ok(await as('kunal').get('/goals?view=mine'));
    const goal = (goals.goals ?? goals).find((g: { source: string }) => g.source === 'learning');
    expect(goal).toMatchObject({ title: 'Complete learning: Fire Safety Essentials', status: 'active', progress: 0, weight: 0 });
    expect((await as('kunal').post(`/goals/${goal.id}/status`).send({ status: 'completed', note: 'done' })).status).toBe(409);
    ok(await as('owner').post(`/learning/modules/${moduleId}/assign`).send({ audience: { employeeIds: [emp.kunal] } }), 201);
    expect(await pool.count('employee_tasks', { tenant_id: t.id, course_assignment_id: enrolment })).toBe(1);
    expect(await pool.count('goals', { tenant_id: t.id, course_assignment_id: enrolment })).toBe(1);

    let p = ok(await as('kunal').get(`/learning/my/${enrolment}`));
    expect(p).toMatchObject({ stage: 'not_started', gateAssessment: true, contentDone: false, objectives: ['Know the assembly point', 'Never use lifts in a fire'], sourceName: 'YouTube' });
    const video = p.blocks.find((b: { id: string }) => b.id === 'video');
    expect(video).toMatchObject({ provider: 'youtube', tracking: 'player' });
    expect(video.chapters).toHaveLength(2);
    expect(p.blocks.find((b: { id: string }) => b.id === 'quiz').locked).toBe(true);
    expect((await as('kunal').post(`/learning/my/${enrolment}/items/quiz/attempts`)).body.error.code).toBe('learning_first');

    const url = `/learning/my/${enrolment}/items`;
    ok(await as('kunal').post(`${url}/read/progress`).send({ action: 'complete', seconds: 30 }), 201);
    // Skipping to the end of a YouTube video does not count: only what was watched.
    p = ok(await as('kunal').post(`${url}/video/progress`).send({ action: 'heartbeat', position: 115, duration: 120, seconds: 5 }), 201);
    expect(p.blocks.find((b: { id: string }) => b.id === 'video').state.done).toBe(false);
    for (let pos = 10; pos <= 120; pos += 10) p = ok(await as('kunal').post(`${url}/video/progress`).send({ action: 'heartbeat', position: pos, duration: 120, seconds: 10 }), 201);
    const v = p.blocks.find((b: { id: string }) => b.id === 'video');
    expect(v.state.done).toBe(true);
    expect(v.state.chapters).toEqual([0, 1]);
    expect(p).toMatchObject({ contentDone: true, stage: 'assessment_pending' });
    expect(p.blocks.find((b: { id: string }) => b.id === 'quiz').locked).toBe(false);
    expect((await as('kunal').get('/tasks?category=learning')).body[0].learningStage).toBe('assessment_pending');
  });

  it('marks with negative marking, holds the result until HR releases it, then passes', async () => {
    const url = `/learning/my/${enrolment}/items/quiz/attempts`;
    const a1 = ok(await as('kunal').post(url), 201);
    // q1 right (4), q2 wrong (-2), q3 unanswered (0): 2 of 10.
    const r1 = ok(await as('kunal').post(`${url}/submit`).send({ attemptId: a1.attemptId, answers: { q1: ['a'], q2: ['true'] } }), 201);
    // The learner sees only that it was submitted.
    expect(r1).toMatchObject({ held: true, percent: null, passed: null, questions: null });
    let p = ok(await as('kunal').get(`/learning/my/${enrolment}`));
    expect(p.stage).toBe('submitted');
    // No second try while the first result is not out.
    expect((await as('kunal').post(url)).body.error.code).toBe('result_pending');
    const held = ok(await as('owner').get('/learning/reviews/results'));
    expect(held).toHaveLength(1);
    const first = held[0];
    expect(first).toMatchObject({ employeeName: 'Kunal Sharma', percent: 20, passed: false, correct: 1, incorrect: 1, unanswered: 1, earned: 2, total: 10 });
    ok(await as('owner').post('/learning/reviews/results/release').send({ ids: [first.id] }), 201);
    p = ok(await as('kunal').get(`/learning/my/${enrolment}`));
    expect(p.stage).toBe('failed');
    expect(await pool.count('notifications', { tenant_id: t.id, membership_id: kunalMember, kind: 'learning.failed' })).toBe(1);
    expect((await as('kunal').get('/tasks?category=learning')).body[0].status).toBe('reopened');

    const a2 = ok(await as('kunal').post(url), 201);
    ok(await as('kunal').post(`${url}/submit`).send({ attemptId: a2.attemptId, answers: { q1: ['a'], q2: ['false'], q3: ['a'] } }), 201);
    const second = ok(await as('owner').get('/learning/reviews/results'))[0];
    ok(await as('owner').post('/learning/reviews/results/release').send({ ids: [second.id] }), 201);
    p = ok(await as('kunal').get(`/learning/my/${enrolment}`));
    expect(p).toMatchObject({ stage: 'passed', status: 'completed', scorePercent: 100 });
    expect(p.certificateCode).toMatch(/^[A-Z0-9]{16}$/);
    verifyCode = p.certificateCode;
    expect(await pool.count('notifications', { tenant_id: t.id, membership_id: kunalMember, kind: 'learning.passed' })).toBe(1);
    const task = (await as('kunal').get('/tasks?category=learning')).body[0];
    expect(task).toMatchObject({ status: 'completed', learningStage: 'passed' });
    const goals = ok(await as('kunal').get('/goals?view=mine'));
    expect((goals.goals ?? goals).find((g: { source: string }) => g.source === 'learning')).toMatchObject({ status: 'completed', progress: 100 });
    const my = ok(await as('kunal').get('/learning/my'));
    expect(my.summary).toMatchObject({ passed: 1, certificates: 1 });
    expect(my.certificates[0]).toMatchObject({ courseTitle: 'Fire Safety Essentials', verifyCode });
  });

  it('gives a branded certificate PDF that anyone can verify, and the Super Workspace can withdraw', async () => {
    const pdf = await as('kunal').get(`/learning/my/${enrolment}/certificate.pdf`).buffer(true);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.body.length).toBeGreaterThan(5000);
    // Nobody else downloads Kunal's certificate as a learner; HR needs report access over him.
    expect((await as('priya').get(`/learning/my/${enrolment}/certificate.pdf`)).status).toBe(404);
    expect((await as('priya').get(`/learning/enrolments/${enrolment}/certificate.pdf`)).status).toBe(403);
    expect((await as('owner').get(`/learning/enrolments/${enrolment}/certificate.pdf`).buffer(true)).status).toBe(200);

    // The public page behind the QR code, with no sign-in.
    const pub = ok(await api(app).get(`/certificates/${verifyCode}`));
    expect(pub).toMatchObject({ valid: true, revoked: false, employeeName: 'Kunal Sharma', courseTitle: 'Fire Safety Essentials', companyName: 'Acme Safety Pvt Ltd', scorePercent: 100 });
    expect(JSON.stringify(pub)).not.toMatch(/employee_id|tenant/);
    expect((await api(app).get('/certificates/AAAAAAAAAAAAAAAA')).status).toBe(404);

    const list = ok(await as('owner').get('/learning/certificates'));
    expect(list.canRevoke).toBe(true);
    certificateId = list.items[0].id;
    expect(list.items[0].verifyUrl).toContain(`/certificates/${verifyCode}`);
    expect((await as('owner').post(`/learning/certificates/${certificateId}/revoke`).send({ reason: '' })).status).toBe(422);
    ok(await as('owner').post(`/learning/certificates/${certificateId}/revoke`).send({ reason: 'Issued to the wrong person' }), 201);
    expect(ok(await api(app).get(`/certificates/${verifyCode}`))).toMatchObject({ valid: false, revoked: true });
    expect((await as('kunal').get(`/learning/my/${enrolment}/certificate.pdf`)).status).toBe(409);
    ok(await as('owner').post(`/learning/certificates/${certificateId}/revoke`).send({ restore: true }), 201);
    expect(ok(await api(app).get(`/certificates/${verifyCode}`)).valid).toBe(true);
    expect(await pool.count('audit_events', { tenant_id: t.id, action: 'learning.certificate_revoked' })).toBe(1);
  });

  it('reports by stage, result and creator, with the new columns in Excel', async () => {
    const r = ok(await as('owner').get('/learning/reports?result=passed'));
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ stage: 'passed' });
    expect(r.summary).toMatchObject({ passed: 1, certificates: 1 });
    expect(ok(await as('owner').get('/learning/reports?stage=failed')).rows).toHaveLength(0);
    expect(r.creators.length).toBeGreaterThan(0);
    const x = await as('owner').get('/learning/reports/export.xlsx').buffer(true);
    expect(x.status).toBe(200);
  });

  it('runs the full programme: item notes, pass mark in marks, remarks, managers\' teams, start date, tries and marks on the certificate', async () => {
    // Priya becomes an employee and Kunal's reporting manager.
    const priya = await pool.one('memberships', { tenant_id: t.id, id: { $ne: kunalMember }, role_key: { $ne: 'owner' } });
    emp.priya = ok(await api(app, owner).post('/employees').send({ legalEntityId: t.legalEntityId, firstName: 'Priya', lastName: 'Nair', dateOfJoining: '2025-01-06', probationMonths: 0, onboardingTemplateId: null, membershipId: priya!.id }), 201).employee.id;
    await pool.tenant(t.id, (tx) => tx.collection('employees').updateOne({ id: emp.kunal }, { $set: { current_manager_employee_id: emp.priya } }));

    // A YouTube link that is not one video is refused before saving.
    const base = {
      title: 'Customer Care Basics', category: 'Workplace Safety', creatorName: 'Anita Rao', certificate: true, gateAssessment: false,
      instructions: 'Watch both lessons, then take the test.', expiresOn: inDays(60), difficulty: 'intermediate',
    };
    const channel = await as('owner').post('/learning/modules').send({ ...base, blocks: [{ id: 'v', kind: 'video', title: 'Lesson', source: { type: 'url', url: 'https://www.youtube.com/@somechannel' }, completion: 'manual', chapters: [] }] });
    expect(channel.status).toBe(422);
    expect(JSON.stringify(channel.body)).toContain('does not point at one video');

    const q = (id: string) => ({ id, type: 'single', text: `Question ${id}`, options: [{ id: 'a', text: 'Right' }, { id: 'b', text: 'Wrong' }], correct: ['a'], marks: 5 });
    const id = ok(await as('owner').post('/learning/modules').send({
      ...base,
      blocks: [
        {
          id: 'v1', kind: 'video', title: 'Lesson 1', subject: 'Greeting', keynotes: 'Smile\nUse their name', comments: 'Filmed at the Pune office', instructions: 'Take notes',
          reference: 'Internal training team', source: { type: 'url', url: 'https://youtu.be/dQw4w9WgXcQ' }, completion: 'full', chapters: [{ at: 0, title: 'Hello', required: false }],
        },
        {
          id: 'test', kind: 'quiz', title: 'Final test', settings: { passPercent: 80, passMarks: 40, maxAttempts: 1, allowRetake: true, finalAssessment: true },
          questions: [...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(q), { id: 'w', type: 'long', text: 'How do you calm an angry customer?', marks: 5 }],
        },
      ],
    }), 201).id;
    const mod = ok(await as('owner').get(`/learning/modules/${id}`));
    expect(mod).toMatchObject({ instructions: 'Watch both lessons, then take the test.', expiresOn: inDays(60) });
    expect(mod.blocks[0]).toMatchObject({ subject: 'Greeting', keynotes: 'Smile\nUse their name', reference: 'Internal training team' });
    ok(await as('owner').post(`/learning/modules/${id}/publish`).send({ note: 'v1' }), 201);

    // Assigned to Priya's team (Kunal), starting in two days, optional, two tries each, with a note.
    const opts = ok(await as('owner').get('/learning/options'));
    expect(opts.managers.find((m: { id: string }) => m.id === emp.priya)).toMatchObject({ name: 'Priya Nair', team: 1 });
    expect(opts.people.find((p: { id: string }) => p.id === emp.kunal)).toMatchObject({ managerId: emp.priya });
    const r = ok(await as('owner').post(`/learning/modules/${id}/assign`).send({
      audience: { managerIds: [emp.priya] }, dueOn: inDays(20), startsOn: inDays(2), mandatory: false, priority: 'urgent', maxAttempts: 2, reminders: false, instructions: 'Finish before the audit.',
    }), 201);
    expect(r).toMatchObject({ enrolled: 1, audience: "Priya Nair's team" });
    let mine = ok(await as('kunal').get('/learning/my')).items.find((i: { moduleId: string }) => i.moduleId === id);
    expect(mine).toMatchObject({ mandatory: false, startsOn: inDays(2), priority: 'urgent' });
    const e = mine.id;
    const notice = await pool.one('notifications', { tenant_id: t.id, membership_id: kunalMember, kind: 'learning.assigned', title: { $regex: 'Customer Care' } });
    expect(notice!.title).toContain('optional');
    expect(notice!.body).toContain('Finish before the audit.');
    // Not before the start date.
    expect((await as('kunal').post(`/learning/my/${e}/items/v1/progress`).send({ action: 'complete', seconds: 1 })).body.error.code).toBe('not_started_yet');
    await pool.tenant(t.id, (tx) => tx.collection('course_assignments').updateOne({ id: e }, { $set: { starts_on: null } }));
    for (let pos = 10; pos <= 60; pos += 10) ok(await as('kunal').post(`/learning/my/${e}/items/v1/progress`).send({ action: 'heartbeat', position: pos, duration: 60, seconds: 10 }), 201);

    let p = ok(await as('kunal').get(`/learning/my/${e}`));
    expect(p).toMatchObject({ instructions: 'Watch both lessons, then take the test.', assignNote: 'Finish before the audit.', mandatory: false, maxAttempts: 2 });
    expect(p.blocks[0]).toMatchObject({ subject: 'Greeting', keynotes: 'Smile\nUse their name', comments: 'Filmed at the Pune office', instructions: 'Take notes' });
    // The assigner gave two tries though the quiz allows one.
    expect(p.blocks[1].settings).toMatchObject({ maxAttempts: 2, passMarks: 40 });

    // Attempt 1: 7 right (35) and an answer for the written question; marked 3 of 5 = 38 < 40: reattempt.
    const url = `/learning/my/${e}/items/test/attempts`;
    const all = (right: number) => Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k, i) => [k, [i < right ? 'a' : 'b']]));
    const a1 = ok(await as('kunal').post(url), 201);
    ok(await as('kunal').post(`${url}/submit`).send({ attemptId: a1.attemptId, answers: { ...all(7), w: 'Listen and apologise.' } }), 201);
    const pending = ok(await as('owner').get('/learning/reviews/attempts')).find((x: { quizTitle: string }) => x.quizTitle === 'Final test');
    ok(await as('owner').post(`/learning/reviews/attempts/${pending.id}`).send({ marks: { w: 3 }, feedback: 'Close.', remarks: { w: 'Also offer a fix.', '2': 'Re-read lesson 1' } }), 201);
    p = ok(await as('kunal').get(`/learning/my/${e}`));
    expect(p.stage).toBe('failed');
    const t1 = p.blocks[1].attempts[0];
    expect(t1).toMatchObject({ earned: 38, total: 50, passed: false, feedback: 'Close.' });
    expect(t1.remarks).toEqual(expect.arrayContaining([expect.objectContaining({ question: 'How do you calm an angry customer?', remark: 'Also offer a fix.', earned: 3, marks: 5 })]));
    expect((await pool.one('notifications', { tenant_id: t.id, membership_id: kunalMember, kind: 'learning.failed', title: { $regex: 'Customer Care' } }))!.title).toMatch(/^Reattempt required/);

    // Attempt 2: 8 right (40) and 2 for the written answer = 42 of 50: passes on marks (84%).
    const a2 = ok(await as('kunal').post(url), 201);
    ok(await as('kunal').post(`${url}/submit`).send({ attemptId: a2.attemptId, answers: { ...all(8), w: 'Listen, apologise and fix it.' } }), 201);
    const pending2 = ok(await as('owner').get('/learning/reviews/attempts')).find((x: { quizTitle: string }) => x.quizTitle === 'Final test');
    ok(await as('owner').post(`/learning/reviews/attempts/${pending2.id}`).send({ marks: { w: 2 } }), 201);
    p = ok(await as('kunal').get(`/learning/my/${e}`));
    expect(p).toMatchObject({ stage: 'passed', status: 'completed' });
    // No third try was needed; a third would have been refused.
    const cert = await pool.one('learning_certificates', { tenant_id: t.id, course_assignment_id: e });
    expect([Number(cert!.marks_earned), Number(cert!.marks_total)], JSON.stringify(cert)).toEqual([42, 50]);
    const pdf = await as('kunal').get(`/learning/my/${e}/certificate.pdf`).buffer(true);
    expect(pdf.status).toBe(200);

    // Reports by reporting manager.
    const rep = ok(await as('owner').get(`/learning/reports?managerId=${emp.priya}&moduleId=${id}`));
    expect(rep.rows).toHaveLength(1);
    expect(rep.managers.map((m: { id: string }) => m.id)).toContain(emp.priya);

    // An expired module cannot be assigned again.
    await pool.tenant(t.id, (tx) => tx.collection('courses').updateOne({ id }, { $set: { expires_on: inDays(-1) } }));
    expect((await as('owner').post(`/learning/modules/${id}/assign`).send({ audience: { employeeIds: [emp.priya] } })).body.error.code).toBe('module_expired');
  });
});
