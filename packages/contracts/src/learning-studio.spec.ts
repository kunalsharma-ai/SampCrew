import { describe, expect, it } from 'vitest';
import { advanceWatch, certificateText, chaptersWatched, detectLink, learningStage, parseChapters, parseQuestionText, questionsFromAi, questionsFromSheet, taskStatusForStage } from './learning-studio';
import { contentBlock, gradeQuiz, quizSettings, type QuizBlock } from './learning';

describe('detectLink', () => {
  it('recognises YouTube, Vimeo, media files, documents and other pages', () => {
    expect(detectLink('https://www.youtube.com/watch?v=abc123')).toMatchObject({ kind: 'video', provider: 'youtube', trackable: true, sourceName: 'YouTube' });
    expect(detectLink('https://youtu.be/abc123')).toMatchObject({ provider: 'youtube' });
    expect(detectLink('https://www.youtube.com/shorts/xyz')!.embed).toBe('https://www.youtube-nocookie.com/embed/xyz');
    expect(detectLink('https://vimeo.com/76979871')).toMatchObject({ provider: 'vimeo', trackable: true });
    expect(detectLink('https://cdn.example.com/training/fire.mp4')).toMatchObject({ kind: 'video', provider: 'file', trackable: true });
    expect(detectLink('https://cdn.example.com/podcast.mp3')).toMatchObject({ kind: 'audio', trackable: true });
    expect(detectLink('https://example.com/handbook.pdf')).toMatchObject({ kind: 'document', trackable: false });
    expect(detectLink('https://example.com/deck.pptx')).toMatchObject({ kind: 'presentation' });
    expect(detectLink('https://www.loom.com/share/abc')).toMatchObject({ kind: 'video', provider: 'web', trackable: false, sourceName: 'Loom' });
    expect(detectLink('https://learn.example.org/article')).toMatchObject({ kind: 'external', trackable: false });
    expect(detectLink('http://insecure.example.com/a.mp4')).toBeNull();
    expect(detectLink('not a link')).toBeNull();
  });
});

describe('watching', () => {
  it('counts steady playback and ignores skipping ahead', () => {
    let s = { furthest: 0, last: 0 };
    for (const t of [1, 2, 3, 4]) s = advanceWatch(s, t);
    expect(s.furthest).toBe(4);
    const skip = advanceWatch(s, 60);
    expect(skip).toMatchObject({ furthest: 4, skipped: true, watched: 0 });
    // Rewinding is fine and does not lose what was watched.
    expect(advanceWatch(skip, 2)).toMatchObject({ furthest: 4, skipped: false });
  });

  it('reads chapters and knows which were watched', () => {
    const c = parseChapters('0:00 Introduction\n2:30 - Fire exits\n1:02:00 Summary (optional)\nnot a chapter');
    expect(c).toEqual([{ at: 0, title: 'Introduction', required: true }, { at: 150, title: 'Fire exits', required: true }, { at: 3720, title: 'Summary', required: false }]);
    expect(chaptersWatched(c, 160, 4000)).toEqual([0]);
    expect(chaptersWatched(c, 3999, 4000)).toEqual([0, 1, 2]);
  });
});

