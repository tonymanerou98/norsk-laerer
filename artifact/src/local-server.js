// The learning "server", running inside the page: same endpoints as the Node version,
// backed by the learner's private artifact database (store.js) and Claude (ai.js).
import { content, loadContent, publicExercise } from './content.js';
import { grade, basicWritingCheck } from './grading.js';
import * as ai from './ai.js';
import { S, saveDoc, saveItem, deleteItem, nowStr, newId, persist } from './store.js';
import { caps } from './caps.js';

loadContent();

export class HttpError extends Error { constructor(status, msg, body) { super(msg); this.status = status; this.body = { error: msg, ...(body || {}) }; } }
const fail = (status, msg, body) => { throw new HttpError(status, msg, body); };

// ================================================================ teacher logic
export const PASS = 0.7;
const WEAK = 0.6;
const REPEAT_LIMIT = 3;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().replace('T', ' ').slice(0, 19);

function addMistake({ tag, source, prompt, user_answer, correct_answer, explanation_ar }) {
  const m = { id: newId(), tag: tag || null, source, prompt, user_answer, correct_answer, explanation_ar, resolved: 0, created_at: nowStr() };
  S.mistakes.push(m); saveItem('mistakes', m);
  // keep the list bounded: drop the oldest resolved mistakes beyond 600
  if (S.mistakes.length > 600) {
    const old = S.mistakes.find((x) => x.resolved);
    if (old) { S.mistakes = S.mistakes.filter((x) => x !== old); deleteItem('mistakes', old.id); }
  }
  return m;
}
function resolveMistake(m) { if (m && !m.resolved) { m.resolved = 1; saveItem('mistakes', m); } }

/** Every answer: latest score per exercise, mastery per tag, activity per day. */
function logAttempt({ kind, ref, exerciseId, tag, score, keepScore = true }) {
  if (keepScore) {
    const key = kind + '|' + ref;
    (S.scores[key] ??= {})[exerciseId] = score;
    saveDoc('scores');
  }
  if (tag) {
    const cur = S.mastery[tag] || { value: 0.5, n: 0 };
    cur.value = cur.n === 0 ? score : cur.value * 0.7 + score * 0.3;
    cur.n++; S.mastery[tag] = cur; saveDoc('mastery');
  }
  const d = (S.days[today()] ??= { n: 0, sum: 0 });
  d.n++; d.sum += score;
  const keys = Object.keys(S.days).sort();
  while (keys.length > 400) delete S.days[keys.shift()];
  saveDoc('days');
}

function recordAttempt({ kind, ref, ex, answer, result, source }) {
  logAttempt({ kind, ref, exerciseId: ex.id, tag: ex.tag, score: result.score });
  if (result.score < 0.6) {
    addMistake({ tag: ex.tag, source: source || `${kind}:${ref}`, prompt: [ex.q, ex.q_ar].filter(Boolean).join(' — '),
      user_answer: typeof answer === 'string' ? answer : JSON.stringify(answer), correct_answer: String(result.correct_answer ?? ''), explanation_ar: result.feedback_ar || result.explain_ar || '' });
  } else if (ex.tag && (kind === 'remedial' || kind === 'grammar' || kind === 'review')) {
    resolveMistake(S.mistakes.find((m) => m.tag === ex.tag && !m.resolved));
  }
}

const itemScores = (kind, ref) => ({ ...(S.scores[kind + '|' + ref] || {}) });
const progressMap = (kind) => Object.fromEntries(Object.values(S.progress).filter((p) => p.kind === kind).map((p) => [p.item_id, p]));

function updateItemProgress(kind, ref, exerciseIds) {
  const scores = itemScores(kind, ref);
  const answered = exerciseIds.filter((id) => id in scores);
  const avg = answered.length ? answered.reduce((s, id) => s + scores[id], 0) / exerciseIds.length : 0;
  const complete = answered.length === exerciseIds.length && avg >= PASS;
  const key = kind + '|' + ref; const prev = S.progress[key];
  const status = complete || prev?.status === 'completed' ? 'completed' : 'started';
  S.progress[key] = { kind, item_id: ref, status, score: avg, best_score: Math.max(prev?.best_score ?? 0, avg), data: { answered: answered.length, total: exerciseIds.length }, updated_at: nowStr() };
  saveDoc('progress');
  return { answered: answered.length, total: exerciseIds.length, score: avg, complete: status === 'completed', justCompleted: complete && prev?.status !== 'completed' };
}

function lessonStates() {
  const prog = progressMap('lesson');
  let prevDone = true;
  return content.lessons.map((l) => {
    const p = prog[l.id];
    const state = p?.status === 'completed' ? 'completed' : prevDone ? (p ? 'in_progress' : 'open') : 'locked';
    prevDone = state === 'completed';
    return { id: l.id, chapter: l.chapter, state, score: p?.score ?? null, answered: p?.data?.answered ?? 0, total: (l.exercises || []).length };
  });
}
const isLessonOpen = (id) => lessonStates().find((s) => s.id === id)?.state !== 'locked';
const mastery = () => S.mastery;

