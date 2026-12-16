import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { db, j, logEvent } from './db.js';
import { authRoutes, attachUser, requireUser } from './auth.js';
import { content, loadContent, publicExercise } from './content.js';
import { grade, basicWritingCheck } from './grading.js';
import * as ai from './ai.js';
import { synthesize, ttsProvider, VOICES } from './tts.js';
import { findImages } from './images.js';
import { processBook, resumePending, toolStatus, bookDir } from './pdf.js';
import * as T from './teacher.js';

loadContent();
db.exec(`CREATE TABLE IF NOT EXISTS generated_exercises (id TEXT PRIMARY KEY, user_id INTEGER, data TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://upload.wikimedia.org https://images.pexels.com; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'");
  next();
});
app.use(attachUser);
authRoutes(app);

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  if (e instanceof ai.AiUnavailable) return res.status(503).json({ error: e.message, aiUnavailable: true });
  console.error(e);
  res.status(500).json({ error: 'خطأ في الخادم: ' + (e.message || e) });
});
// ---------------------------------------------------------------- status
app.get('/api/status', wrap(async (_req, res) => {
  res.json({ ai: { available: ai.aiAvailable(), model: config.ai.model }, tts: { provider: ttsProvider(), voices: VOICES[ttsProvider()] || [] }, images: { pexels: !!config.images.pexelsKey, wikimedia: config.images.wikimedia }, tools: await toolStatus(), registration: config.allowRegistration });
}));

const api = express.Router();
api.use(requireUser);
app.use('/api', api);

api.get('/dashboard', (req, res) => res.json(T.dashboard(req.user.id)));

// ---------------------------------------------------------------- helpers
function findExercise(id, userId) {
  if (content.exercise.has(id)) return content.exercise.get(id);
  const row = db.prepare('SELECT data FROM generated_exercises WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(id, userId);
  return row ? j(row.data) : null;
}
function mainBook() {
  return db.prepare("SELECT * FROM books WHERE status = 'done' ORDER BY is_main DESC, id LIMIT 1").get();
}
function bookPagesFor(from, to) {
  const b = mainBook();
  if (!b) return { book: null, pages: [] };
  const pages = db.prepare(`SELECT pdf_page, book_page, text FROM book_pages WHERE book_id = ? AND duplicate_of IS NULL AND book_page BETWEEN ? AND ? ORDER BY pdf_page`).all(b.id, from, to);
  return { book: { id: b.id, title: b.title }, pages: pages.map((p) => ({ ...p, image: `/api/books/${b.id}/image/${p.pdf_page}` })) };
}

// ---------------------------------------------------------------- curriculum & lessons
api.get('/curriculum', (req, res) => {
  const states = Object.fromEntries(T.lessonStates(req.user.id).map((s) => [s.id, s]));
  res.json({
    chapters: content.chapters.map((c) => ({
      no: c.no, title: c.title, title_ar: c.title_ar, pages: c.pages, emoji: c.emoji, theme_ar: c.theme_ar, grammar: c.grammar,
      lessons: c.lessons.map((l) => ({ id: l.id, title: l.title, title_ar: l.title_ar, page: l.page, pageEnd: l.pageEnd, emoji: l.emoji, ...states[l.id] })),
    })),
  });
});

api.get('/lessons/:id', (req, res) => {
  const l = content.lessonById.get(req.params.id);
  if (!l) return res.status(404).json({ error: 'الدرس غير موجود' });
  const states = T.lessonStates(req.user.id);
  const idx = states.findIndex((s) => s.id === l.id);
  if (states[idx].state === 'locked') return res.status(403).json({ error: 'هذا الدرس مقفل. أكمل الدرس السابق أولاً (كل التمارين بنسبة 70% على الأقل).', locked: true, previous: states[idx - 1]?.id });
  const scores = T.itemScores(req.user.id, 'lesson', l.id);
  const chapter = content.chapters.find((c) => c.no === l.chapter);
  res.json({
    lesson: { ...l, exercises: (l.exercises || []).map(publicExercise) },
    chapter: { no: chapter.no, title: chapter.title, title_ar: chapter.title_ar, grammar: chapter.grammar.map((g) => ({ id: g, title_ar: content.grammarById.get(g)?.title_ar, title: content.grammarById.get(g)?.title })) },
    scores, state: states[idx], prev: states[idx - 1]?.id || null, next: states[idx + 1] ? { id: states[idx + 1].id, state: states[idx + 1].state } : null,
    book: bookPagesFor(l.page, l.pageEnd || l.page),
  });
});

// one endpoint grades every kind of exercise
api.post('/answer', wrap(async (req, res) => {
  const { kind, ref, exerciseId, answer } = req.body || {};
  const ex = findExercise(String(exerciseId), req.user.id);
  if (!ex) return res.status(404).json({ error: 'التمرين غير موجود' });
  if (kind === 'lesson' && !T.isLessonOpen(req.user.id, ref)) return res.status(403).json({ error: 'الدرس مقفل' });
  let context = '';
  if (kind === 'reading') context = content.readingById.get(ref)?.text || '';
  if (kind === 'lesson') context = (content.lessonById.get(ref)?.text || []).map((s) => s.no).join(' ');
  const result = await grade(ex, answer, { context });
  T.recordAttempt(req.user.id, { kind, ref, ex, answer, result });
  let progress = null;
  if (kind === 'lesson') progress = T.updateItemProgress(req.user.id, 'lesson', ref, content.lessonById.get(ref).exercises.map((e) => e.id));
  if (kind === 'grammar') progress = T.updateItemProgress(req.user.id, 'grammar', ref, content.grammarById.get(ref).exercises.map((e) => e.id));
  if (kind === 'reading') progress = T.updateItemProgress(req.user.id, 'reading', ref, content.readingById.get(ref).questions.map((e) => e.id));
  // repeated-mistake detection → tell the student immediately
  let remedial = null;
  if (result.score < 0.6 && ex.tag) {
    const n = db.prepare(`SELECT COUNT(*) n FROM mistakes WHERE user_id = ? AND tag = ? AND resolved = 0 AND created_at > datetime('now','-14 days')`).get(req.user.id, ex.tag).n;
    if (n >= 3) remedial = { tag: ex.tag, count: n, label_ar: content.tags[ex.tag]?.ar || ex.tag };
  }
  res.json({ ...result, correct: result.score >= 0.6, progress, remedial, grammarLink: content.tags[ex.tag]?.grammar || null });
}));

// ---------------------------------------------------------------- grammar
api.get('/grammar', (req, res) => {
  const prog = T.progressMap(req.user.id, 'grammar');
  const m = T.mastery(req.user.id);
  res.json({ topics: content.grammar.topics.map((t) => ({ id: t.id, title: t.title, title_ar: t.title_ar, level: t.level, chapter: t.chapter, bookPages: t.bookPages, status: prog[t.id]?.status || null, score: prog[t.id]?.score ?? null, mastery: m[t.tag] ? Math.round(m[t.tag].value * 100) : null })) });
});
api.get('/grammar/:id', (req, res) => {
  const t = content.grammarById.get(req.params.id);
  if (!t) return res.status(404).json({ error: 'غير موجود' });
  res.json({ topic: { ...t, exercises: t.exercises.map(publicExercise) }, scores: T.itemScores(req.user.id, 'grammar', t.id) });
});

api.post('/explain', wrap(async (req, res) => {
  const { topicId, section = 0, mistake = '' } = req.body || {};
  const t = content.grammarById.get(topicId);
  const sec = t?.sections?.[section];
  if (!sec) return res.status(404).json({ error: 'غير موجود' });
  logEvent(req.user.id, 'explain_again', { topicId, section });
  if (ai.aiAvailable()) {
    try {
      const r = await ai.explainDifferently({ topic: `${t.title} – ${sec.title || ''}`, explanation: sec.explain_ar, mistake });
      return res.json({ source: 'ai', ...r });
    } catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; }
  }
  res.json({ source: 'builtin', explanation_ar: sec.alt_ar || t.alt_ar || 'لا يوجد شرح بديل لهذا الجزء بعد.', examples: sec.examples || [], steps_ar: [], analogy_ar: '', mini_check: [] });
}));

// ---------------------------------------------------------------- remedial / practice
api.get('/practice/:tag', wrap(async (req, res) => {
  const tag = req.params.tag;
  const mistakes = db.prepare('SELECT * FROM mistakes WHERE user_id = ? AND tag = ? AND resolved = 0 ORDER BY id DESC LIMIT 10').all(req.user.id, tag);
  let exercises = T.bankForTag(tag, 8);
  let generated = false;
  if ((req.query.ai === '1' || exercises.length < 5) && ai.aiAvailable()) {
    try {
      const r = await ai.generateExercises({ topic: tag, description: content.tags[tag]?.description || content.tags[tag]?.no || '', level: req.user.level || 'B1', count: 6, mistakes: mistakes.map((m) => `${m.prompt} | answered: ${m.user_answer} | correct: ${m.correct_answer}`) });
      const ins = db.prepare('INSERT INTO generated_exercises (id, user_id, data) VALUES (?,?,?)');
      for (const e of r.exercises) {
        e.id = 'gen:' + crypto.randomUUID();
        e.tag = tag;
        if (!e.accept?.length) delete e.accept;
        if (!e.options?.length) delete e.options;
        if (e.type === 'tf') e.options = ['Riktig', 'Galt'];
        ins.run(e.id, req.user.id, JSON.stringify(e));
        exercises.push(e);
      }
      generated = true;
    } catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; }
  }
  const w = T.weakPoints(req.user.id).find((x) => x.tag === tag);
  res.json({ tag, label_ar: content.tags[tag]?.ar || tag, label_no: content.tags[tag]?.no || tag, grammar: content.tags[tag]?.grammar || null, info: w || null, mistakes, exercises: exercises.map(publicExercise), generated, aiAvailable: ai.aiAvailable() });
}));

// ---------------------------------------------------------------- reading
api.get('/reading', (req, res) => {
  const prog = T.progressMap(req.user.id, 'reading');
  res.json({ texts: content.reading.texts.filter((t) => !t.examOnly).map((t) => ({ id: t.id, title: t.title, title_ar: t.title_ar, level: t.level, topic_ar: t.topic_ar, emoji: t.emoji, words: t.text.split(/\s+/).length, status: prog[t.id]?.status || null, score: prog[t.id]?.score ?? null })) });
});
api.get('/reading/:id', (req, res) => {
  const t = content.readingById.get(req.params.id);
  if (t?.examOnly) return res.status(404).json({ error: 'غير موجود' });
  if (!t) return res.status(404).json({ error: 'غير موجود' });
  res.json({ text: { ...t, questions: t.questions.map(publicExercise) }, scores: T.itemScores(req.user.id, 'reading', t.id) });
});

api.post('/translate', wrap(async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'لا يوجد نص' });
  res.json(await ai.translateText({ text, purpose: req.body?.purpose || 'textbook' }));
}));

// ---------------------------------------------------------------- writing
api.get('/writing', (req, res) => {
  const hist = db.prepare('SELECT id, task_id, score, cefr, source, created_at FROM writings WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ tasks: content.writing.tasks.filter((t) => !t.examOnly), history: hist });
});
api.get('/writings/:id', (req, res) => {
  const w = db.prepare('SELECT * FROM writings WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!w) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ...w, feedback: j(w.feedback), task: content.writingById.get(w.task_id) || null });
});

async function evaluateWriting(userId, taskId, text, source) {
  const task = content.writingById.get(taskId);
  const taskText = task ? `${task.title}\n${task.prompt}\n${(task.points || []).map((p) => '- ' + p).join('\n')}\n(${task.minWords}–${task.maxWords} ord, nivå ${task.level})` : taskId;
  let feedback, score = null, cefr = null;
  if (ai.aiAvailable()) {
    try {
      feedback = { source: 'ai', ...(await ai.correctWriting({ task: taskText, text, level: task?.level || 'B1' })) };
      score = feedback.score; cefr = feedback.cefr;
    } catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; feedback = { source: 'basic', aiError: e.message, ...basicWritingCheck(text) }; }
  } else feedback = { source: 'basic', ...basicWritingCheck(text) };
  if (feedback.source === 'basic' && task) {
    feedback.wordTarget = [task.minWords, task.maxWords];
    feedback.model = task.model; feedback.model_ar = task.model_ar;
  }
  const info = db.prepare('INSERT INTO writings (user_id, task_id, text, feedback, score, cefr, source) VALUES (?,?,?,?,?,?,?)')
    .run(userId, taskId, text, JSON.stringify(feedback), score, cefr, source);
  const corrections = feedback.corrections || feedback.issues || [];
  const ins = db.prepare('INSERT INTO mistakes (user_id, tag, source, prompt, user_answer, correct_answer, explanation_ar) VALUES (?,?,?,?,?,?,?)');
  for (const c of corrections.slice(0, 25)) ins.run(userId, c.tag || 'other', `writing:${taskId}`, c.rule || 'Skriving', c.original, c.corrected || '', [c.explanation_ar, c.cause_ar].filter(Boolean).join(' — '));
  for (const c of corrections) db.prepare('INSERT INTO attempts (user_id, kind, ref_id, exercise_id, tag, answer, score) VALUES (?,?,?,?,?,?,?)').run(userId, 'writing', taskId, 'writing', c.tag || 'other', c.original, 0);
  return { id: info.lastInsertRowid, feedback, score, cefr };
}

api.post('/writing/:id/submit', wrap(async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (text.split(/\s+/).length < 5) return res.status(400).json({ error: 'النص قصير جداً' });
  if (text.length > 8000) return res.status(400).json({ error: 'النص طويل جداً' });
  res.json(await evaluateWriting(req.user.id, req.params.id, text, 'practice'));
}));

// ---------------------------------------------------------------- diagnostic
api.get('/diagnostic', (req, res) => {
  const prev = db.prepare("SELECT * FROM progress WHERE user_id = ? AND kind = 'diagnostic' AND item_id = 'main'").get(req.user.id);
  res.json({ intro_ar: content.diagnostic.intro_ar, questions: content.diagnostic.questions.map(publicExercise), previous: prev ? j(prev.data) : null });
});
api.post('/diagnostic/submit', wrap(async (req, res) => {
  const answers = req.body?.answers || {};
  const byLevel = {}; const byTag = {}; const details = [];
  for (const q of content.diagnostic.questions) {
    const r = await grade(q, answers[q.id] ?? '');
    T.recordAttempt(req.user.id, { kind: 'diagnostic', ref: 'main', ex: q, answer: answers[q.id] ?? '', result: r });
    (byLevel[q.level] ??= []).push(r.score);
    if (q.tag) (byTag[q.tag] ??= []).push(r.score);
    details.push({ id: q.id, score: r.score, correct_answer: r.correct_answer, explain_ar: r.explain_ar });
  }
  const pct = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  let level = 'A1';
  for (const l of ['A2', 'B1', 'B2']) { const prevOk = level === (l === 'A2' ? 'A1' : l === 'B1' ? 'A2' : 'B1'); if (prevOk && byLevel[l] && pct(byLevel[l]) >= 0.6) level = l; }
  if (level === 'A1' && byLevel.A1 && pct(byLevel.A1) < 0.5) level = 'A1';
  const levelScores = Object.fromEntries(Object.entries(byLevel).map(([k, v]) => [k, Math.round(pct(v) * 100)]));
  const weakTags = Object.entries(byTag).filter(([, v]) => pct(v) < 0.6).map(([t]) => ({ tag: t, ar: content.tags[t]?.ar || t, grammar: content.tags[t]?.grammar || null }));
  const data = { level, levelScores, weakTags, details, date: new Date().toISOString() };
  db.prepare(`INSERT INTO progress (user_id, kind, item_id, status, score, best_score, data) VALUES (?, 'diagnostic', 'main', 'completed', ?, ?, ?)
    ON CONFLICT(user_id, kind, item_id) DO UPDATE SET score = excluded.score, data = excluded.data, updated_at = datetime('now')`).run(req.user.id, levelScores[level] / 100, levelScores[level] / 100, JSON.stringify(data));
  db.prepare('UPDATE users SET level = ? WHERE id = ?').run(level, req.user.id);
  res.json(data);
}));

// ---------------------------------------------------------------- exams
api.get('/exams', (req, res) => {
  const sessions = db.prepare('SELECT id, exam_id, started_at, finished_at, result FROM exam_sessions WHERE user_id = ? ORDER BY id DESC').all(req.user.id).map((s) => ({ ...s, result: j(s.result) }));
  res.json({ exams: content.exams.exams.map(({ id, title, title_ar, level, type, minutes, description_ar }) => ({ id, title, title_ar, level, type, minutes, description_ar })), sessions, disclaimer_ar: content.exams.disclaimer_ar });
});
function examPayload(exam) {
  return {
    ...exam,
    parts: exam.parts.map((p) => p.reading
      ? { ...p, text: (() => { const t = content.readingById.get(p.reading); return { id: t.id, title: t.title, text: t.text, level: t.level, questions: t.questions.filter((q) => q.type !== 'open' || exam.includeOpen).map(publicExercise) }; })() }
      : { ...p, task: content.writingById.get(p.writing) }),
  };
}
api.post('/exams/:id/start', (req, res) => {
  const exam = content.examById.get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'غير موجود' });
  const deadline = new Date(Date.now() + exam.minutes * 60e3).toISOString();
  const info = db.prepare('INSERT INTO exam_sessions (user_id, exam_id, deadline) VALUES (?,?,?)').run(req.user.id, exam.id, deadline);
  res.json({ sessionId: info.lastInsertRowid, deadline, exam: examPayload(exam) });
});
api.get('/exams/session/:sid', (req, res) => {
  const s = db.prepare('SELECT * FROM exam_sessions WHERE id = ? AND user_id = ?').get(req.params.sid, req.user.id);
  if (!s) return res.status(404).json({ error: 'غير موجود' });
  res.json({ session: { ...s, answers: j(s.answers, {}), result: j(s.result) }, exam: examPayload(content.examById.get(s.exam_id)) });
});
api.post('/exams/session/:sid/save', (req, res) => {
  const s = db.prepare('SELECT * FROM exam_sessions WHERE id = ? AND user_id = ? AND finished_at IS NULL').get(req.params.sid, req.user.id);
  if (!s) return res.status(404).json({ error: 'الجلسة منتهية' });
  db.prepare('UPDATE exam_sessions SET answers = ? WHERE id = ?').run(JSON.stringify(req.body?.answers || {}), s.id);
  res.json({ ok: true });
});
api.post('/exams/session/:sid/finish', wrap(async (req, res) => {
  const s = db.prepare('SELECT * FROM exam_sessions WHERE id = ? AND user_id = ?').get(req.params.sid, req.user.id);
  if (!s) return res.status(404).json({ error: 'غير موجود' });
  if (s.finished_at) return res.json(j(s.result));
  const answers = req.body?.answers || j(s.answers, {});
  const exam = content.examById.get(s.exam_id);
  const late = Date.now() > new Date(s.deadline).getTime() + 60e3;
  const parts = []; let total = 0, max = 0;
  for (const p of exam.parts) {
    if (p.reading) {
      const t = content.readingById.get(p.reading);
      const items = [];
      for (const q of t.questions.filter((q) => q.type !== 'open' || exam.includeOpen)) {
        const r = await grade(q, answers[q.id] ?? '', { context: t.text });
        T.recordAttempt(req.user.id, { kind: 'exam', ref: exam.id, ex: q, answer: answers[q.id] ?? '', result: r });
        items.push({ id: q.id, q: q.q, answer: answers[q.id] ?? '', score: r.score, correct_answer: r.correct_answer, explain_ar: r.feedback_ar || r.explain_ar });
      }
      const sc = items.reduce((a, b) => a + b.score, 0);
      total += sc; max += items.length;
      parts.push({ type: 'reading', title: t.title, score: sc, max: items.length, items });
    } else {
      const text = String(answers['writing:' + p.writing] || '').trim();
      let w = null;
      if (text.split(/\s+/).length >= 5) w = await evaluateWriting(req.user.id, p.writing, text, 'exam');
      const sc = w?.score != null ? w.score / 100 : null;
      parts.push({ type: 'writing', task: content.writingById.get(p.writing).title, writingId: w?.id || null, score: sc, cefr: w?.cefr || null, words: text ? text.split(/\s+/).length : 0, basic: w?.feedback?.source === 'basic' });
      if (sc != null) { total += sc * p.weight; max += p.weight; }
    }
  }
  const pct = max ? total / max : 0;
  const level = exam.level === 'B2' ? (pct >= 0.7 ? 'B2' : pct >= 0.45 ? 'B1' : 'A2') : (pct >= 0.7 ? 'B1' : pct >= 0.45 ? 'A2' : 'A1');
  const result = { exam: exam.title, pct: Math.round(pct * 100), level, passed: pct >= 0.7, late, parts, finished: new Date().toISOString() };
  db.prepare("UPDATE exam_sessions SET finished_at = datetime('now'), answers = ?, result = ? WHERE id = ?").run(JSON.stringify(answers), JSON.stringify(result), s.id);
  logEvent(req.user.id, 'exam', { exam: exam.id, pct: result.pct });
  res.json(result);
}));

// ---------------------------------------------------------------- flashcards
api.get('/cards', (req, res) => {
  const rows = db.prepare('SELECT * FROM cards WHERE user_id = ? ORDER BY due').all(req.user.id).map((c) => ({ ...c, data: j(c.data, {}) }));
  res.json({ cards: rows, due: rows.filter((c) => c.due <= new Date().toISOString().replace('T', ' ').slice(0, 19)) });
});
api.post('/cards', (req, res) => {
  const { word, data = {} } = req.body || {};
  if (!word) return res.status(400).json({ error: 'لا توجد كلمة' });
  const d = content.dictionary.find((w) => w.no.toLowerCase() === String(word).toLowerCase());
  const merged = { ...(d || {}), ...data };
  delete merged.src;
  db.prepare('INSERT INTO cards (user_id, word, data) VALUES (?,?,?) ON CONFLICT(user_id, word) DO UPDATE SET data = excluded.data').run(req.user.id, String(word).slice(0, 120), JSON.stringify(merged));
  res.json({ ok: true });
});
api.post('/cards/:id/review', (req, res) => {
  const c = db.prepare('SELECT * FROM cards WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!c) return res.status(404).json({ error: 'غير موجود' });
  const q = Math.max(0, Math.min(5, Number(req.body?.quality ?? 0)));
  const n = T.reviewCard(c, q);
  db.prepare('UPDATE cards SET ease = ?, interval = ?, reps = ?, lapses = ?, due = ? WHERE id = ?').run(n.ease, n.interval, n.reps, n.lapses, n.due, c.id);
  db.prepare('INSERT INTO attempts (user_id, kind, ref_id, exercise_id, tag, answer, score) VALUES (?,?,?,?,?,?,?)').run(req.user.id, 'cards', 'cards', 'card:' + c.word, 'vocabulary', String(q), q >= 3 ? 1 : 0);
  res.json(n);
});
api.delete('/cards/:id', (req, res) => { db.prepare('DELETE FROM cards WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id); res.json({ ok: true }); });

// ---------------------------------------------------------------- dictionary
const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u064B-\u0652]/g, '').replace(/^(å|en|ei|et) /, '').trim();
api.get('/dictionary', (req, res) => {
  const q = fold(req.query.q || '');
  if (!q) return res.json({ results: content.dictionary.slice(0, 60), total: content.dictionary.length });
  const scored = [];
  for (const w of content.dictionary) {
    const no = fold(w.no), ar = fold(w.ar);
    let s = -1;
    if (no === q) s = 100; else if (no.startsWith(q)) s = 80; else if (no.includes(q)) s = 50;
    else if (ar.split(/[،,؛ ]+/).includes(q)) s = 90; else if (ar.includes(q)) s = 40;
    else if ((w.forms || '').toLowerCase().includes(q)) s = 30;
    if (s >= 0) scored.push([s - no.length / 100, w]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  res.json({ results: scored.slice(0, 80).map((x) => x[1]), total: scored.length });
});
api.post('/dictionary/lookup', wrap(async (req, res) => {
  const word = String(req.body?.word || '').trim().slice(0, 80);
  if (!word) return res.status(400).json({ error: 'لا توجد كلمة' });
  const schemaPrompt = `Explain the Norwegian word or expression "${word}" for an Arabic-speaking B1 learner.`;
  const r = await ai.aiJSON('lookup', {
    prompt: schemaPrompt + ' Give base form (with en/ei/et or å), part of speech, inflected forms, Arabic meaning(s), a fitting emoji, an English search keyword for a picture, 2 everyday example sentences with Arabic translation, and a short Arabic usage note.',
    schema: { type: 'object', additionalProperties: false, required: ['no', 'pos', 'forms', 'ar', 'emoji', 'img', 'examples', 'note_ar'], properties: { no: { type: 'string' }, pos: { type: 'string' }, forms: { type: 'string' }, ar: { type: 'string' }, emoji: { type: 'string' }, img: { type: 'string' }, note_ar: { type: 'string' }, examples: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['no', 'ar'], properties: { no: { type: 'string' }, ar: { type: 'string' } } } } } },
    effort: 'low', maxTokens: 3000, cache: true,
  });
  res.json(r);
}));

// ---------------------------------------------------------------- mistakes
api.get('/mistakes', (req, res) => {
  const rows = db.prepare('SELECT * FROM mistakes WHERE user_id = ? ORDER BY resolved, id DESC LIMIT 300').all(req.user.id);
  res.json({ mistakes: rows.map((m) => ({ ...m, tag_ar: content.tags[m.tag]?.ar || m.tag, grammar: content.tags[m.tag]?.grammar || null })), weak: T.weakPoints(req.user.id), mastery: Object.entries(T.mastery(req.user.id)).map(([tag, v]) => ({ tag, ar: content.tags[tag]?.ar || tag, value: Math.round(v.value * 100), n: v.n })) });
});
api.post('/mistakes/:id/resolve', (req, res) => { db.prepare('UPDATE mistakes SET resolved = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id); res.json({ ok: true }); });

// ---------------------------------------------------------------- teacher chat
api.get('/chat', (req, res) => res.json({ messages: db.prepare('SELECT id, role, content, created_at FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 60').all(req.user.id).reverse().map((m) => ({ ...m, content: m.role === 'assistant' ? j(m.content, { reply: m.content }) : m.content })), aiAvailable: ai.aiAvailable() }));
api.delete('/chat', (req, res) => { db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user.id); res.json({ ok: true }); });
api.post('/chat', wrap(async (req, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 2000);
  if (!message) return res.status(400).json({ error: 'الرسالة فارغة' });
  const hist = db.prepare('SELECT role, content FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 16').all(req.user.id).reverse()
    .map((m) => ({ role: m.role, content: m.role === 'assistant' ? (j(m.content, {}).reply || m.content) : m.content }));
  while (hist.length && hist[0].role !== 'user') hist.shift();
  const d = T.dashboard(req.user.id);
  const profile = { name: req.user.name, level: d.level, currentLesson: d.lessons.current, weakPoints: d.weak.map((w) => w.label_no), recentMistakes: db.prepare('SELECT prompt, user_answer, correct_answer FROM mistakes WHERE user_id = ? ORDER BY id DESC LIMIT 5').all(req.user.id) };
  const reply = await ai.teacherReply({ history: hist, message, profile });
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'user', message);
  db.prepare('INSERT INTO chat_messages (user_id, role, content) VALUES (?,?,?)').run(req.user.id, 'assistant', JSON.stringify(reply));
  res.json(reply);
}));

// ---------------------------------------------------------------- pronunciation, audio, images
api.get('/pronunciation', (_req, res) => res.json(content.pronunciation));
api.post('/pronunciation/feedback', wrap(async (req, res) => {
  const { target = '', heard = '', id } = req.body || {};
  const simple = (s) => String(s).toLowerCase().replace(/[^a-zæøå ]/g, '').split(/\s+/).filter(Boolean);
  const t = simple(target), h = simple(heard);
  const hit = t.filter((w) => h.includes(w)).length;
  const local = { score: t.length ? hit / t.length : 0, missing: t.filter((w) => !h.includes(w)) };
  let aiFb = null;
  if (ai.aiAvailable() && heard && local.score < 1) { try { aiFb = await ai.pronunciationFeedback({ target, heard }); } catch { /* optional */ } }
  db.prepare('INSERT INTO attempts (user_id, kind, ref_id, exercise_id, tag, answer, score) VALUES (?,?,?,?,?,?,?)').run(req.user.id, 'pron', 'pron', String(id || target).slice(0, 100), 'pronunciation', heard, local.score);
  res.json({ ...local, ai: aiFb });
}));

api.get('/tts', wrap(async (req, res) => {
  const text = String(req.query.text || '');
  if (!text.trim()) return res.status(400).end();
  try {
    const r = await synthesize(text, { slow: req.query.slow === '1', voice: VOICES[ttsProvider()]?.includes(req.query.voice) ? req.query.voice : '' });
    if (!r) return res.status(204).setHeader('X-TTS', 'browser').end();
    res.setHeader('Cache-Control', 'private, max-age=31536000');
    res.setHeader('X-TTS', r.provider);
    res.sendFile(r.file);
  } catch (e) {
    console.error('TTS error:', e.message);
    res.status(204).setHeader('X-TTS', 'browser').setHeader('X-TTS-Error', encodeURIComponent(e.message.slice(0, 150))).end();
  }
}));

api.get('/images', wrap(async (req, res) => res.json({ images: await findImages(req.query.q) })));

// ---------------------------------------------------------------- books (PDF upload & viewer)
const upload = multer({
  storage: multer.diskStorage({ destination: path.join(config.dataDir, 'uploads'), filename: (_r, _f, cb) => cb(null, crypto.randomUUID() + '.pdf') }),
  limits: { fileSize: 600 * 1024 * 1024 },
  fileFilter: (_r, f, cb) => cb(null, f.mimetype === 'application/pdf' || f.originalname.toLowerCase().endsWith('.pdf')),
});
api.get('/books', (req, res) => res.json({ books: db.prepare('SELECT id, title, pages, processed, status, error, is_main, created_at FROM books WHERE user_id = ? OR user_id IS NULL OR is_main = 1 ORDER BY id').all(req.user.id) }));
api.post('/books', upload.single('pdf'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'الرجاء رفع ملف PDF' });
  const head = Buffer.alloc(5); const fd = fs.openSync(req.file.path, 'r'); fs.readSync(fd, head, 0, 5, 0); fs.closeSync(fd);
  if (head.toString() !== '%PDF-') { fs.rmSync(req.file.path); return res.status(400).json({ error: 'الملف ليس PDF صالحاً' }); }
  const title = String(req.body?.title || req.file.originalname.replace(/\.pdf$/i, '')).slice(0, 150);
  const hasMain = db.prepare('SELECT 1 FROM books WHERE is_main = 1').get();
  const info = db.prepare('INSERT INTO books (user_id, title, filename, is_main) VALUES (?,?,?,?)').run(req.user.id, title, 'book.pdf', hasMain ? 0 : 1);
  fs.mkdirSync(bookDir(info.lastInsertRowid), { recursive: true });
  fs.renameSync(req.file.path, path.join(bookDir(info.lastInsertRowid), 'book.pdf'));
  processBook(info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});
// the main book is the course book for every account on this (self-hosted) server
const ownBook = (req) => db.prepare('SELECT * FROM books WHERE id = ? AND (user_id = ? OR user_id IS NULL OR is_main = 1)').get(req.params.id, req.user.id);
api.get('/books/:id', (req, res) => {
  const b = ownBook(req);
  if (!b) return res.status(404).json({ error: 'غير موجود' });
  const pages = db.prepare('SELECT pdf_page, book_page, duplicate_of, length(text) chars FROM book_pages WHERE book_id = ? ORDER BY pdf_page').all(b.id);
  const printed = new Map(pages.map((p) => [p.pdf_page, p.book_page]));
  // headings that match a curriculum lesson must sit on (about) that lesson's page – drops table-of-contents hits
  const seen = new Set();
  const sections = db.prepare('SELECT * FROM book_sections WHERE book_id = ? ORDER BY pdf_page').all(b.id)
    .map((s) => ({ ...s, book_page: printed.get(s.pdf_page) ?? null, lesson: content.lessonById.has(s.section) ? s.section : null }))
    .filter((s) => { if (seen.has(s.section)) return false; const l = s.lesson && content.lessonById.get(s.lesson); if (l && s.book_page != null && Math.abs(s.book_page - l.page) > 2) return false; seen.add(s.section); return true; });
  // lessons whose heading OCR missed: add them from the curriculum page numbers
  for (const l of content.lessons) {
    if (seen.has(l.id)) continue;
    const p = pages.find((x) => x.book_page === l.page && !x.duplicate_of);
    if (p) sections.push({ book_id: b.id, section: l.id, title: l.title, pdf_page: p.pdf_page, book_page: l.page, lesson: l.id });
  }
  sections.sort((x, y) => x.pdf_page - y.pdf_page);
  res.json({ book: b, sections, pages });
});
api.get('/books/:id/pages/:p', (req, res) => {
  const b = ownBook(req);
  if (!b) return res.status(404).json({ error: 'غير موجود' });
  const p = db.prepare('SELECT pdf_page, book_page, text, duplicate_of FROM book_pages WHERE book_id = ? AND pdf_page = ?').get(b.id, req.params.p);
  if (!p) return res.status(404).json({ error: 'الصفحة غير موجودة' });
  const lesson = p.book_page != null ? content.lessons.find((l) => p.book_page >= l.page && p.book_page <= (l.pageEnd || l.page)) : null;
  res.json({ ...p, image: `/api/books/${b.id}/image/${p.pdf_page}`, total: b.pages, lesson: lesson ? { id: lesson.id, title: lesson.title } : null });
});
api.get('/books/:id/image/:p', (req, res) => {
  const b = ownBook(req);
  const p = b && db.prepare('SELECT image FROM book_pages WHERE book_id = ? AND pdf_page = ?').get(b.id, Number(req.params.p));
  const file = p?.image && path.join(bookDir(b.id), path.basename(p.image));
  if (!file || !fs.existsSync(file)) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(file);
});
api.post('/books/:id/main', (req, res) => {
  if (!ownBook(req)) return res.status(404).json({ error: 'غير موجود' });
  db.transaction(() => { db.prepare('UPDATE books SET is_main = 0').run(); db.prepare('UPDATE books SET is_main = 1 WHERE id = ?').run(req.params.id); })();
  res.json({ ok: true });
});
api.post('/books/:id/study', wrap(async (req, res) => {
  const b = ownBook(req);
  if (!b) return res.status(404).json({ error: 'غير موجود' });
  const from = Number(req.body?.from), to = Math.min(Number(req.body?.to || from), from + 6);
  const text = db.prepare('SELECT text FROM book_pages WHERE book_id = ? AND pdf_page BETWEEN ? AND ? AND duplicate_of IS NULL ORDER BY pdf_page').all(b.id, from, to).map((r) => r.text).join('\n\n');
  if (text.length < 50) return res.status(400).json({ error: 'لا يوجد نص كافٍ في هذه الصفحات' });
  const r = await ai.lessonFromText({ title: `${b.title} s. ${from}-${to}`, text });
  const ins = db.prepare('INSERT OR REPLACE INTO generated_exercises (id, user_id, data) VALUES (?,?,?)');
  r.exercises.forEach((e, i) => {
    e.id = `book:${b.id}:${from}-${to}#${i + 1}`;
    if (!e.accept?.length) delete e.accept;
    if (e.type === 'tf') e.options = ['Riktig', 'Galt'];
    ins.run(e.id, req.user.id, JSON.stringify(e));
  });
  res.json({ ...r, exercises: r.exercises.map(publicExercise) });
}));
api.delete('/books/:id', (req, res) => {
  const b = ownBook(req);
  if (!b || b.user_id !== req.user.id) return res.status(404).json({ error: 'غير موجود' });
  db.prepare('DELETE FROM books WHERE id = ?').run(b.id);
  fs.rmSync(bookDir(b.id), { recursive: true, force: true });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- stats
api.get('/stats', (req, res) => {
  const days = db.prepare(`SELECT date(created_at) d, COUNT(*) n, AVG(score) avg FROM attempts WHERE user_id = ? AND created_at > datetime('now','-30 days') GROUP BY d ORDER BY d`).all(req.user.id);
  const byKind = db.prepare('SELECT kind, COUNT(*) n, AVG(score) avg FROM attempts WHERE user_id = ? GROUP BY kind').all(req.user.id);
  res.json({ days, byKind });
});

// ---------------------------------------------------------------- static frontend
app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html', maxAge: '1h' }));
app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(ROOT, 'public', 'index.html')));

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server', 'index.js')) {
  resumePending();
  app.listen(config.port, () => {
    console.log(`Norsk Lærer kjører på http://localhost:${config.port}`);
    console.log(`AI: ${ai.aiAvailable() ? 'på (' + config.ai.model + ')' : 'av (sett ANTHROPIC_API_KEY)'} · TTS: ${ttsProvider()}`);
  });
}
