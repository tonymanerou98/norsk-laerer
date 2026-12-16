// The "personal teacher": progress, mastery, weak points, remedial work, gating, SRS and daily plan.
import { db, j, logEvent } from './db.js';
import { content } from './content.js';

export const PASS = 0.7;           // lesson pass mark
const WEAK = 0.6;                  // mastery below this = weak
const REPEAT_LIMIT = 3;            // open mistakes on same tag → remedial required

export function recordAttempt(userId, { kind, ref, ex, answer, result, source }) {
  db.prepare('INSERT INTO attempts (user_id, kind, ref_id, exercise_id, tag, answer, score) VALUES (?,?,?,?,?,?,?)')
    .run(userId, kind, ref, ex.id, ex.tag || null, typeof answer === 'string' ? answer : JSON.stringify(answer), result.score);
  if (result.score < 0.6) {
    db.prepare('INSERT INTO mistakes (user_id, tag, source, prompt, user_answer, correct_answer, explanation_ar) VALUES (?,?,?,?,?,?,?)')
      .run(userId, ex.tag || null, source || `${kind}:${ref}`, [ex.q, ex.q_ar].filter(Boolean).join(' — '),
        typeof answer === 'string' ? answer : JSON.stringify(answer), String(result.correct_answer ?? ''), result.feedback_ar || result.explain_ar || '');
  } else if (ex.tag && (kind === 'remedial' || kind === 'grammar' || kind === 'review')) {
    // a correct answer on a practice item resolves the oldest open mistake of the same tag
    db.prepare(`UPDATE mistakes SET resolved = 1 WHERE id = (SELECT id FROM mistakes WHERE user_id = ? AND tag = ? AND resolved = 0 ORDER BY id LIMIT 1)`).run(userId, ex.tag);
  }
}

/** Latest score per exercise for an item (lesson/grammar/reading). */
export function itemScores(userId, kind, ref) {
  const rows = db.prepare(`SELECT exercise_id, score FROM attempts WHERE id IN (
    SELECT MAX(id) FROM attempts WHERE user_id = ? AND kind = ? AND ref_id = ? GROUP BY exercise_id)`).all(userId, kind, ref);
  return Object.fromEntries(rows.map((r) => [r.exercise_id, r.score]));
}

export function updateItemProgress(userId, kind, ref, exerciseIds) {
  const scores = itemScores(userId, kind, ref);
  const answered = exerciseIds.filter((id) => id in scores);
  const avg = answered.length ? answered.reduce((s, id) => s + scores[id], 0) / exerciseIds.length : 0;
  const complete = answered.length === exerciseIds.length && avg >= PASS;
  const prev = db.prepare('SELECT * FROM progress WHERE user_id = ? AND kind = ? AND item_id = ?').get(userId, kind, ref);
  const status = complete || prev?.status === 'completed' ? 'completed' : 'started';
  const best = Math.max(prev?.best_score ?? 0, avg);
  db.prepare(`INSERT INTO progress (user_id, kind, item_id, status, score, best_score, data, updated_at) VALUES (?,?,?,?,?,?,?,datetime('now'))
    ON CONFLICT(user_id, kind, item_id) DO UPDATE SET status = excluded.status, score = excluded.score, best_score = excluded.best_score, data = excluded.data, updated_at = excluded.updated_at`)
    .run(userId, kind, ref, status, avg, best, JSON.stringify({ answered: answered.length, total: exerciseIds.length }));
  if (complete && prev?.status !== 'completed') logEvent(userId, 'completed', { kind, ref, score: avg });
  return { answered: answered.length, total: exerciseIds.length, score: avg, complete: status === 'completed', justCompleted: complete && prev?.status !== 'completed' };
}

export function progressMap(userId, kind) {
  return Object.fromEntries(db.prepare('SELECT * FROM progress WHERE user_id = ? AND kind = ?').all(userId, kind).map((r) => [r.item_id, { ...r, data: j(r.data, {}) }]));
}

/** Lesson gating: a lesson is open when the previous one is completed. */
export function lessonStates(userId) {
  const prog = progressMap(userId, 'lesson');
  let prevDone = true;
  return content.lessons.map((l) => {
    const p = prog[l.id];
    const state = p?.status === 'completed' ? 'completed' : prevDone ? (p ? 'in_progress' : 'open') : 'locked';
    prevDone = state === 'completed';
    return { id: l.id, chapter: l.chapter, state, score: p?.score ?? null, answered: p?.data?.answered ?? 0, total: (l.exercises || []).length };
  });
}

export function isLessonOpen(userId, lessonId) {
  return lessonStates(userId).find((s) => s.id === lessonId)?.state !== 'locked';
}

/** Mastery per tag: exponential moving average of scores (recent answers weigh more). */
export function mastery(userId) {
  const rows = db.prepare('SELECT tag, score FROM attempts WHERE user_id = ? AND tag IS NOT NULL ORDER BY id').all(userId);
  const m = {};
  for (const r of rows) {
    const cur = m[r.tag] || { value: 0.5, n: 0 };
    cur.value = cur.n === 0 ? r.score : cur.value * 0.7 + r.score * 0.3;
    cur.n++;
    m[r.tag] = cur;
  }
  return m;
}