function openMistakeCount(tag, days = 14) {
  const since = daysAgo(days);
  return S.mistakes.filter((m) => !m.resolved && m.tag === tag && m.created_at > since).length;
}
function weakPoints() {
  const m = mastery();
  const since = daysAgo(14); const openMap = {};
  for (const x of S.mistakes) if (!x.resolved && x.tag && x.created_at > since) openMap[x.tag] = (openMap[x.tag] || 0) + 1;
  const tags = new Set([...Object.keys(m), ...Object.keys(openMap)]);
  const list = [];
  for (const tag of tags) {
    const mm = m[tag] || { value: 0.5, n: 0 };
    const openN = openMap[tag] || 0;
    const required = openN >= REPEAT_LIMIT;
    if (required || (mm.n >= 3 && mm.value < WEAK)) {
      list.push({ tag, label_ar: content.tags[tag]?.ar || tag, label_no: content.tags[tag]?.no || tag, grammar: content.tags[tag]?.grammar || null, mastery: Math.round(mm.value * 100), attempts: mm.n, openMistakes: openN, required });
    }
  }
  return list.sort((a, b) => (b.required - a.required) || (a.mastery - b.mastery));
}
function bankForTag(tag, limit = 8) {
  const pool = [...content.exercise.values()].filter((e) => e.tag === tag && e.type !== 'open');
  for (let i = pool.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [pool[i], pool[k]] = [pool[k], pool[i]]; }
  return pool.slice(0, limit);
}
function reviewCard(card, quality) {
  let { ease, interval, reps, lapses } = card;
  if (quality < 3) { reps = 0; interval = 0; lapses++; }
  else {
    reps++;
    interval = reps === 1 ? 1 : reps === 2 ? 3 : Math.round(interval * ease);
    ease = Math.max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  }
  const due = new Date(Date.now() + (interval === 0 ? 10 * 60e3 : interval * 864e5)).toISOString().replace('T', ' ').slice(0, 19);
  return { ease, interval, reps, lapses, due };
}
const LEVELS = ['B1-', 'B1', 'B2'];
const normLevel = (l) => { l = String(l || '').replace('+', ''); return /^A/.test(l) ? 'B1-' : /^C/.test(l) ? 'B2' : l; };
function estimateLevel() {
  const evidence = [];
  if (S.profile.diagnostic) evidence.push(normLevel(S.profile.diagnostic.level));
  for (const w of [...S.writings].reverse().filter((x) => x.cefr).slice(0, 3)) evidence.push(normLevel(w.cefr));
  for (const e of [...S.exams].reverse().filter((x) => x.result).slice(0, 3)) if (e.result.level) evidence.push(normLevel(e.result.level));
  const idx = evidence.map((l) => LEVELS.indexOf(l)).filter((i) => i >= 0);
  if (!idx.length) return S.profile.level ? normLevel(S.profile.level) : null;
  return LEVELS[Math.round(idx.reduce((a, b) => a + b, 0) / idx.length)];
}

