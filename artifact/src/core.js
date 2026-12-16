// Core helpers shared by all views: API, escaping, audio, speech, images, exercises.
import { handle, HttpError } from './local-server.js';
import { caps, refused } from './caps.js';

// ---------------------------------------------------------------- DOM & text
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Norwegian text with *highlight* markers → safe HTML */
export const hl = (s) => esc(s).replace(/\*([^*]+)\*/g, '<mark class="hl">$1</mark>');
export const no = (s, cls = '') => `<span class="no ${cls}" lang="nb">${hl(s)}</span>`;
export const nl2br = (s) => esc(s).replace(/\n/g, '<br>');
export const pct = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
export function html(el, markup) { el.innerHTML = markup; return el; }

// ---------------------------------------------------------------- API
export class ApiError extends Error { constructor(msg, status, body) { super(msg); this.status = status; this.body = body; } }
/** All data calls go to the in-page learning server (local-server.js). */
export async function api(method, url, body) {
  try { return await handle(method, url, body); }
  catch (e) { if (e instanceof HttpError) throw new ApiError(e.message, e.status, e.body); console.error(e); throw new ApiError('خطأ: ' + (e?.message || e), 500); }
}
export const GET = (u, o) => api('GET', u, undefined, o);
export const POST = (u, b, o) => api('POST', u, b ?? {}, o);
export const DEL = (u) => api('DELETE', u);

// ---------------------------------------------------------------- feedback UI
let toastTimer;
export function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
export function modal(markup, onMount) {
  const m = $('#modal'); html($('.modal-body', m), markup); m.hidden = false;
  const close = () => { m.hidden = true; html($('.modal-body', m), ''); };
  $('.modal-close', m).onclick = close;
  m.onclick = (e) => { if (e.target === m) close(); };
  onMount?.($('.modal-body', m), close);
  return close;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) $('#modal .modal-close').click(); });
/** In-page yes/no dialog (the artifact frame has no confirm()). */
export function ask(question, yes = 'نعم', noLabel = 'إلغاء') {
  return new Promise((resolve) => {
    let done = false;
    const close = modal(`<p style="font-size:1.1rem">${esc(question)}</p><div class="row" style="margin-top:1rem"><button class="btn primary" data-ans="1">${esc(yes)}</button><button class="btn" data-ans="0">${esc(noLabel)}</button></div>`, (body) => {
      body.onclick = (e) => { const b = e.target.closest('[data-ans]'); if (!b) return; done = true; close(); resolve(b.dataset.ans === '1'); };
    });
    const m = $('#modal');
    const obs = new MutationObserver(() => { if (m.hidden) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(m, { attributes: true, attributeFilter: ['hidden'] });
  });
}
export function errorBox(e) { return `<div class="alert bad">⚠️ ${esc(e.message || e)}</div>`; }

// ---------------------------------------------------------------- status (AI / TTS availability)
export async function status() { return handle('GET', '/status'); }

// ---------------------------------------------------------------- in-page navigation (no URL changes inside the artifact frame)
let curPath = '#/';
export const curHash = () => curPath;
export function setHashSilently(h) { curPath = h; }
export function go(h) { curPath = h || '#/'; window.dispatchEvent(new Event('nl:route')); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || e.defaultPrevented) return;
  const h = a.getAttribute('href');
  e.preventDefault();
  if (h.startsWith('#/')) go(h);
  else if (h.length > 1) document.getElementById(h.slice(1))?.scrollIntoView({ behavior: 'smooth' });
});

// ---------------------------------------------------------------- audio
let memPrefs = {};
const prefs = () => { try { return JSON.parse(localStorage.getItem('nl_prefs') || '{}'); } catch { return memPrefs; } };
export function setPref(k, v) { const p = prefs(); p[k] = v; memPrefs = p; try { localStorage.setItem('nl_prefs', JSON.stringify(p)); } catch { /* */ } }
export const getPref = (k, d) => prefs()[k] ?? d;

let currentAudio = null;
function browserSpeak(text, slow) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) { toast('النطق غير متاح في هذا المتصفح.'); return resolve(); }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'nb-NO';
    const voices = speechSynthesis.getVoices();
    const v = voices.find((x) => /^(nb|no|nn)(-|_|$)/i.test(x.lang)) || voices.find((x) => /norsk|norw/i.test(x.name));
    if (v) u.voice = v; else if (!browserSpeak.warned) { browserSpeak.warned = true; toast('لا يوجد صوت نرويجي في هذا الجهاز. افتح الصفحة داخل تطبيق Claude للحصول على الصوت الحقيقي.', 6000); }
    u.rate = slow ? 0.7 : 0.95;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
