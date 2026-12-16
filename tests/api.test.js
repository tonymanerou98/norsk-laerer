// End-to-end API smoke test: starts the server on a temp data dir and exercises every main feature.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nl-test-'));
let proc; let cookie = '';

async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
}

before(async () => {
  proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, AI_DISABLED: 'true', WIKIMEDIA_IMAGES: 'false', ANTHROPIC_API_KEY: '', AZURE_SPEECH_KEY: '', GOOGLE_TTS_API_KEY: '' }, stdio: 'pipe' });
  proc.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/api/status'); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
});
after(() => { proc.kill(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('auth: protected routes need login, register works', async () => {
  assert.equal((await api('GET', '/api/dashboard')).status, 401);
  const r = await api('POST', '/api/auth/register', { email: 'test@example.com', password: 'hemmelig123', name: 'Test' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(cookie.startsWith('nl_session='));
  assert.equal((await api('GET', '/api/auth/me')).body.user.email, 'test@example.com');
});

test('dashboard + curriculum + gating', async () => {
  const d = await api('GET', '/api/dashboard');
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const c = await api('GET', '/api/curriculum');
  assert.equal(c.status, 200);
  const chapters = c.body.chapters;
  assert.equal(chapters.length, 15);
  const lessons = chapters.flatMap((ch) => ch.lessons);
  assert.ok(lessons.length >= 70);
  assert.notEqual(lessons[0].state, 'locked');
  assert.equal(lessons[1].state, 'locked', 'second lesson must be locked until first is completed');
  assert.equal((await api('GET', '/api/lessons/1.2')).status, 403, 'locked lesson must be refused by the server');
});

test('lesson: answers are hidden, grading works, completing unlocks next', async () => {
  const l = await api('GET', '/api/lessons/1.1');
  assert.equal(l.status, 200);
  for (const e of l.body.lesson.exercises) { assert.equal(e.answer, undefined); assert.equal(e.explain_ar, undefined); }
  const { default: chapter } = await import('../content/chapters/01.json', { with: { type: 'json' } });
  const full = chapter.lessons[0].exercises;
  let last;
  for (const [i, pub] of l.body.lesson.exercises.entries()) {
    const ex = full[i];
    let answer = ex.answer;
    if (ex.type === 'match') answer = ex.pairs.map((p) => p.ar);
    if (ex.type === 'open') answer = ex.reference;
    last = await api('POST', '/api/answer', { kind: 'lesson', ref: '1.1', exerciseId: pub.id, answer });
    assert.equal(last.status, 200, JSON.stringify(last.body));
    assert.ok(last.body.score >= 0.7, `exercise ${pub.id} (${ex.type}) scored ${last.body.score}`);
  }
  const c = await api('GET', '/api/curriculum');
  const lessons = c.body.chapters.flatMap((ch) => ch.lessons);
  assert.notEqual(lessons[1].state, 'locked', 'lesson 1.2 should unlock');
});

test('wrong answer is stored as a mistake with Arabic explanation', async () => {
  const l = await api('GET', '/api/lessons/1.2');
  const ex = l.body.lesson.exercises.find((e) => e.type === 'mcq' || e.type === 'fill');
  const r = await api('POST', '/api/answer', { kind: 'lesson', ref: '1.2', exerciseId: ex.id, answer: 'zzz feil' });
  assert.equal(r.body.score, 0);
  assert.ok(r.body.explain_ar);
  const m = await api('GET', '/api/mistakes');
  assert.ok(m.body.mistakes.length >= 1);
});

test('grammar topics + practice', async () => {
  const g = await api('GET', '/api/grammar');
  assert.equal(g.body.topics.length, 23);
  const t = await api('GET', '/api/grammar/v2');
  assert.equal(t.status, 200);
  const p = await api('GET', '/api/practice/word_order');
  assert.equal(p.status, 200);
  assert.ok(p.body.exercises.length > 0);
});

test('diagnostic sets a level', async () => {
  const d = await api('GET', '/api/diagnostic');
  assert.equal(d.body.questions.length, 28);
  const answers = Object.fromEntries(d.body.questions.slice(0, 14).map((q) => [q.id, 'x']));
  const r = await api('POST', '/api/diagnostic/submit', { answers });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(['A1', 'A2', 'B1', 'B2'].includes(r.body.level));
});

test('reading list hides exam texts; reading questions graded', async () => {
  const r = await api('GET', '/api/reading');
  assert.equal(r.body.texts.length, 8);
  assert.ok(!r.body.texts.some((t) => t.id.startsWith('x')));
  const t = await api('GET', '/api/reading/r01');
  assert.ok(t.body.text.sentences.length > 5);
  const q = t.body.text.questions[0];
  const a = await api('POST', '/api/answer', { kind: 'reading', ref: 'r01', exerciseId: q.id, answer: 'Hverdagen til Ahmed' });
  assert.equal(a.body.score, 1);
});

test('writing: basic check without AI stores feedback', async () => {
  const w = await api('GET', '/api/writing');
  assert.equal(w.body.tasks.length, 10);
  const s = await api('POST', '/api/writing/w01/submit', { text: 'Hei Maria! jeg har flyttet til en ny leilighet. Den er stor og fin. i fritiden jeg går tur. Har du lyst til å komme på besøk? Hilsen Leila' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.feedback.source, 'basic');
  const h = await api('GET', `/api/writings/${s.body.id}`);
  assert.equal(h.status, 200);
});

test('exam: start, save, finish', async () => {
  const e = await api('GET', '/api/exams');
  assert.equal(e.body.exams.length, 6);
  const s = await api('POST', '/api/exams/e-b1-read/start');
  assert.equal(s.status, 200, JSON.stringify(s.body));
  const qs = s.body.exam.parts.flatMap((p) => p.text.questions);
  const answers = Object.fromEntries(qs.map((q) => [q.id, q.options?.[0] || 'x']));
  assert.equal((await api('POST', `/api/exams/session/${s.body.sessionId}/save`, { answers })).status, 200);
  const f = await api('POST', `/api/exams/session/${s.body.sessionId}/finish`, { answers });
  assert.equal(f.status, 200, JSON.stringify(f.body));
  assert.ok(typeof f.body.pct === 'number');
});

test('dictionary search (Norwegian + Arabic) and flashcards', async () => {
  const d = await api('GET', '/api/dictionary?q=sykehus');
  assert.ok(d.body.results.some((w) => w.no.includes('sykehus')));
  const a = await api('GET', '/api/dictionary?q=' + encodeURIComponent('مستشفى'));
  assert.ok(a.body.results.length > 0);
  assert.equal((await api('POST', '/api/cards', { word: 'et sykehus' })).status, 200);
  const c = await api('GET', '/api/cards');
  assert.equal(c.body.cards.length, 1);
  const rv = await api('POST', `/api/cards/${c.body.cards[0].id}/review`, { quality: 4 });
  assert.ok(rv.body.interval >= 1);
});

test('pronunciation + tts fallback + stats', async () => {
  const p = await api('GET', '/api/pronunciation');
  assert.ok(p.body.sections.length >= 10);
  const t = await fetch(BASE + '/api/tts?text=hei', { headers: { cookie } });
  assert.equal(t.status, 204);
  assert.equal(t.headers.get('x-tts'), 'browser');
  const f = await api('POST', '/api/pronunciation/feedback', { target: 'Jeg heter Sara', heard: 'jeg heter sara' });
  assert.equal(f.status, 200);
  const st = await api('GET', '/api/stats');
  assert.equal(st.status, 200);
});

test('chat without AI answers gracefully', async () => {
  const r = await api('POST', '/api/chat', { message: 'Hva betyr «dugnad»?' });
  assert.ok([200, 503].includes(r.status), String(r.status));
});