function dashboard() {
  const states = lessonStates();
  const current = states.find((s) => s.state !== 'completed' && s.state !== 'locked');
  const nowS = nowStr();
  const due = S.cards.filter((c) => c.due <= nowS).length;
  const weak = weakPoints();
  const level = estimateLevel();
  const diagDone = !!S.profile.diagnostic;
  const grammar = progressMap('grammar');
  const reading = progressMap('reading');
  const scored = S.writings.filter((w) => w.score != null);
  const exams = [...S.exams].reverse().filter((e) => e.result).slice(0, 5).map((e) => ({ exam_id: e.exam_id, result: e.result, finished_at: e.finished_at }));
  const openMistakes = S.mistakes.filter((m) => !m.resolved).length;
  const answeredToday = S.days[today()]?.n || 0;
  let streak = 0;
  for (let i = 0; i < 400; i++) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); if (S.days[d]?.n) streak++; else if (i > 0) break; }

  const plan = [];
  if (!diagDone) plan.push({ type: 'diagnostic', title_ar: 'ابدأ باختبار تحديد المستوى', href: '#/diagnostic', priority: 0 });
  for (const w of weak.filter((x) => x.required)) plan.push({ type: 'remedial', title_ar: `تمارين إضافية إلزامية: ${w.label_ar} (أخطاء متكررة: ${w.openMistakes})`, href: `#/practice/${encodeURIComponent(w.tag)}`, priority: 1 });
  if (due) plan.push({ type: 'cards', title_ar: `راجع ${due} بطاقة كلمات مستحقة اليوم`, href: '#/cards', priority: 2 });
  if (current) {
    const l = content.lessonById.get(current.id);
    plan.push({ type: 'lesson', title_ar: `الدرس التالي: ${l.id} ${l.title} — ${l.title_ar}`, href: `#/lesson/${l.id}`, priority: 3 });
    const g = content.chapters.find((c) => c.no === l.chapter)?.grammar?.find((gid) => grammar[gid]?.status !== 'completed');
    if (g && content.grammarById.get(g)) plan.push({ type: 'grammar', title_ar: `قواعد الفصل: ${content.grammarById.get(g).title_ar}`, href: `#/grammar/${g}`, priority: 4 });
  }
  const weakOptional = weak.find((w) => !w.required);
  if (weakOptional) plan.push({ type: 'remedial', title_ar: `نقطة ضعف: ${weakOptional.label_ar} (${weakOptional.mastery}%)`, href: `#/practice/${encodeURIComponent(weakOptional.tag)}`, priority: 5 });
  const lvl = level || 'B1';
  const nextReading = content.reading.texts.find((t) => !t.examOnly && reading[t.id]?.status !== 'completed' && (lvl === 'B2' || t.level.startsWith('B1')));
  if (nextReading) plan.push({ type: 'reading', title_ar: `قراءة: ${nextReading.title} (${nextReading.level})`, href: `#/reading/${nextReading.id}`, priority: 6 });
  const lastWriting = S.writings[S.writings.length - 1];
  if (!lastWriting || Date.now() - new Date(lastWriting.created_at.replace(' ', 'T') + 'Z') > 3 * 864e5) plan.push({ type: 'writing', title_ar: 'مهمة كتابة (مرة كل 2–3 أيام)', href: '#/writing', priority: 7 });

  return {
    level, diagnosticDone: diagDone, streak, answeredToday,
    lessons: { completed: states.filter((s) => s.state === 'completed').length, total: states.length, current: current?.id || null },
    grammar: { completed: Object.values(grammar).filter((p) => p.status === 'completed').length, total: content.grammar.topics.length },
    reading: { completed: Object.values(reading).filter((p) => p.status === 'completed').length, total: content.reading.texts.filter((t) => !t.examOnly).length },
    writing: { count: S.writings.length, avg: scored.length ? scored.reduce((a, w) => a + w.score, 0) / scored.length : null },
    cards: { due, total: S.cards.length },
    openMistakes, weak, exams, plan,
  };
}

// ================================================================ helpers
function findExercise(id) {
  if (content.exercise.has(id)) return content.exercise.get(id);
  const m = /^book:p(\d+)#/.exec(id);
  if (m) return S.booknotes.find((n) => String(n.id) === m[1])?.exercises?.find((e) => e.id === id) || null;
  return S.gen.find((e) => e.id === id) || null;
}
export const tagList = () => Object.keys(content.tags);

async function evaluateWriting(taskId, text, source) {
  const task = content.writingById.get(taskId);
  const taskText = task ? `${task.title}\n${task.prompt}\n${(task.points || []).map((p) => '- ' + p).join('\n')}\n(${task.minWords}–${task.maxWords} ord, nivå ${task.level})` : taskId;
  let feedback, score = null, cefr = null;
  if (ai.aiAvailable()) {
    try {
      const r = await ai.correctWriting({ task: taskText, text, level: task?.level || 'B1' });
      feedback = { source: 'ai', criteria: {}, criteria_comments_ar: {}, corrections: [], strengths_ar: [], improve_ar: [], b2_notes_ar: [], ...r };
      score = Number.isFinite(+feedback.score) ? Math.round(+feedback.score) : null; cefr = feedback.cefr || null;
      feedback.score = score;
    } catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; feedback = { source: 'basic', aiError: e.message, ...basicWritingCheck(text) }; }
  } else feedback = { source: 'basic', ...basicWritingCheck(text) };
  if (feedback.source === 'basic' && task) { feedback.wordTarget = [task.minWords, task.maxWords]; feedback.model = task.model; feedback.model_ar = task.model_ar; }
  const w = { id: newId(), task_id: taskId, text, feedback, score, cefr, source, created_at: nowStr() };
  S.writings.push(w); saveItem('writings', w);
  const corrections = feedback.corrections || feedback.issues || [];
  for (const c of corrections.slice(0, 25)) addMistake({ tag: c.tag || 'other', source: `writing:${taskId}`, prompt: c.rule || 'Skriving', user_answer: c.original, correct_answer: c.corrected || '', explanation_ar: [c.explanation_ar, c.cause_ar].filter(Boolean).join(' — ') });
  for (const c of corrections) logAttempt({ kind: 'writing', ref: taskId, exerciseId: 'writing', tag: c.tag || 'other', score: 0, keepScore: false });
  return { id: w.id, feedback, score, cefr };
}