if ('speechSynthesis' in window) speechSynthesis.getVoices();

/** Play Norwegian text with a real Claude voice (tts capability); falls back to the browser voice. */
export async function speak(text, { slow = getPref('slow', false), btn } = {}) {
  text = String(text || '').replace(/\*/g, '').replace(/_{2,}/g, '…').trim().slice(0, 1900);
  if (!text) return;
  btn?.classList.add('busy');
  try {
    if (caps.tts && !refused.tts) {
      try {
        const voice = getPref('voice', '');
        await caps.tts.speak(text, { language: 'nb', rate: slow ? 0.72 : 1, ...(voice ? { voice } : {}) });
        return;
      } catch (e) {
        if (e?.code === 'not_granted') refused.tts = true;
        if (e?.code === 'busy') { toast('أوقف الميكروفون أولاً ثم استمع.'); return; }
        if (e?.code === 'rate_limited') { toast('انتظر لحظة ثم حاول مرة أخرى.'); return; }
        if (['viewer_stopped', 'cancelled', 'stopped', 'interrupted', 'replaced'].includes(e?.code)) return;
        if (!refused.tts) { console.warn('tts', e); }
      }
    }
    await browserSpeak(text, slow);
  } finally { btn?.classList.remove('busy'); }
}
export function stopSpeaking() { try { caps.tts?.stop(); } catch { /* */ } window.speechSynthesis?.cancel(); }
export const playBtn = (text, label = '🔊', title = 'استمع') => `<button class="play" data-say="${esc(text)}" title="${esc(title)}" aria-label="${esc(title)}">${label}</button>`;
// global delegation: any [data-say] element speaks its text; [data-say-slow] speaks slowly
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-say]');
  if (b) { e.preventDefault(); speak(b.dataset.say, { btn: b, slow: b.hasAttribute('data-slow') ? true : undefined }); }
});

// ---------------------------------------------------------------- speech recognition (dictation capability)
export const canRecognize = () => !!caps.dictation && !refused.dictation;
let dictSession = null;
const LANGS = ['nb', 'no', undefined]; let langIdx = 0;
let dictWired = false;
function wireDictation(d) {
  if (dictWired) return; dictWired = true;
  d.onPartial?.(({ text }) => dictSession?.partial(text));
  d.onFinal?.(({ text }) => dictSession?.final(text));
  d.onState?.(({ state }) => { if (state === 'idle') dictSession?.end(); });
}
/** Listen to the learner. MUST be called straight from a click (nothing awaited before). Resolves [transcript]. */
export function recognize({ onPartial } = {}) {
  const d = caps.dictation;
  if (!d || refused.dictation) return Promise.reject(new Error('الميكروفون غير متاح هنا. افتح الصفحة في Chrome أو في تطبيق Claude على الكمبيوتر.'));
  wireDictation(d);
  if (dictSession) { const s = dictSession; d.stop().catch(() => {}); return s.promise; }
  let text = '', quiet, maxT, resolveP;
  const promise = new Promise((res) => (resolveP = res));
  const finish = () => { clearTimeout(quiet); clearTimeout(maxT); if (dictSession?.promise === promise) dictSession = null; resolveP(text.trim()); };
  const stopSoon = (ms) => { clearTimeout(quiet); quiet = setTimeout(() => d.stop().catch(() => {}), ms); };
  dictSession = { promise, partial: (t) => { onPartial?.(text + ' ' + t); stopSoon(2500); }, final: (t) => { text += ' ' + t; onPartial?.(text); stopSoon(1300); }, end: finish };
  maxT = setTimeout(() => d.stop().catch(() => {}), 15000);
  const lang = LANGS[langIdx];
  const started = d.start(lang ? { language: lang } : undefined);
  return Promise.resolve(started).then(() => promise, (e) => {
    finish();
    if (e?.code === 'not_granted') { refused.dictation = true; throw new Error('لم تسمح باستعمال الميكروفون. يمكنك متابعة باقي التمارين.'); }
    if (e?.code === 'unavailable' && langIdx < LANGS.length - 1) { langIdx++; throw new Error('التعرّف على النرويجية غير متاح بهذا الإعداد. اضغط 🎙️ مرة أخرى للمحاولة بطريقة أخرى.'); }
    if (e?.code === 'stopped') return '';
    throw new Error(e?.code === 'dismissed' ? 'أُلغي الإذن. اضغط مرة أخرى للسماح بالميكروفون.' : 'تعذّر تشغيل الميكروفون: ' + (e?.message || e?.code || e));
  }).then((t) => { if (!t) throw new Error('لم أسمع شيئاً، حاول مرة أخرى بصوت أوضح.'); return [t]; });
}

