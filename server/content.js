// Loads all curriculum JSON from /content and builds lookup indexes.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';

const DIR = path.join(ROOT, 'content');
const load = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));

export const content = {};

export function loadContent() {
  const chapters = [];
  for (const f of fs.readdirSync(path.join(DIR, 'chapters')).filter((x) => x.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b))) {
    chapters.push(load(path.join('chapters', f)));
  }
  content.chapters = chapters;
  content.lessons = chapters.flatMap((c) => c.lessons.map((l) => ({ ...l, chapter: c.no })));
  content.lessonById = new Map(content.lessons.map((l) => [l.id, l]));
  const topics = fs.readdirSync(path.join(DIR, 'grammar')).filter((x) => x.endsWith('.json')).map((f) => load(path.join('grammar', f)));
  content.grammar = { topics: topics.sort((a, b) => a.order - b.order) };
  content.grammarById = new Map(content.grammar.topics.map((t) => [t.id, t]));
  content.reading = load('reading.json');
  for (const t of content.reading.texts) t.text ??= (t.sentences || []).map((x) => (x.p ? '\n\n' : '') + x.no).join(' ').replace(/ \n\n/g, '\n\n').trim();
  content.readingById = new Map(content.reading.texts.map((t) => [t.id, t]));
  content.writing = load('writing.json');
  content.writingById = new Map(content.writing.tasks.map((t) => [t.id, t]));
  content.exams = load('exams.json');
  content.examById = new Map(content.exams.exams.map((e) => [e.id, e]));
  content.diagnostic = load('diagnostic.json');
  content.pronunciation = load('pronunciation.json');
  content.tags = load('tags.json');

  // give every exercise a stable id and remember where it lives
  content.exercise = new Map();
  const reg = (prefix, list = []) => list.forEach((ex, i) => { ex.id ??= `${prefix}#${i + 1}`; content.exercise.set(ex.id, ex); });
  for (const l of content.lessons) reg(`lesson:${l.id}`, l.exercises);
  for (const t of content.grammar.topics) reg(`grammar:${t.id}`, t.exercises);
  for (const t of content.reading.texts) reg(`reading:${t.id}`, t.questions);
  reg('diagnostic', content.diagnostic.questions);

  // dictionary: every vocab item of the course + the extra word list
  const dict = new Map();
  const add = (w, src) => {
    if (!w?.no || !w.ar) return;
    const key = w.no.toLowerCase();
    if (!dict.has(key)) dict.set(key, { no: w.no, ar: w.ar, emoji: w.emoji || '', pos: w.pos || '', forms: w.forms || '', ex: w.ex || '', ex_ar: w.ex_ar || '', img: w.img || '', src: [] });
    const d = dict.get(key);
    for (const k of ['emoji', 'pos', 'forms', 'ex', 'ex_ar', 'img']) if (!d[k] && w[k]) d[k] = w[k];
    if (src && !d.src.includes(src)) d.src.push(src);
  };
  for (const l of content.lessons) { (l.vocab || []).forEach((w) => add(w, l.id)); (l.expressions || []).forEach((w) => add(w, l.id)); }
  for (const t of content.reading.texts) (t.vocab || []).forEach((w) => add(w, t.id));
  for (const t of content.grammar.topics) (t.vocab || []).forEach((w) => add(w, t.id));
  for (const w of load('dictionary.json').words) add(w, 'dict');
  content.dictionary = [...dict.values()];
  return content;
}

/** Strip answers before sending exercises to the browser. */
export function publicExercise(ex) {
  const { answer, accept, explain_ar, reference, keywords, ...rest } = ex;
  if ((rest.type === 'order' || rest.type === 'mcq') && rest.options) rest.options = shuffle(rest.options, ex.id);
  if (rest.type === 'match' && rest.pairs) {
    rest.right = shuffle(rest.pairs.map((p) => p.ar), ex.id);
    rest.pairs = rest.pairs.map((p) => ({ no: p.no }));
  }
  return rest;
}

function shuffle(list, seed) {
  let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { h = (h * 1103515245 + 12345) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  if (a.join() === list.join() && a.length > 1) a.push(a.shift());
  return a;
}