function examPayload(exam) {
  return {
    ...exam,
    parts: exam.parts.map((p) => p.reading
      ? { ...p, text: (() => { const t = content.readingById.get(p.reading); return { id: t.id, title: t.title, text: t.text, level: t.level, questions: t.questions.filter((q) => q.type !== 'open' || exam.includeOpen).map(publicExercise) }; })() }
      : { ...p, task: content.writingById.get(p.writing) }),
  };
}
const fold = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u064B-\u0652]/g, '').replace(/^(å|en|ei|et) /, '').trim();
const findSession = (sid) => S.exams.find((s) => String(s.id) === String(sid)) || fail(404, 'غير موجود');

// ================================================================ routes
const routes = [];
const on = (method, pattern, fn) => routes.push([method, new RegExp('^' + pattern.replace(/:(\w+)/g, '([^/]+)') + '$'), fn]);

on('GET', '/status', () => ({ ai: { available: ai.aiAvailable() }, tts: { provider: caps.tts ? 'claude' : 'browser', voices: [] }, dictation: !!caps.dictation, storage: persist.mode }));
on('GET', '/dashboard', () => dashboard());

on('GET', '/curriculum', () => {
  const states = Object.fromEntries(lessonStates().map((s) => [s.id, s]));
  return { chapters: content.chapters.map((c) => ({ no: c.no, title: c.title, title_ar: c.title_ar, pages: c.pages, emoji: c.emoji, theme_ar: c.theme_ar, grammar: c.grammar,
    lessons: c.lessons.map((l) => ({ id: l.id, title: l.title, title_ar: l.title_ar, page: l.page, pageEnd: l.pageEnd, emoji: l.emoji, ...states[l.id] })) })) };
});
on('GET', '/lessons/:id', ({ p }) => {
  const l = content.lessonById.get(p[0]) || fail(404, 'الدرس غير موجود');
  const states = lessonStates(); const idx = states.findIndex((s) => s.id === l.id);
  if (states[idx].state === 'locked') fail(403, 'هذا الدرس مقفل. أكمل الدرس السابق أولاً (كل التمارين بنسبة 70% على الأقل).', { locked: true, previous: states[idx - 1]?.id });
  const chapter = content.chapters.find((c) => c.no === l.chapter);
  return { lesson: { ...l, exercises: (l.exercises || []).map(publicExercise) },
    chapter: { no: chapter.no, title: chapter.title, title_ar: chapter.title_ar, grammar: chapter.grammar.map((g) => ({ id: g, title_ar: content.grammarById.get(g)?.title_ar, title: content.grammarById.get(g)?.title })) },
    scores: itemScores('lesson', l.id), state: states[idx], prev: states[idx - 1]?.id || null, next: states[idx + 1] ? { id: states[idx + 1].id, state: states[idx + 1].state } : null };
});
on('POST', '/answer', async ({ b }) => {
  const { kind, ref, exerciseId, answer } = b;
  const ex = findExercise(String(exerciseId)) || fail(404, 'التمرين غير موجود');
  if (kind === 'lesson' && !isLessonOpen(ref)) fail(403, 'الدرس مقفل');
  let context = '';
  if (kind === 'reading') context = content.readingById.get(ref)?.text || '';
  if (kind === 'lesson') context = (content.lessonById.get(ref)?.text || []).map((s) => s.no).join(' ');
  const result = await grade(ex, answer, { context });
  recordAttempt({ kind, ref, ex, answer, result });
  let progress = null;
  if (kind === 'lesson') progress = updateItemProgress('lesson', ref, content.lessonById.get(ref).exercises.map((e) => e.id));
  if (kind === 'grammar') progress = updateItemProgress('grammar', ref, content.grammarById.get(ref).exercises.map((e) => e.id));
  if (kind === 'reading') progress = updateItemProgress('reading', ref, content.readingById.get(ref).questions.map((e) => e.id));
  if (kind === 'book') { const n = S.booknotes.find((x) => 'p' + x.id === ref); if (n?.exercises) progress = updateItemProgress('book', ref, n.exercises.map((e) => e.id)); }
  let remedial = null;
  if (result.score < 0.6 && ex.tag) { const n = openMistakeCount(ex.tag); if (n >= 3) remedial = { tag: ex.tag, count: n, label_ar: content.tags[ex.tag]?.ar || ex.tag }; }
  return { ...result, correct: result.score >= 0.6, progress, remedial, grammarLink: content.tags[ex.tag]?.grammar || null };
});

