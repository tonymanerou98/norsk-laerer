// Content integrity: every exercise's own answer must grade as correct, and every tag must exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.AI_DISABLED = 'true';
const { loadContent } = await import('../server/content.js');
const { grade } = await import('../server/grading.js');
const content = loadContent();

test('all exercises grade their own answer as correct', async () => {
  const bad = [];
  for (const [id, ex] of content.exercise) {
    let answer = ex.answer;
    if (ex.type === 'match') answer = ex.pairs.map((p) => p.ar);
    if (ex.type === 'open') answer = ex.reference || ex.answer;
    if (ex.type === 'open' && !answer) continue;
    const r = await grade(ex, answer);
    if (r.score < 0.7) bad.push(`${id} [${ex.type}] score=${r.score}`);
  }
  assert.deepEqual(bad, []);
});

test('tags, ids and references are valid', () => {
  const problems = [];
  for (const [id, ex] of content.exercise) {
    if (!content.tags[ex.tag]) problems.push(`${id}: unknown tag ${ex.tag}`);
    if (ex.type === 'mcq' && !ex.options.includes(ex.answer)) problems.push(`${id}: answer not in options`);
    if (ex.type === 'tf' && !['Riktig', 'Galt'].includes(ex.answer)) problems.push(`${id}: tf answer ${ex.answer}`);
    if (!ex.explain_ar) problems.push(`${id}: missing explain_ar`);
  }
  for (const c of content.chapters) for (const g of c.grammar) if (!content.grammarById.get(g)) problems.push(`chapter ${c.no}: grammar ${g}`);
  for (const e of content.exams.exams) for (const p of e.parts) {
    if (p.reading && !content.readingById.get(p.reading)) problems.push(`${e.id}: reading ${p.reading}`);
    if (p.writing && !content.writingById.get(p.writing)) problems.push(`${e.id}: writing ${p.writing}`);
  }
  for (const l of content.lessons) for (const s of l.text) if (!s.no || !s.ar) problems.push(`${l.id}: text sentence missing translation`);
  assert.deepEqual(problems, []);
});
