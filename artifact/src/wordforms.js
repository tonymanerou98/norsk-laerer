// Word forms: every word with its tenses (verbs), singular/plural (nouns) or degrees (adjectives),
// each form inside a short sentence with Arabic translation and audio. Made by Claude once, then saved.
import { $, $$, esc, html, toast, modal, playBtn, speak } from './core.js';
import { aiJSON, aiAvailable } from './ai.js';
import { S, saveItem } from './store.js';
import { content } from './content.js';

const key = (w) => String(w || '').trim().toLowerCase().replace(/\s+/g, ' ');
const hash = (s) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h; };
const cached = (w) => S.wordforms.find((x) => x.key === key(w))?.data || null;

const str = { type: 'string' };
const formSchema = { type: 'object', properties: { label_ar: str, form: str, sentence: str, sentence_ar: str }, required: ['label_ar', 'form', 'sentence', 'sentence_ar'], additionalProperties: false };
const wordSchema = { type: 'object', properties: { no: str, ar: str, pos_ar: str, forms: { type: 'array', items: formSchema }, note_ar: str }, required: ['no', 'ar', 'pos_ar', 'forms', 'note_ar'], additionalProperties: false };
const schema = { type: 'object', properties: { words: { type: 'array', items: wordSchema } }, required: ['words'], additionalProperties: false };

const PROMPT = (list) => `For each Norwegian (Bokmål) word or expression below, give ALL its important forms, and put EACH form in one short, natural everyday sentence (6–12 words, B1 level) with a natural Arabic translation of the sentence. Keep "no" exactly as given.

Which forms (use exactly these Arabic labels):
- Verb (also a verb expression like "å følge med på" or "ha råd til": conjugate the verb inside the expression):
  "المصدر (infinitiv)", "المضارع / الحاضر (presens)", "الماضي (preteritum)", "الماضي التام (perfektum)", "المستقبل (futurum)", "الأمر (imperativ)"
- Noun: "مفرد نكرة", "مفرد معرفة", "جمع نكرة", "جمع معرفة" (give the article: en/ei/et; for uncountable nouns give only singular forms and say so in note_ar)
- Adjective: "مذكر/مؤنث", "محايد (et)", "جمع / معرفة", "التفضيل (komparativ)", "الأعلى (superlativ)" (skip degrees that do not exist)
- Adverb, conjunction, fixed phrase without a verb: 3 forms labelled "جملة 1", "جملة 2", "جملة 3" (form = the word itself), one sentence in present, one in past, one as a question.
"form" is the bare form (e.g. "gikk", "har gått", "bilene"). The form must appear in its sentence exactly as written.
pos_ar: the part of speech in Arabic (فعل، اسم، صفة، ظرف، تعبير…). ar: the Arabic meaning. note_ar: one short Arabic tip (irregular verb, pronunciation trap, typical mistake), or "".

Words:
${JSON.stringify(list)}`;

/** Get forms for several words: cached ones at once, the rest in one Claude call. */
export async function getForms(words) {
  const need = words.filter((w) => !cached(w.no));
  if (need.length) {
    if (!aiAvailable()) throw new Error('التصريفات تحتاج Claude: افتح الموقع وأنت مسجّل في Claude واضغط «سماح».');
    for (let i = 0; i < need.length; i += 8) {
      const part = need.slice(i, i + 8);
      const r = await aiJSON('wordforms', { prompt: PROMPT(part.map((w) => ({ no: w.no, ar: w.ar || '' }))), schema, effort: 'medium' });
      for (const [j, d] of (r.words || []).entries()) {
        const src = part.find((w) => key(w.no) === key(d.no)) || part[j];
        if (!src || !d?.forms?.length) continue;
        const item = { id: hash(key(src.no)), key: key(src.no), data: { ...d, no: src.no } };
        S.wordforms = S.wordforms.filter((x) => x.key !== item.key).concat(item);
        saveItem('wordforms', item);
      }
    }
  }
  return words.map((w) => cached(w.no) || { no: w.no, ar: w.ar || '', pos_ar: '', forms: [], note_ar: 'لم تصل التصريفات. اضغط مرة أخرى.' });
}