on('GET', '/grammar', () => {
  const prog = progressMap('grammar'); const m = mastery();
  return { topics: content.grammar.topics.map((t) => ({ id: t.id, title: t.title, title_ar: t.title_ar, level: t.level, chapter: t.chapter, bookPages: t.bookPages, status: prog[t.id]?.status || null, score: prog[t.id]?.score ?? null, mastery: m[t.tag] ? Math.round(m[t.tag].value * 100) : null })) };
});
on('GET', '/grammar/:id', ({ p }) => {
  const t = content.grammarById.get(p[0]) || fail(404, 'غير موجود');
  return { topic: { ...t, exercises: t.exercises.map(publicExercise) }, scores: itemScores('grammar', t.id) };
});
on('POST', '/explain', async ({ b }) => {
  const { topicId, section = 0, mistake = '' } = b;
  const t = content.grammarById.get(topicId); const sec = t?.sections?.[section] || fail(404, 'غير موجود');
  if (ai.aiAvailable()) {
    try { return { source: 'ai', ...(await ai.explainDifferently({ topic: `${t.title} – ${sec.title || ''}`, explanation: sec.explain_ar, mistake })) }; }
    catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; }
  }
  return { source: 'builtin', explanation_ar: sec.alt_ar || t.alt_ar || 'لا يوجد شرح بديل لهذا الجزء بعد.', examples: sec.examples || [], steps_ar: [], analogy_ar: '', mini_check: [] };
});

on('GET', '/practice/:tag', async ({ p, q }) => {
  const tag = p[0];
  const mistakes = S.mistakes.filter((m) => m.tag === tag && !m.resolved).slice(-10).reverse();
  const exercises = bankForTag(tag, 8);
  let generated = false, aiError = null;
  if ((q.get('ai') === '1' || exercises.length < 5) && ai.aiAvailable()) {
    try {
      const r = await ai.generateExercises({ topic: tag, description: content.tags[tag]?.description || content.tags[tag]?.no || '', level: estimateLevel() || 'B1', count: 6, mistakes: mistakes.map((m) => `${m.prompt} | answered: ${m.user_answer} | correct: ${m.correct_answer}`) });
      for (const e of (r.exercises || []).filter((x) => x && x.q && x.answer)) {
        e.id = 'gen:' + newId(); e.tag = tag;
        if (!e.accept?.length) delete e.accept;
        if (!e.options?.length) delete e.options;
        if (e.type === 'tf') e.options = ['Riktig', 'Galt'];
        if ((e.type === 'mcq' || e.type === 'order') && !e.options) continue;
        S.gen.push(e); exercises.push(e);
      }
      while (S.gen.length > 80) S.gen.shift();
      saveDoc('gen'); generated = true;
    } catch (e) { if (!(e instanceof ai.AiUnavailable)) throw e; aiError = e.message; }
  }
  const w = weakPoints().find((x) => x.tag === tag);
  return { tag, label_ar: content.tags[tag]?.ar || tag, label_no: content.tags[tag]?.no || tag, grammar: content.tags[tag]?.grammar || null, info: w || null, mistakes, exercises: exercises.map(publicExercise), generated, aiError, aiAvailable: ai.aiAvailable() };
});

on('GET', '/reading', () => {
  const prog = progressMap('reading');
  return { texts: content.reading.texts.filter((t) => !t.examOnly).map((t) => ({ id: t.id, title: t.title, title_ar: t.title_ar, level: t.level, topic_ar: t.topic_ar, emoji: t.emoji, words: t.text.split(/\s+/).length, status: prog[t.id]?.status || null, score: prog[t.id]?.score ?? null })) };
});
on('GET', '/reading/:id', ({ p }) => {
  const t = content.readingById.get(p[0]);
  if (!t || t.examOnly) fail(404, 'غير موجود');
  return { text: { ...t, questions: t.questions.map(publicExercise) }, scores: itemScores('reading', t.id) };
});
on('POST', '/translate', async ({ b }) => {
  const text = String(b.text || '').trim() || fail(400, 'لا يوجد نص');
  try { return await ai.translateText({ text, purpose: b.purpose || 'textbook' }); }
  catch (e) { if (e instanceof ai.AiUnavailable) fail(503, e.message); throw e; }
});

on('GET', '/writing', () => ({ tasks: content.writing.tasks.filter((t) => !t.examOnly), history: [...S.writings].reverse().map(({ id, task_id, score, cefr, source, created_at }) => ({ id, task_id, score, cefr, source, created_at })) }));
on('GET', '/writings/:id', ({ p }) => {
  const w = S.writings.find((x) => String(x.id) === p[0]) || fail(404, 'غير موجود');
  return { ...w, task: content.writingById.get(w.task_id) || null };
});
on('POST', '/writing/:id/submit', async ({ p, b }) => {
  const text = String(b.text || '').trim();
  if (text.split(/\s+/).length < 5) fail(400, 'النص قصير جداً');
  if (text.length > 8000) fail(400, 'النص طويل جداً');
  return evaluateWriting(p[0], text, 'practice');
});