// ---------------------------------------------------------------- pictures (emoji always, photo when a relevant one is found)
export function hydratePictures() { /* pictures are emoji in the online version (external images are blocked) */ }

// ---------------------------------------------------------------- pronunciation helpers
/** "SY·ke·hus" → stressed syllable bold */
export const syll = (s) => s ? `<span class="syll">${esc(s).split('·').map((p) => (p === p.toUpperCase() && /[A-ZÆØÅ]/.test(p) ? `<b>${p.toLowerCase()}</b>` : p)).join('·')}</span>` : '';
const HARD = [[/(kj|tj|sj|skj|ki|ky|sky|ski)/gi, 'صوت kj/sj'], [/(rs|rt|rd|rn|rl)/gi, 'r ملتفة'], [/y/gi, 'y'], [/ø/gi, 'ø'], [/æ/gi, 'æ'], [/å/gi, 'å'], [/u/gi, 'u'], [/(^h(?=[vj])|gj|hj|hv)/gi, 'حرف صامت'], [/ng/gi, 'ng']];
/** Underline sounds that are hard for Arabic speakers */
export function markHard(word) {
  let out = esc(word); const found = new Set();
  for (const [re, label] of HARD) if (re.test(word)) { found.add(label); out = out.replace(re, (m) => `<span class="hard">${m}</span>`); re.lastIndex = 0; }
  return { html: out, notes: [...found] };
}

// ---------------------------------------------------------------- exercises
const TYPE_AR = { mcq: 'اختيار من متعدد', tf: 'صح أم خطأ', fill: 'املأ الفراغ', order: 'رتّب الكلمات', translate: 'ترجم', match: 'صِل', open: 'إجابة مكتوبة' };

/**
 * Render a list of exercises. Each one grades on the server via /answer.
 * ctx = { kind, ref, onResult(result, ex), mode: 'instant' | 'collect' }
 * In 'collect' mode (exams/diagnostic) answers are only gathered: call getAnswers().
 */
export function renderExercises(root, exercises, ctx) {
  const answers = {}; const results = {};
  root.innerHTML = exercises.map((ex, i) => exerciseHTML(ex, i, ctx)).join('');
  exercises.forEach((ex, i) => {
    const box = root.children[i];
    box._ctx = ctx;
    wireExercise(box, ex, ctx, (val) => { answers[ex.id] = val; }, async (val) => {
      answers[ex.id] = val;
      if (ctx.mode === 'collect') return;
      const btn = $('.check', box); if (btn) { btn.disabled = true; btn.textContent = '…'; }
      try {
        const r = await POST('/answer', { kind: ctx.kind, ref: ctx.ref, exerciseId: ex.id, answer: val });
        results[ex.id] = r; showResult(box, ex, r, val); ctx.onResult?.(r, ex);
      } catch (e) { toast(e.message); if (btn) { btn.disabled = false; btn.textContent = 'تحقّق'; } }
    });
    if (ctx.previous?.[ex.id] && ctx.mode !== 'collect') box.querySelector('.prev')?.removeAttribute('hidden');
  });
  return { answers, results };
}