export function weakPoints(userId) {
  const m = mastery(userId);
  const open = db.prepare(`SELECT tag, COUNT(*) n FROM mistakes WHERE user_id = ? AND resolved = 0 AND tag IS NOT NULL
    AND created_at > datetime('now','-14 days') GROUP BY tag`).all(userId);
  const openMap = Object.fromEntries(open.map((r) => [r.tag, r.n]));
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

/** Exercises from the whole bank that train a tag (for remedial practice). */
export function bankForTag(tag, limit = 8, excludeIds = new Set()) {
  const pool = [...content.exercise.values()].filter((e) => e.tag === tag && e.type !== 'open' && !excludeIds.has(e.id));
  for (let i = pool.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [pool[i], pool[k]] = [pool[k], pool[i]]; }
  return pool.slice(0, limit);
}

// ---------- SM-2 spaced repetition ----------
export function reviewCard(card, quality) { // quality 0..5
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

// ---------- level estimate & daily plan ----------
const LEVELS = ['A1', 'A2', 'B1', 'B2'];
export function estimateLevel(userId) {
  const u = db.prepare('SELECT level FROM users WHERE id = ?').get(userId);
  const evidence = [];
  const diag = db.prepare("SELECT data FROM progress WHERE user_id = ? AND kind = 'diagnostic' AND item_id = 'main'").get(userId);
  if (diag) evidence.push(j(diag.data, {}).level);
  for (const w of db.prepare('SELECT cefr FROM writings WHERE user_id = ? AND cefr IS NOT NULL ORDER BY id DESC LIMIT 3').all(userId)) evidence.push(w.cefr.replace('+', ''));
  for (const e of db.prepare('SELECT result FROM exam_sessions WHERE user_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT 3').all(userId)) {
    const r = j(e.result, {}); if (r.level) evidence.push(r.level);
  }
  const idx = evidence.map((l) => LEVELS.indexOf(l)).filter((i) => i >= 0);
  if (!idx.length) return u?.level || null;
  const avg = Math.round(idx.reduce((a, b) => a + b, 0) / idx.length);
  return LEVELS[avg];
}

export function dashboard(userId) {
  const states = lessonStates(userId);
  const current = states.find((s) => s.state !== 'completed' && s.state !== 'locked');
  const due = db.prepare("SELECT COUNT(*) n FROM cards WHERE user_id = ? AND due <= datetime('now')").get(userId).n;
  const totalCards = db.prepare('SELECT COUNT(*) n FROM cards WHERE user_id = ?').get(userId).n;
  const weak = weakPoints(userId);
  const level = estimateLevel(userId);
  const diagDone = !!db.prepare("SELECT 1 FROM progress WHERE user_id = ? AND kind = 'diagnostic'").get(userId);
  const grammar = progressMap(userId, 'grammar');
  const reading = progressMap(userId, 'reading');
  const writings = db.prepare('SELECT COUNT(*) n, AVG(score) avg FROM writings WHERE user_id = ?').get(userId);
  const exams = db.prepare('SELECT exam_id, result, finished_at FROM exam_sessions WHERE user_id = ? AND result IS NOT NULL ORDER BY id DESC LIMIT 5').all(userId).map((e) => ({ ...e, result: j(e.result, {}) }));
  const openMistakes = db.prepare('SELECT COUNT(*) n FROM mistakes WHERE user_id = ? AND resolved = 0').get(userId).n;
  const answeredToday = db.prepare("SELECT COUNT(*) n FROM attempts WHERE user_id = ? AND date(created_at) = date('now')").get(userId).n;
  const days = db.prepare('SELECT DISTINCT date(created_at) d FROM attempts WHERE user_id = ? ORDER BY d DESC LIMIT 60').all(userId).map((r) => r.d);
  let streak = 0; const today = new Date();
  for (let i = 0; i < 60; i++) { const d = new Date(today - i * 864e5).toISOString().slice(0, 10); if (days.includes(d)) streak++; else if (i > 0) break; }

  // ---- the teacher's plan for today ----
  const plan = [];
  if (!diagDone) plan.push({ type: 'diagnostic', title_ar: 'ابدأ باختبار تحديد المستوى', href: '#/diagnostic', priority: 0 });
  const required = weak.filter((w) => w.required);
  for (const w of required) plan.push({ type: 'remedial', title_ar: `تمارين إضافية إلزامية: ${w.label_ar} (أخطاء متكررة: ${w.openMistakes})`, href: `#/practice/${encodeURIComponent(w.tag)}`, priority: 1 });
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
  const nextReading = content.reading.texts.find((t) => reading[t.id]?.status !== 'completed' && (lvl === 'B2' || t.level.startsWith('B1') || t.level.startsWith('A2')));
  if (nextReading) plan.push({ type: 'reading', title_ar: `قراءة: ${nextReading.title} (${nextReading.level})`, href: `#/reading/${nextReading.id}`, priority: 6 });
  const lastWriting = db.prepare('SELECT created_at FROM writings WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId);
  if (!lastWriting || Date.now() - new Date(lastWriting.created_at + 'Z') > 3 * 864e5) plan.push({ type: 'writing', title_ar: 'مهمة كتابة (مرة كل 2–3 أيام)', href: '#/writing', priority: 7 });

  return {
    level, diagnosticDone: diagDone, streak, answeredToday,
    lessons: { completed: states.filter((s) => s.state === 'completed').length, total: states.length, current: current?.id || null },
    grammar: { completed: Object.values(grammar).filter((p) => p.status === 'completed').length, total: content.grammar.topics.length },
    reading: { completed: Object.values(reading).filter((p) => p.status === 'completed').length, total: content.reading.texts.filter((t) => !t.examOnly).length },
    writing: { count: writings.n, avg: writings.avg },
    cards: { due, total: totalCards },
    openMistakes, weak, exams, plan,
  };
}