on('GET', '/diagnostic', () => ({ intro_ar: content.diagnostic.intro_ar, questions: content.diagnostic.questions.map(publicExercise), previous: S.profile.diagnostic || null }));
on('POST', '/diagnostic/submit', async ({ b }) => {
  const answers = b.answers || {};
  const byLevel = {}; const byTag = {}; const details = [];
  for (const q of content.diagnostic.questions) {
    const r = await grade(q, answers[q.id] ?? '');
    recordAttempt({ kind: 'diagnostic', ref: 'main', ex: q, answer: answers[q.id] ?? '', result: r });
    (byLevel[q.level] ??= []).push(r.score);
    if (q.tag) (byTag[q.tag] ??= []).push(r.score);
    details.push({ id: q.id, score: r.score, correct_answer: r.correct_answer, explain_ar: r.explain_ar });
  }
  const pct = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  let level = 'B1-';
  if (byLevel.B1 && pct(byLevel.B1) >= 0.6) level = 'B1';
  if (level === 'B1' && byLevel.B2 && pct(byLevel.B2) >= 0.6) level = 'B2';
  const levelScores = Object.fromEntries(Object.entries(byLevel).map(([k, v]) => [k, Math.round(pct(v) * 100)]));
  const weakTags = Object.entries(byTag).filter(([, v]) => pct(v) < 0.6).map(([t]) => ({ tag: t, ar: content.tags[t]?.ar || t, grammar: content.tags[t]?.grammar || null }));
  const data = { level, levelScores, weakTags, details, date: new Date().toISOString() };
  S.profile.diagnostic = data; S.profile.level = level; saveDoc('profile');
  return data;
});

on('GET', '/exams', () => ({
  exams: content.exams.exams.map(({ id, title, title_ar, level, type, minutes, description_ar }) => ({ id, title, title_ar, level, type, minutes, description_ar })),
  sessions: [...S.exams].reverse().map(({ id, exam_id, started_at, finished_at, result }) => ({ id, exam_id, started_at, finished_at, result: result || null })),
  disclaimer_ar: content.exams.disclaimer_ar,
}));
on('POST', '/exams/:id/start', ({ p }) => {
  const exam = content.examById.get(p[0]) || fail(404, 'غير موجود');
  const deadline = new Date(Date.now() + exam.minutes * 60e3).toISOString();
  const s = { id: newId(), exam_id: exam.id, started_at: nowStr(), deadline, finished_at: null, answers: {}, result: null };
  S.exams.push(s); saveItem('exams', s);
  return { sessionId: s.id, deadline, exam: examPayload(exam) };
});
on('GET', '/exams/session/:sid', ({ p }) => { const s = findSession(p[0]); return { session: s, exam: examPayload(content.examById.get(s.exam_id)) }; });
on('POST', '/exams/session/:sid/save', ({ p, b }) => {
  const s = findSession(p[0]); if (s.finished_at) fail(404, 'الجلسة منتهية');
  s.answers = b.answers || {}; saveItem('exams', s); return { ok: true };
});
on('POST', '/exams/session/:sid/finish', async ({ p, b }) => {
  const s = findSession(p[0]);
  if (s.finished_at) return s.result;
  const answers = b.answers || s.answers || {};
  const exam = content.examById.get(s.exam_id);
  const late = Date.now() > new Date(s.deadline).getTime() + 60e3;
  const parts = []; let total = 0, max = 0;
  for (const part of exam.parts) {
    if (part.reading) {
      const t = content.readingById.get(part.reading); const items = [];
      for (const q of t.questions.filter((x) => x.type !== 'open' || exam.includeOpen)) {
        const r = await grade(q, answers[q.id] ?? '', { context: t.text });
        recordAttempt({ kind: 'exam', ref: exam.id, ex: q, answer: answers[q.id] ?? '', result: r });
        items.push({ id: q.id, q: q.q, answer: answers[q.id] ?? '', score: r.score, correct_answer: r.correct_answer, explain_ar: r.feedback_ar || r.explain_ar });
      }
      const sc = items.reduce((a, x) => a + x.score, 0);
      total += sc; max += items.length;
      parts.push({ type: 'reading', title: t.title, score: sc, max: items.length, items });
    } else {
      const text = String(answers['writing:' + part.writing] || '').trim();
      let w = null;
      if (text.split(/\s+/).length >= 5) w = await evaluateWriting(part.writing, text, 'exam');
      const sc = w?.score != null ? w.score / 100 : null;
      parts.push({ type: 'writing', task: content.writingById.get(part.writing).title, writingId: w?.id || null, score: sc, cefr: w?.cefr || null, words: text ? text.split(/\s+/).length : 0, basic: w?.feedback?.source === 'basic' });
      if (sc != null) { total += sc * part.weight; max += part.weight; }
    }
  }
  const pct = max ? total / max : 0;
  const level = exam.level === 'B2' ? (pct >= 0.7 ? 'B2' : pct >= 0.45 ? 'B1' : 'B1-') : (pct >= 0.7 ? 'B1' : 'B1-');
  const result = { exam: exam.title, pct: Math.round(pct * 100), level, passed: pct >= 0.7, late, parts, finished: new Date().toISOString() };
  s.finished_at = nowStr(); s.answers = answers; s.result = result; saveItem('exams', s);
  return result;
});