function exerciseHTML(ex, i, ctx) {
  const prev = ctx.previous?.[ex.id];
  const opts = ex.type === 'tf' ? ['Riktig', 'Galt'] : ex.options || [];
  let body = '';
  if (ex.type === 'mcq' || ex.type === 'tf') body = `<div class="opts">${opts.map((o) => `<button type="button" class="opt" data-v="${esc(o)}">${ex.type === 'tf' ? (o === 'Riktig' ? '✅ Riktig – صحيح' : '❌ Galt – خطأ') : no(o)}</button>`).join('')}</div>`;
  else if (ex.type === 'fill' || ex.type === 'translate') body = `<input type="text" class="inp no" dir="ltr" lang="nb" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${ex.type === 'translate' ? 'اكتب الترجمة بالنرويجية…' : 'اكتب الإجابة…'}">`;
  else if (ex.type === 'order') body = `<div class="order-line chips" aria-label="جملتك"></div><div class="chips pool">${opts.map((o, k) => `<button type="button" class="chip" data-k="${k}">${esc(o)}</button>`).join('')}</div>`;
  else if (ex.type === 'match') body = ex.pairs.map((p, k) => `<div class="match-row"><div>${no(p.no)}</div><select data-k="${k}"><option value="">— اختر —</option>${ex.right.map((r) => `<option>${esc(r)}</option>`).join('')}</select></div>`).join('');
  else if (ex.type === 'open') body = `<textarea class="inp no" dir="ltr" lang="nb" rows="3" placeholder="اكتب إجابتك بالنرويجية…"></textarea>`;
  const sayable = ex.q && !/[\u0600-\u06FF]/.test(ex.q) ? playBtn(ex.q.replace(/_{2,}/g, '…')) : '';
  return `<div class="ex" data-id="${esc(ex.id)}">
    <div class="row small muted"><span class="badge">${i + 1}</span><span>${TYPE_AR[ex.type] || ex.type}</span>${ex.level ? `<span class="badge primary">${esc(ex.level)}</span>` : ''}<span class="spacer"></span>${prev != null ? `<span class="badge ${prev >= 0.6 ? 'ok' : 'bad'} prev" hidden>آخر محاولة: ${pct(prev)}</span>` : ''}</div>
    <div class="q row"><span>${/[\u0600-\u06FF]/.test(ex.q) && !/[a-zæøå]{3}/i.test(ex.q) ? esc(ex.q) : no(ex.q)}</span>${sayable}</div>
    ${ex.q_ar ? `<div class="q-ar">${esc(ex.q_ar)}</div>` : ''}
    ${body}
    ${ctx.mode === 'collect' || ex.type === 'mcq' || ex.type === 'tf' ? '' : '<div class="row" style="margin-top:.6rem"><button type="button" class="btn primary check">تحقّق</button></div>'}
    <div class="fb-slot"></div>
  </div>`;
}

function wireExercise(box, ex, ctx, setVal, submit) {
  if (ex.type === 'mcq' || ex.type === 'tf') {
    $$('.opt', box).forEach((b) => b.onclick = () => {
      $$('.opt', box).forEach((x) => x.classList.remove('sel')); b.classList.add('sel');
      setVal(b.dataset.v);
      if (ctx.mode !== 'collect') { $$('.opt', box).forEach((x) => (x.disabled = true)); submit(b.dataset.v); }
    });
  } else if (ex.type === 'fill' || ex.type === 'translate' || ex.type === 'open') {
    const inp = $('.inp', box);
    inp.oninput = () => setVal(inp.value);
    if (ex.type !== 'open') inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('.check', box)?.click(); } };
    $('.check', box) && ($('.check', box).onclick = () => { if (!inp.value.trim()) return toast('اكتب إجابة أولاً'); submit(inp.value); });
  } else if (ex.type === 'order') {
    const line = $('.order-line', box); const pool = $('.pool', box);
    const val = () => $$('.chip', line).map((c) => c.textContent).join(' ');
    box.addEventListener('click', (e) => {
      const c = e.target.closest('.chip'); if (!c || c.disabled) return;
      (c.parentElement === pool ? line : pool).appendChild(c); setVal(val());
    });
    $('.check', box) && ($('.check', box).onclick = () => { if ($$('.chip', pool).length) return toast('استعمل كل الكلمات'); submit(val()); });
  } else if (ex.type === 'match') {
    const val = () => $$('select', box).map((s) => s.value);
    $$('select', box).forEach((s) => (s.onchange = () => setVal(val())));
    $('.check', box) && ($('.check', box).onclick = () => { if (val().some((v) => !v)) return toast('اختر لكل كلمة معنى'); submit(val()); });
  }
}