describe('questionnaire import', () => {
  it('reads closed questions with marks and answers in the usual layouts', () => {
    const r = parseQuestionText(`Safety assessment
1. Where is the assembly point? (10 marks)
a) Car park *
b) Roof
2) Which are fire classes?
A. Class A
B. Class B
C. Class Z
Answer: A, B
Marks: 5
Q3: Lifts are safe in a fire.
Answer: False
Question 4 - Emergency number in India?
Answer: 112
5. Describe the evacuation plan for your floor. [20 marks]
Type: descriptive
6. Fix one hazard at your desk and upload a photo.
Type: practical
`, 10);
    expect(r.warnings).toEqual([]);
    expect(r.questions.map((q) => [q.type, q.marks])).toEqual([['single', 10], ['multiple', 5], ['true_false', 10], ['exact', 10], ['long', 20], ['practical', 10]]);
    expect(r.questions[0]).toMatchObject({ text: 'Where is the assembly point?', options: [{ id: 'a', text: 'Car park' }, { id: 'b', text: 'Roof' }], correct: ['a'] });
    expect(r.questions[1]!.correct).toEqual(['a', 'b']);
    expect(r.questions[2]!.correct).toEqual(['false']);
    expect(r.questions[3]!.accepted).toEqual(['112']);
  });

  it('warns about questions without a marked answer and finds none in plain prose', () => {
    const r = parseQuestionText('1. Pick one\na) X\nb) Y');
    expect(r.questions).toHaveLength(1);
    expect(r.warnings).toEqual(['Question 1: mark the correct answer']);
    expect(parseQuestionText('Just a paragraph of text.').questions).toHaveLength(0);
  });

  it('reads the Excel template layout', () => {
    const r = questionsFromSheet([
      ['Question', 'Type', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct answer', 'Marks', 'Explanation'],
      ['Capital of India?', 'MCQ', 'Mumbai', 'New Delhi', '', '', 'B', '10', 'It is New Delhi'],
      ['The sun is a star.', 'True/False', '', '', '', '', 'True', '5', ''],
      ['Explain teamwork.', 'Descriptive', '', '', '', '', '', '20', ''],
      ['', '', '', '', '', '', '', '', ''],
    ]);
    expect(r.questions.map((q) => [q.type, q.marks, q.correct])).toEqual([['single', 10, ['b']], ['true_false', 5, ['true']], ['long', 20, []]]);
    expect(r.questions[0]!.explanation).toBe('It is New Delhi');
    expect(questionsFromSheet([['Name', 'Age']]).warnings[0]).toMatch(/Question/);
  });

  it('keeps only valid AI questions', () => {
    const r = questionsFromAi('Here you go:\n```json\n[{"type":"mcq","question":"2+2?","options":["3","4"],"correct":"4"},{"type":"descriptive","question":"Why?","correct":"Because"},{"type":"mcq","question":"Bad","options":["only"]}]\n```', 10);
    expect(r.questions.map((q) => [q.type, q.correct, q.marks])).toEqual([['single', ['b'], 10], ['long', [], 10]]);
    expect(r.warnings).toHaveLength(1);
    expect(questionsFromAi('sorry', 1).questions).toEqual([]);
  });
});

describe('marking with negative marks', () => {
  it('takes marks off wrong answers, never below zero, and counts right, wrong and blank', () => {
    const quiz = contentBlock.parse({
      id: 'quiz', kind: 'quiz', title: 'Check', settings: quizSettings.parse({ passPercent: 50, negativeMarking: 0.25 }),
      questions: Array.from({ length: 10 }, (_, i) => ({ id: `q${i}`, type: 'true_false', text: `S${i}`, correct: ['true'], marks: 10 })),
    }) as QuizBlock;
    const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i}`, [i < 5 ? 'true' : 'false']]));
    const r = gradeQuiz(quiz, answers);
    expect(r).toMatchObject({ total: 100, earned: 37.5, percent: 37.5, passed: false, correctCount: 5, incorrectCount: 5, unansweredCount: 0, penalty: 12.5 });
    const plain = gradeQuiz({ ...quiz, settings: { ...quiz.settings, negativeMarking: 0 } }, answers);
    expect(plain).toMatchObject({ earned: 50, percent: 50, passed: true });
    expect(gradeQuiz(quiz, { q0: ['false'] })).toMatchObject({ earned: 0, unansweredCount: 9, incorrectCount: 1 });
  });
});

describe('stages', () => {
  const base = { status: 'in_progress', dueOn: null, today: '2026-12-01', progressPercent: 50, contentDone: false, hasAssessment: true, submitted: false, passed: null, failedOut: false };
  it('gives one plain stage for every point of the journey', () => {
    expect(learningStage({ ...base, status: 'assigned', progressPercent: 0 })).toBe('not_started');
    expect(learningStage(base)).toBe('in_progress');
    expect(learningStage({ ...base, contentDone: true })).toBe('assessment_pending');
    expect(learningStage({ ...base, contentDone: true, hasAssessment: false })).toBe('learning_completed');
    expect(learningStage({ ...base, submitted: true })).toBe('submitted');
    expect(learningStage({ ...base, dueOn: '2026-11-30' })).toBe('overdue');
    expect(learningStage({ ...base, failedOut: true })).toBe('failed');
    expect(learningStage({ ...base, contentDone: true, failedLatest: true })).toBe('failed');
    expect(learningStage({ ...base, status: 'completed', passed: true })).toBe('passed');
    expect(learningStage({ ...base, status: 'completed', hasAssessment: false, passed: true })).toBe('completed');
    expect(taskStatusForStage('submitted')).toBe('pending_review');
    expect(taskStatusForStage('passed')).toBe('completed');
  });

  it('fills certificate text', () => {
    expect(certificateText('for completing {course} with a score of {score}.', { course: 'Fire Safety', score: 90, date: '1 Dec 2026', name: 'Kunal', category: 'Safety' })).toBe('for completing Fire Safety with a score of 90%.');
    expect(certificateText('for completing {course} with a score of {score}.', { course: 'Fire Safety', score: null, date: '', name: '', category: '' })).toBe('for completing Fire Safety.');
  });
});