on('GET', '/cards', () => {
  const cards = [...S.cards].sort((a, b) => (a.due < b.due ? -1 : 1));
  const nowS = nowStr();
  return { cards, due: cards.filter((c) => c.due <= nowS) };
});
on('POST', '/cards', ({ b }) => {
  const word = String(b.word || '').slice(0, 120) || fail(400, 'لا توجد كلمة');
  const d = content.dictionary.find((w) => w.no.toLowerCase() === word.toLowerCase());
  const merged = { ...(d || {}), ...(b.data || {}) }; delete merged.src;
  for (const k of Object.keys(merged)) if (merged[k] == null) delete merged[k];
  const ex = S.cards.find((c) => c.word.toLowerCase() === word.toLowerCase());
  if (ex) { ex.data = merged; saveItem('cards', ex); }
  else { const c = { id: newId(), word, data: merged, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: nowStr(), created_at: nowStr() }; S.cards.push(c); saveItem('cards', c); }
  return { ok: true };
});
on('POST', '/cards/:id/review', ({ p, b }) => {
  const c = S.cards.find((x) => String(x.id) === p[0]) || fail(404, 'غير موجود');
  const qv = Math.max(0, Math.min(5, Number(b.quality ?? 0)));
  Object.assign(c, reviewCard(c, qv)); saveItem('cards', c);
  logAttempt({ kind: 'cards', ref: 'cards', exerciseId: 'card:' + c.word, tag: 'vocabulary', score: qv >= 3 ? 1 : 0, keepScore: false });
  return { ease: c.ease, interval: c.interval, reps: c.reps, lapses: c.lapses, due: c.due };
});
on('DELETE', '/cards/:id', ({ p }) => { S.cards = S.cards.filter((c) => String(c.id) !== p[0]); deleteItem('cards', p[0]); return { ok: true }; });

on('GET', '/dictionary', ({ q: query }) => {
  const q = fold(query.get('q') || '');
  if (!q) return { results: content.dictionary.slice(0, 60), total: content.dictionary.length };
  const scored = [];
  for (const w of content.dictionary) {
    const n = fold(w.no), a = fold(w.ar);
    let s = -1;
    if (n === q) s = 100; else if (n.startsWith(q)) s = 80; else if (n.includes(q)) s = 50;
    else if (a.split(/[،,؛ ]+/).includes(q)) s = 90; else if (a.includes(q)) s = 40;
    else if ((w.forms || '').toLowerCase().includes(q)) s = 30;
    if (s >= 0) scored.push([s - n.length / 100, w]);
  }
  scored.sort((x, y) => y[0] - x[0]);
  return { results: scored.slice(0, 80).map((x) => x[1]), total: scored.length };
});
on('POST', '/dictionary/lookup', async ({ b }) => {
  const word = String(b.word || '').trim().slice(0, 80) || fail(400, 'لا توجد كلمة');
  try {
    return await ai.aiJSON('lookup', {
      prompt: `Explain the Norwegian word or expression "${word}" for an Arabic-speaking B1 learner. Give base form (with en/ei/et or å), part of speech, inflected forms, Arabic meaning(s), a fitting emoji, an English search keyword for a picture, 2 everyday example sentences with Arabic translation, and a short Arabic usage note.`,
      schema: { type: 'object', additionalProperties: false, required: ['no', 'pos', 'forms', 'ar', 'emoji', 'img', 'examples', 'note_ar'], properties: { no: { type: 'string' }, pos: { type: 'string' }, forms: { type: 'string' }, ar: { type: 'string' }, emoji: { type: 'string' }, img: { type: 'string' }, note_ar: { type: 'string' }, examples: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['no', 'ar'], properties: { no: { type: 'string' }, ar: { type: 'string' } } } } } },
      effort: 'low', cache: true,
    });
  } catch (e) { if (e instanceof ai.AiUnavailable) fail(503, e.message); throw e; }
});

on('GET', '/mistakes', () => ({
  mistakes: [...S.mistakes].sort((a, b) => (a.resolved - b.resolved) || (b.id - a.id)).slice(0, 300).map((m) => ({ ...m, tag_ar: content.tags[m.tag]?.ar || m.tag, grammar: content.tags[m.tag]?.grammar || null })),
  weak: weakPoints(),
  mastery: Object.entries(mastery()).map(([tag, v]) => ({ tag, ar: content.tags[tag]?.ar || tag, value: Math.round(v.value * 100), n: v.n })),
}));
on('POST', '/mistakes/:id/resolve', ({ p }) => { resolveMistake(S.mistakes.find((m) => String(m.id) === p[0])); return { ok: true }; });