export function showResult(box, ex, r, given) {
  const ok = r.score >= 0.99, mid = !ok && r.score >= 0.6;
  box.classList.add(ok || mid ? 'done-ok' : 'done-bad');
  if (ex.type === 'mcq' || ex.type === 'tf') $$('.opt', box).forEach((b) => { if (b.dataset.v === r.correct_answer) b.classList.add('right'); else if (b.dataset.v === given) b.classList.add('wrong'); });
  const lines = [];
  lines.push(`<b>${ok ? '✅ صحيح! ممتاز' : mid ? `🟡 جيد (${pct(r.score)})` : '❌ ليس تماماً'}</b>`);
  if (!ok && r.correct_answer) lines.push(`الإجابة الصحيحة: ${no(String(r.correct_answer))} ${playBtn(String(r.correct_answer))}`);
  if (r.note_ar) lines.push(esc(r.note_ar));
  if (r.feedback_ar) lines.push(esc(r.feedback_ar));
  if (r.corrected_answer && r.corrected_answer !== given) lines.push(`صياغة صحيحة لإجابتك: ${no(r.corrected_answer)}`);
  if (r.language_errors?.length) lines.push(r.language_errors.map((le) => `<div class="err-pair small"><span class="wrong no">${esc(le.original)}</span><span class="right no">${esc(le.corrected)}</span></div><div class="small">${esc(le.explanation_ar)}</div>`).join(''));
  if (r.explain_ar) lines.push(`💡 ${esc(r.explain_ar)}`);
  if (!ok && r.grammarLink) lines.push(`<a href="#/grammar/${esc(r.grammarLink)}">📘 راجع درس القواعد</a> · <button class="btn small explain-btn" type="button">🔁 اشرح لي بطريقة أخرى</button>`);
  if (r.remedial) lines.push(`<div class="alert warn small" style="margin-top:.4rem">⚠️ هذا خطؤك رقم ${r.remedial.count} في «${esc(r.remedial.label_ar)}» خلال أسبوعين. <a href="#/practice/${esc(r.remedial.tag)}">تمارين إضافية إلزامية ←</a></div>`);
  html($('.fb-slot', box), `<div class="fb ${ok ? 'ok' : mid ? 'mid' : 'bad'}">${lines.join('<br>')}</div>`);
  const eb = $('.explain-btn', box);
  if (eb) eb.onclick = () => explainAgain(r.grammarLink, 0, `${ex.q} → الطالب: ${given} → الصحيح: ${r.correct_answer}`);
  $$('input,textarea,select,.chip', box).forEach((x) => (x.disabled = true));
  const chk = $('.check', box); if (chk) chk.remove();
  const retry = document.createElement('button'); retry.className = 'btn small'; retry.type = 'button'; retry.textContent = '↻ حاول مرة أخرى';
  retry.style.marginTop = '.5rem';
  retry.onclick = () => { const fresh = document.createElement('div'); box.replaceWith(fresh); const ctx = box._ctx; renderExercises(fresh, [ex], ctx); fresh.replaceWith(fresh.firstElementChild); };
  if (!ok) $('.fb', box).appendChild(document.createElement('br')), $('.fb', box).appendChild(retry);
}

/** "Explain differently" – AI when available, otherwise the built-in alternative explanation. */
export async function explainAgain(topicId, section = 0, mistake = '') {
  const close = modal('<div class="loading">المعلم يفكر في شرح آخر…</div>');
  try {
    const r = await POST('/explain', { topicId, section, mistake });
    modal(`<h2>🔁 شرح بطريقة أخرى</h2>
      <p>${nl2br(r.explanation_ar)}</p>
      ${r.analogy_ar ? `<div class="alert">🧠 ${nl2br(r.analogy_ar)}</div>` : ''}
      ${r.steps_ar?.length ? `<ol>${r.steps_ar.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${(r.examples || []).map((x) => `<div class="example"><div class="row">${no(x.no)} ${playBtn(x.no)}</div><div class="muted small">${esc(x.ar)}</div></div>`).join('')}
      ${r.mini_check?.length ? `<h3>تحقق سريع</h3>${r.mini_check.map((m) => `<details class="example"><summary>${no(m.q || m.no || '')}</summary>${esc(m.answer || m.ar || '')} ${m.explain_ar ? '– ' + esc(m.explain_ar) : ''}</details>`).join('')}` : ''}
      <p class="small muted">${r.source === 'ai' ? 'شرح مولَّد بالذكاء الاصطناعي' : 'شرح بديل مدمج (اسمح للصفحة باستعمال Claude للحصول على شرح مخصص لخطئك)'}</p>`);
  } catch (e) { close(); toast(e.message); }
}