const dictHint = (no) => content.dictionary?.find((d) => key(d.no) === key(no));

/** One word: table of forms, each with its sentence, audio and Arabic. */
export function formsHTML(d) {
  const all = d.forms.map((f) => `${f.form}. ${f.sentence}`).join(' ');
  return `<div class="wf card">
    <div class="row"><b class="no" lang="nb" dir="ltr" style="font-size:1.2rem">${esc(d.no)}</b>${playBtn(d.no)}${playBtn(d.no, '🐢', 'ببطء').replace('<button', '<button data-slow')}
      <span>— ${esc(d.ar)}</span>${d.pos_ar ? `<span class="badge">${esc(d.pos_ar)}</span>` : ''}<span class="spacer"></span>
      ${d.forms.length ? `<button class="btn small" data-say="${esc(all)}">▶️ استمع للكل</button><button class="btn small" data-say="${esc(all)}" data-slow>🐢 للكل</button>` : ''}</div>
    ${d.forms.length ? `<div class="table-wrap"><table class="t wf-t"><tbody>${d.forms.map((f) => `<tr>
      <th>${esc(f.label_ar)}</th>
      <td class="no" lang="nb" dir="ltr"><b>${esc(f.form)}</b> ${playBtn(f.form)}</td>
      <td><div class="no" lang="nb" dir="ltr">${markForm(f.sentence, f.form)} ${playBtn(f.sentence)}${playBtn(f.sentence, '🐢', 'ببطء').replace('<button', '<button data-slow')}</div><div class="small muted">${esc(f.sentence_ar)}</div></td></tr>`).join('')}</tbody></table></div>` : ''}
    ${d.note_ar ? `<div class="small alert">💡 ${esc(d.note_ar)}</div>` : ''}</div>`;
}
function markForm(sentence, form) {
  const s = esc(sentence), f = esc(form);
  const i = f ? s.toLowerCase().indexOf(f.toLowerCase()) : -1;
  return i < 0 ? s : `${s.slice(0, i)}<mark class="hl">${s.slice(i, i + f.length)}</mark>${s.slice(i + f.length)}`;
}

/** Fill `el` with forms of `words` ([{no, ar}]). */
export async function showForms(el, words) {
  const ready = words.every((w) => cached(w.no));
  if (!ready) html(el, `<div class="loading">… المعلم يكتب التصريفات والجمل (${words.length} كلمات، قد يستغرق دقيقة)</div>`);
  try { html(el, (await getForms(words)).map(formsHTML).join('')); }
  catch (e) {
    const fall = words.map((w) => dictHint(w.no)).filter((d) => d?.forms || d?.ex);
    html(el, `<div class="alert bad">⚠️ ${esc(e.message)}</div>${fall.map((d) => `<div class="example"><b class="no">${esc(d.no)}</b> ${playBtn(d.no)} <span class="small muted no" dir="ltr">${esc(d.forms)}</span>${d.ex ? `<div class="no">${esc(d.ex)} ${playBtn(d.ex)}</div><div class="small muted">${esc(d.ex_ar)}</div>` : ''}</div>`).join('')}<button class="btn small wf-retry">🔄 حاول مرة أخرى</button>`);
    $('.wf-retry', el).onclick = () => showForms(el, words);
  }
}

/** Popup with one word's forms. */
export function openForms(no, ar = '') {
  modal(`<h2>📚 تصريفات وجمل</h2><div class="wf-slot"></div>`, (body) => showForms($('.wf-slot', body), [{ no, ar }]));
}

/** Small button that opens the forms popup. */
export const formsBtn = (no, ar = '') => `<button class="play" data-forms="${esc(no)}" data-forms-ar="${esc(ar)}" title="التصريفات والجمل" aria-label="التصريفات والجمل">📚</button>`;

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-forms]');
  if (b) { e.preventDefault(); openForms(b.dataset.forms, b.dataset.formsAr || ''); }
});
export const formsReady = (no) => !!cached(no);
export { $$ };