on('GET', '/chat', () => ({ messages: S.chat.slice(-60), aiAvailable: ai.aiAvailable() }));
on('DELETE', '/chat', () => { S.chat = []; saveDoc('chat'); return { ok: true }; });
on('POST', '/chat', async ({ b }) => {
  const message = String(b.message || '').trim().slice(0, 2000) || fail(400, 'الرسالة فارغة');
  const hist = S.chat.slice(-16).map((m) => ({ role: m.role, content: m.role === 'assistant' ? (m.content?.reply || String(m.content)) : m.content }));
  while (hist.length && hist[0].role !== 'user') hist.shift();
  const d = dashboard();
  const profile = { level: d.level, currentLesson: d.lessons.current, weakPoints: d.weak.map((w) => w.label_no), recentMistakes: S.mistakes.slice(-5).map(({ prompt, user_answer, correct_answer }) => ({ prompt, user_answer, correct_answer })) };
  let reply;
  try { reply = await ai.teacherReply({ history: hist, message, profile }); }
  catch (e) { if (e instanceof ai.AiUnavailable) fail(503, e.message); throw e; }
  reply = { reply: String(reply.reply || ''), norwegian_examples: reply.norwegian_examples || [], suggested_action: reply.suggested_action || 'none', suggested_ref: reply.suggested_ref || '' };
  S.chat.push({ id: newId(), role: 'user', content: message, created_at: nowStr() }, { id: newId(), role: 'assistant', content: reply, created_at: nowStr() });
  while (S.chat.length > 60) S.chat.shift();
  saveDoc('chat');
  return reply;
});

on('GET', '/pronunciation', () => content.pronunciation);
on('POST', '/pronunciation/feedback', async ({ b }) => {
  const { target = '', heard = '', id } = b;
  const simple = (s) => String(s).toLowerCase().replace(/[^a-zæøå ]/g, '').split(/\s+/).filter(Boolean);
  const t = simple(target), h = simple(heard);
  const hit = t.filter((w) => h.includes(w)).length;
  const local = { score: t.length ? hit / t.length : 0, missing: t.filter((w) => !h.includes(w)) };
  let aiFb = null;
  if (ai.aiAvailable() && heard && local.score < 1 && !String(id || '').startsWith('pair:')) { try { aiFb = await ai.pronunciationFeedback({ target, heard }); } catch { /* optional */ } }
  logAttempt({ kind: 'pron', ref: 'pron', exerciseId: String(id || target).slice(0, 100), tag: 'pronunciation', score: local.score, keepScore: false });
  return { ...local, ai: aiFb };
});

// ---- the learner's own book: Claude's reading of each page, kept privately per learner
on('GET', '/booknotes/:page', ({ p }) => {
  const n = S.booknotes.find((x) => String(x.id) === p[0]);
  if (!n) return { note: null };
  return { note: { ...n, exercises: (n.exercises || []).map(publicExercise) }, scores: itemScores('book', 'p' + n.id) };
});
on('POST', '/booknotes/:page', ({ p, b }) => {
  const id = Number(p[0]); if (!(id > 0)) fail(400, 'صفحة غير صالحة');
  let n = S.booknotes.find((x) => x.id === id);
  if (!n) { n = { id, created_at: nowStr() }; S.booknotes.push(n); }
  if (b.explain) n.explain = b.explain;
  if (b.exercises) {
    n.exercises = b.exercises.filter((e) => e && e.q && e.answer && ['mcq', 'tf', 'fill', 'translate', 'order'].includes(e.type)).map((e, i) => {
      const x = { type: e.type, q: String(e.q), q_ar: String(e.q_ar || ''), answer: String(e.answer), explain_ar: String(e.explain_ar || ''), tag: content.tags[e.tag] ? e.tag : 'reading', id: `book:p${id}#${i + 1}` };
      if (e.accept?.length) x.accept = e.accept.map(String);
      if (e.type === 'tf') x.options = ['Riktig', 'Galt'];
      else if (e.options?.length) x.options = e.options.map(String);
      if (e.type === 'order' && !x.options) x.options = x.answer.split(/\s+/);
      if (e.type === 'mcq' && !x.options?.includes(x.answer)) return null;
      return x;
    }).filter(Boolean);
    delete S.progress['book|p' + id]; delete S.scores['book|p' + id];
  }
  n.updated_at = nowStr(); saveItem('booknotes', n);
  return { ok: true };
});

on('GET', '/stats', () => ({ days: Object.entries(S.days).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-30).map(([d, v]) => ({ d, n: v.n, avg: v.n ? v.sum / v.n : 0 })) }));

// ================================================================ dispatcher
export async function handle(method, url, body) {
  const [path, qs] = url.split('?');
  for (const [m, re, fn] of routes) {
    if (m !== method) continue;
    const match = path.match(re);
    if (!match) continue;
    return fn({ p: match.slice(1).map(decodeURIComponent), q: new URLSearchParams(qs || ''), b: body || {} });
  }
  fail(404, 'غير موجود');
}
