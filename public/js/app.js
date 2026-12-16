// Main SPA: router, shell, auth, dashboard, diagnostic, learning path, lessons.
import { $, $$, esc, hl, no, nl2br, pct, html, GET, POST, toast, modal, errorBox, status, speak, playBtn, syll, markHard, hydratePictures, renderExercises, canRecognize, recognize, recordClip, getPref, setPref } from './core.js';
import * as V from './views.js';
import * as W from './views2.js';

export const state = { user: null, dash: null };

// ---------------------------------------------------------------- navigation
const NAV = [
  ['#/', '🏠', 'لوحة التحكم'],
  ['#/path', '🗺️', 'مسار الدروس'],
  ['#/grammar', '📘', 'القواعد'],
  ['#/reading', '📖', 'القراءة'],
  ['#/writing', '✍️', 'الكتابة'],
  ['#/pronunciation', '🗣️', 'النطق والاستماع'],
  ['#/cards', '🃏', 'البطاقات', 'cards'],
  ['#/dictionary', '🔎', 'القاموس'],
  ['#/mistakes', '⚠️', 'أخطائي', 'mistakes'],
  ['#/exams', '⏱️', 'امتحانات تجريبية'],
  ['#/chat', '💬', 'اسأل المعلم'],
  ['sep'],
  ['#/books', '📚', 'الكتاب (PDF)'],
  ['#/diagnostic', '🎯', 'اختبار تحديد المستوى'],
  ['#/settings', '⚙️', 'الإعدادات'],
];
function renderSidebar() {
  const d = state.dash;
  const badge = { cards: d?.cards?.due, mistakes: d?.openMistakes };
  html($('#sidebar'), `
    <div class="brand">🇳🇴 Norsk Lærer<small>معلّمك الشخصي للنرويجية</small></div>
    ${state.user ? `<div class="row small" style="padding:0 .9rem .6rem"><span>👋 ${esc(state.user.name || '')}</span><span class="level-pill">${esc(d?.level || state.user.level || '—')}</span>${d?.streak ? `<span title="أيام متتالية">🔥 ${d.streak}</span>` : ''}</div>` : ''}
    <nav>${NAV.map(([href, ic, label, b]) => href === 'sep' ? '<div class="sep"></div>' : `<a href="${href}" data-nav="${href}">${ic} <span>${label}</span>${b && badge[b] ? `<span class="badge ${b === 'mistakes' ? 'bad' : 'primary'}">${badge[b]}</span>` : ''}</a>`).join('')}
      <div class="sep"></div><a href="#/logout">🚪 <span>تسجيل الخروج</span></a></nav>`);
  markActive();
}
function markActive() {
  const h = location.hash || '#/';
  $$('#sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === '#/' ? h === '#/' || h === '#' : h.startsWith(a.dataset.nav || '¤')));
}
export async function refreshDash() { try { state.dash = await GET('/dashboard'); renderSidebar(); } catch { /* ignore */ } return state.dash; }

$('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
document.addEventListener('click', (e) => { const sb = $('#sidebar'); if (sb.classList.contains('open') && (e.target.closest('#sidebar a') || (!e.target.closest('#sidebar') && !e.target.closest('#menu-btn')))) sb.classList.remove('open'); });

// ---------------------------------------------------------------- router
const routes = [
  [/^\/login$/, viewAuth, true],
  [/^\/logout$/, async () => { await POST('/auth/logout'); state.user = null; location.hash = '#/login'; }, true],
  [/^\/?$/, viewDashboard],
  [/^\/diagnostic$/, viewDiagnostic],
  [/^\/path$/, viewPath],
  [/^\/lesson\/([^/]+)(?:\/(\w+))?$/, viewLesson],
  [/^\/grammar$/, V.grammarList],
  [/^\/grammar\/([\w-]+)$/, V.grammarTopic],
  [/^\/practice\/([\w-]+)$/, V.practice],
  [/^\/reading$/, V.readingList],
  [/^\/reading\/([\w-]+)$/, V.readingText],
  [/^\/writing$/, V.writingList],
  [/^\/writing\/task\/([\w-]+)$/, V.writingEditor],
  [/^\/writing\/result\/(\d+)$/, V.writingResult],
  [/^\/exams$/, V.examList],
  [/^\/exam\/(\d+)$/, V.examSession],
  [/^\/cards$/, W.cards],
  [/^\/dictionary$/, W.dictionary],
  [/^\/pronunciation$/, W.pronunciation],
  [/^\/mistakes$/, W.mistakes],
  [/^\/chat$/, W.chat],
  [/^\/books$/, W.books],
  [/^\/books\/(\d+)$/, W.bookView],
  [/^\/settings$/, W.settings],
];
let cleanup = null;
export function onLeave(fn) { cleanup = fn; }
async function route() {
  const path = decodeURIComponent((location.hash || '#/').slice(1).split('?')[0]) || '/';
  const query = new URLSearchParams((location.hash.split('?')[1]) || '');
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  window.speechSynthesis?.cancel();
  $('#sidebar').classList.remove('open');
  for (const [re, fn, isPublic] of routes) {
    const m = path.match(re);
    if (!m) continue;
    if (!isPublic && !state.user) { location.hash = '#/login'; return; }
    const view = $('#view');
    html(view, '<div class="loading">جارٍ التحميل…</div>');
    html($('#top-actions'), '');
    markActive();
    try { const title = await fn(view, ...m.slice(1), query); setCrumb(title); }
    catch (e) { if (e.status !== 401) html(view, errorBox(e)); }
    view.focus({ preventScroll: true }); window.scrollTo(0, 0);
    return;
  }
  html($('#view'), '<div class="empty">الصفحة غير موجودة. <a href="#/">العودة للرئيسية</a></div>');
}
export function setCrumb(t) { if (t != null) { html($('#crumb'), t); document.title = `${$('#crumb').textContent} – Norsk Lærer`; } }
window.addEventListener('hashchange', route);

// ---------------------------------------------------------------- boot
(async function boot() {
  try { const r = await GET('/auth/me', { allow401: true }); state.user = r.user; } catch { state.user = null; }
  if (state.user) await refreshDash(); else renderSidebar();
  if (!state.user && location.hash !== '#/login') location.hash = '#/login';
  else route();
})();

// ---------------------------------------------------------------- auth
async function viewAuth(view) {
  $('#sidebar').classList.add('hidden-auth');
  const st = await status();
  let mode = 'login';
  const draw = () => html(view, `<div class="auth card">
    <div class="logo">🇳🇴</div>
    <h1 style="text-align:center">Norsk Lærer</h1>
    <p class="muted" style="text-align:center">معلّمك الشخصي للغة النرويجية من A2 إلى B2 – شرح بالعربية، نطق حقيقي، تصحيح ذكي.</p>
    <div class="tabs"><button class="${mode === 'login' ? 'active' : ''}" data-m="login">تسجيل الدخول</button>${st.registration !== false ? `<button class="${mode === 'register' ? 'active' : ''}" data-m="register">حساب جديد</button>` : ''}</div>
    <form class="stack" id="auth-form">
      ${mode === 'register' ? '<label>الاسم<input name="name" required maxlength="60" autocomplete="name"></label>' : ''}
      <label>البريد الإلكتروني<input name="email" type="email" required dir="ltr" autocomplete="email"></label>
      <label>كلمة المرور<input name="password" type="password" required minlength="8" dir="ltr" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
      ${mode === 'register' ? '<p class="small muted">8 أحرف على الأقل. تُحفظ كلمة المرور مشفّرة (bcrypt).</p>' : ''}
      <button class="btn primary" type="submit">${mode === 'login' ? 'دخول' : 'إنشاء الحساب'}</button>
      <div class="err"></div>
    </form></div>`);
  draw();
  view.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) { mode = b.dataset.m; draw(); } });
  view.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = $('button[type=submit]', e.target); btn.disabled = true;
    try {
      const r = await POST('/auth/' + mode, f, { allow401: true });
      state.user = r.user; $('#sidebar').classList.remove('hidden-auth');
      await refreshDash();
      location.hash = mode === 'register' ? '#/diagnostic' : '#/';
    } catch (err) { html($('.err', view), errorBox(err)); btn.disabled = false; }
  });
  html($('#sidebar'), `<div class="brand">🇳🇴 Norsk Lærer<small>معلّمك الشخصي للنرويجية</small></div>`);
  return 'الدخول';
}

// ---------------------------------------------------------------- dashboard
const PLAN_IC = { diagnostic: '🎯', remedial: '🛠️', cards: '🃏', lesson: '📗', grammar: '📘', reading: '📖', writing: '✍️', exam: '⏱️', pronunciation: '🗣️', mistakes: '⚠️' };
async function viewDashboard(view) {
  const d = await refreshDash();
  const st = await status();
  const p = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  html(view, `
    ${!st.ai?.available ? `<div class="alert warn small">ℹ️ التصحيح الذكي بالذكاء الاصطناعي غير مفعّل بعد: التمارين المغلقة تُصحَّح بالكامل، أما الكتابة الحرة والمحادثة فتحتاج مفتاح Claude. <a href="#/settings">كيف أفعّله؟</a></div>` : ''}
    ${!d.diagnosticDone ? `<div class="alert"><b>🎯 ابدأ باختبار تحديد المستوى</b> (15–20 دقيقة) حتى أعرف من أين نبدأ وما هي نقاط ضعفك. <a class="btn primary small" href="#/diagnostic">ابدأ الآن</a></div>` : ''}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
      <div class="stat card"><b>${esc(d.level || '—')}</b><span>مستواك الحالي</span></div>
      <div class="stat card"><b>🔥 ${d.streak}</b><span>أيام متتالية</span></div>
      <div class="stat card"><b>${d.answeredToday}</b><span>تمارين اليوم</span></div>
      <div class="stat card"><b>${d.cards.due}</b><span>بطاقات للمراجعة</span></div>
      <div class="stat card"><b>${d.openMistakes}</b><span>أخطاء مفتوحة</span></div>
    </div>
    <div class="grid grid-2">
      <section class="card"><h2>📋 خطة اليوم</h2>
        <p class="small muted">رتّبها المعلم حسب أولويتك: الأخطاء المتكررة أولاً، ثم المراجعة، ثم الدرس الجديد.</p>
        <div class="stack">${d.plan.map((x, i) => `<a class="lesson-row" href="${esc(x.href)}"><span class="ic">${PLAN_IC[x.type] || '•'}</span><span>${i + 1}. ${esc(x.title_ar)}</span><span class="spacer"></span>${x.type === 'remedial' && x.priority === 1 ? '<span class="badge bad">إلزامي</span>' : ''}<span class="st">←</span></a>`).join('') || '<div class="empty">لا شيء الآن 🎉</div>'}</div>
      </section>
      <section class="card"><h2>📈 تقدّمك</h2>
        ${[['الدروس', d.lessons.completed, d.lessons.total, '#/path'], ['القواعد', d.grammar.completed, d.grammar.total, '#/grammar'], ['نصوص القراءة', d.reading.completed, d.reading.total, '#/reading']].map(([l, a, b, h]) => `
          <a href="${h}" class="row" style="justify-content:space-between"><span>${l}</span><span class="small muted">${a}/${b}</span></a><div class="progress"><i style="width:${p(a, b)}%"></i></div>`).join('')}
        <p class="small">✍️ نصوص كتبتها: <b>${d.writing.count}</b>${d.writing.avg != null ? ` · متوسط الدرجة <b>${Math.round(d.writing.avg)}/100</b>` : ''}</p>
        ${d.lessons.current ? `<a class="btn primary" href="#/lesson/${esc(d.lessons.current)}">▶️ تابع الدرس ${esc(d.lessons.current)}</a>` : ''}
        <canvas id="chart" height="120" style="width:100%;margin-top:1rem" aria-label="نشاطك خلال 14 يوماً"></canvas>
      </section>
    </div>
    <section class="card"><h2>🎯 نقاط الضعف</h2>
      ${d.weak.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>الموضوع</th><th>الإتقان</th><th>محاولات</th><th>أخطاء مفتوحة</th><th></th></tr></thead><tbody>
      ${d.weak.map((w) => `<tr><td>${esc(w.label_ar)} <span class="muted small no">${esc(w.label_no || '')}</span></td><td><div class="progress" style="min-width:80px"><i style="width:${w.mastery}%;background:var(--bad)"></i></div> ${w.mastery}%</td><td>${w.attempts}</td><td>${w.openMistakes}</td><td><a class="btn small ${w.required ? 'danger' : ''}" href="#/practice/${esc(w.tag)}">تدرّب</a>${w.grammar ? ` <a class="btn small" href="#/grammar/${esc(w.grammar)}">الشرح</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">لم أكتشف نقاط ضعف بعد. حلّ تمارين أكثر وسأتابعك.</p>'}
    </section>
    ${d.exams.length ? `<section class="card"><h2>⏱️ آخر الامتحانات</h2>${d.exams.map((x) => `<div class="row"><span>${esc(x.result.exam || x.exam_id)}</span><span class="small muted">${esc(String(x.finished_at || '').slice(0, 10))}</span><span class="spacer"></span><span class="badge ${x.result.passed ? 'ok' : 'bad'}">${x.result.pct}% · ${esc(x.result.level || '')}</span></div>`).join('')}</section>` : ''}`);
  GET('/stats').then((s) => drawChart($('#chart'), s.days)).catch(() => {});
  return '🏠 لوحة التحكم';
}
function drawChart(cv, days) {
  if (!cv || !days?.length) return;
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = 120;
  cv.width = w * dpr; cv.height = h * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
  const max = Math.max(5, ...days.map((d) => d.n));
  const bw = w / 14; const css = getComputedStyle(document.body);
  days = days.slice(-14).reverse();
  days.forEach((d, i) => {
    const bh = (d.n / max) * (h - 22);
    c.fillStyle = css.getPropertyValue('--primary') || '#0f4c81'; c.globalAlpha = 0.25 + 0.75 * (d.avg ?? 0.5);
    c.fillRect(w - (i + 1) * bw + 3, h - 16 - bh, bw - 6, bh);
    c.globalAlpha = 1; c.fillStyle = css.getPropertyValue('--muted') || '#888'; c.font = '10px sans-serif'; c.textAlign = 'center';
    c.fillText(String(d.d).slice(8), w - (i + 0.5) * bw, h - 3);
  });
}

// ---------------------------------------------------------------- diagnostic
async function viewDiagnostic(view) {
  const d = await GET('/diagnostic');
  html(view, `<section class="card"><h1>🎯 اختبار تحديد المستوى</h1><p>${nl2br(d.intro_ar)}</p>
    ${d.previous ? `<div class="alert ok">آخر نتيجة: <b>${esc(d.previous.level)}</b> (${esc(String(d.previous.date || '').slice(0, 10))}). يمكنك إعادة الاختبار في أي وقت.</div>` : ''}
    <p class="small muted">${d.questions.length} سؤالاً من A1 إلى B2. أجب بصدق ولا تخمّن عشوائياً – اترك السؤال فارغاً إن لم تعرف.</p></section>
    <div id="dq"></div><div class="row"><button class="btn primary" id="dsend">✅ أنهِ الاختبار واعرف مستواك</button><span class="small muted" id="dcount"></span></div><div id="dres"></div>`);
  const { answers } = renderExercises($('#dq'), d.questions, { mode: 'collect' });
  const upd = () => ($('#dcount').textContent = `أجبت عن ${Object.values(answers).filter((v) => v != null && v !== '' && !(Array.isArray(v) && v.some((x) => !x))).length} من ${d.questions.length}`);
  $('#dq').addEventListener('input', upd); $('#dq').addEventListener('click', () => setTimeout(upd)); $('#dq').addEventListener('change', upd); upd();
  $('#dsend').onclick = async () => {
    $('#dsend').disabled = true;
    try {
      const r = await POST('/diagnostic/submit', { answers });
      const byId = Object.fromEntries(r.details.map((x) => [x.id, x]));
      $$('#dq .ex').forEach((box) => { const x = byId[box.dataset.id]; if (x) html($('.fb-slot', box), `<div class="fb ${x.score >= 0.99 ? 'ok' : x.score >= 0.6 ? 'mid' : 'bad'}">${x.score >= 0.99 ? '✅' : '❌ الصحيح: ' + no(String(x.correct_answer))}<br>💡 ${esc(x.explain_ar || '')}</div>`); });
      html($('#dres'), `<section class="card"><h2>نتيجتك: <span class="level-pill" style="font-size:1.4rem">${esc(r.level)}</span></h2>
        <div class="table-wrap"><table class="t"><tr>${Object.keys(r.levelScores).map((k) => `<th>${k}</th>`).join('')}</tr><tr>${Object.values(r.levelScores).map((v) => `<td>${pct(v)}</td>`).join('')}</tr></table></div>
        ${r.weakTags.length ? `<h3>ما يجب أن نركّز عليه:</h3><ul>${r.weakTags.map((w) => `<li>${esc(w.ar)} ${w.grammar ? `– <a href="#/grammar/${esc(w.grammar)}">درس القواعد</a>` : ''}</li>`).join('')}</ul>` : ''}
        <p>سجّلت نتيجتك، وخطة اليوم في لوحة التحكم أصبحت مبنية عليها.</p><a class="btn primary" href="#/">إلى لوحة التحكم</a> <a class="btn" href="#/path">مسار الدروس</a></section>`);
      $('#dres').scrollIntoView({ behavior: 'smooth' });
      refreshDash();
    } catch (e) { toast(e.message); $('#dsend').disabled = false; }
  };
  return '🎯 تحديد المستوى';
}

// ---------------------------------------------------------------- learning path
const ST_IC = { locked: '🔒', open: '▶️', in_progress: '⏳', completed: '✅' };
async function viewPath(view) {
  const { chapters } = await GET('/curriculum');
  html(view, `<section class="card"><h1>🗺️ مسار الدروس</h1><p class="muted">مبني على فصول الكتاب بالترتيب (أرقام الصفحات بجانب كل درس). يُفتح الدرس التالي عندما تُنهي كل تمارين الدرس الحالي بنسبة 70% أو أكثر.</p></section>
    ${chapters.map((c) => {
      const done = c.lessons.filter((l) => l.state === 'completed').length;
      const open = c.lessons.some((l) => l.state !== 'locked');
      return `<details class="card path-chapter" ${open && done < c.lessons.length ? 'open' : ''}>
        <summary><h2 style="display:inline">${c.emoji || '📗'} ${c.no}. <span class="no">${esc(c.title)}</span> – ${esc(c.title_ar)}</h2>
        <div class="row small muted"><span>📄 ص ${esc(c.pages || '')}</span><span>${done}/${c.lessons.length} مكتمل</span>${(c.grammar || []).map((g) => `<a class="badge primary" href="#/grammar/${esc(g)}">📘 ${esc(g)}</a>`).join('')}</div>
        <div class="progress"><i style="width:${(done / c.lessons.length) * 100}%"></i></div></summary>
        ${c.theme_ar ? `<p class="small">${esc(c.theme_ar)}</p>` : ''}
        <div class="path-lessons">${c.lessons.map((l) => `<a class="lesson-row ${l.state === 'locked' ? 'locked' : ''}" href="${l.state === 'locked' ? 'javascript:void 0' : '#/lesson/' + esc(l.id)}" data-locked="${l.state === 'locked' ? 1 : ''}">
          <span class="ic">${l.emoji || '📄'}</span><span><b>${esc(l.id)}</b> <span class="no">${esc(l.title)}</span><br><span class="small muted">${esc(l.title_ar)} · ص ${l.page}${l.pageEnd && l.pageEnd !== l.page ? '–' + l.pageEnd : ''}</span></span>
          <span class="spacer"></span>${l.answered ? `<span class="small muted">${l.answered}/${l.total} · ${pct(l.score)}</span>` : ''}<span class="st" title="${l.state}">${ST_IC[l.state]}</span></a>`).join('')}</div>
      </details>`;
    }).join('')}`);
  view.addEventListener('click', (e) => { if (e.target.closest('[data-locked="1"]')) toast('🔒 هذا الدرس مقفل: أكمل الدرس السابق أولاً (كل التمارين بنسبة 70% على الأقل).'); });
  return '🗺️ مسار الدروس';
}

// ---------------------------------------------------------------- lesson
async function viewLesson(view, id, tab = 'text') {
  let d;
  try { d = await GET('/lessons/' + encodeURIComponent(id)); }
  catch (e) {
    if (e.status === 403) { html(view, `<div class="card empty"><h2>🔒 الدرس ${esc(id)} مقفل</h2><p>${esc(e.message)}</p>${e.body?.previous ? `<a class="btn primary" href="#/lesson/${esc(e.body.previous)}">اذهب إلى الدرس ${esc(e.body.previous)}</a>` : ''}</div>`); return '🔒'; }
    throw e;
  }
  const L = d.lesson;
  const tabs = [['text', '📄 النص'], ['vocab', `🧠 المفردات (${L.vocab?.length || 0})`], ['expr', '💬 التعابير'], ['book', '📚 صفحات الكتاب'], ['ex', `✏️ التمارين (${L.exercises.length})`], ['speak', '🗣️ تحدّث']];
  const answered = Object.keys(d.scores || {}).length;
  html(view, `
    <section class="card">
      <div class="row small muted"><a href="#/path">🗺️ المسار</a><span>›</span><span>الفصل ${d.chapter.no}: <span class="no">${esc(d.chapter.title)}</span></span><span class="spacer"></span><span>📄 الكتاب ص ${L.page}${L.pageEnd && L.pageEnd !== L.page ? '–' + L.pageEnd : ''}</span></div>
      <h1>${L.emoji || '📗'} <span class="no">${esc(L.id)} ${esc(L.title)}</span></h1>
      <p class="muted">${esc(L.title_ar)}</p>
      ${L.summary_ar ? `<p>${esc(L.summary_ar)}</p>` : ''}
      ${L.goals_ar?.length ? `<details><summary>🎯 أهداف الدرس</summary><ul>${L.goals_ar.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></details>` : ''}
      <div class="row"><span class="small">التمارين: ${answered}/${L.exercises.length}</span><div class="progress" style="flex:1"><i id="lprog" style="width:${(answered / L.exercises.length) * 100}%"></i></div>
      ${d.state.state === 'completed' ? '<span class="badge ok">✅ مكتمل</span>' : ''}</div>
      ${d.chapter.grammar?.length ? `<div class="row small">قواعد الفصل: ${d.chapter.grammar.map((g) => `<a class="badge primary" href="#/grammar/${esc(g.id)}">📘 ${esc(g.title_ar || g.id)}</a>`).join('')}</div>` : ''}
    </section>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div id="ltab"></div>
    <div class="row" style="margin-top:1rem">${d.prev ? `<a class="btn" href="#/lesson/${esc(d.prev)}">→ الدرس السابق</a>` : ''}<span class="spacer"></span><span id="lnext">${nextBtn(d.next)}</span></div>`);

  const show = (k) => {
    $$('.tabs button', view).forEach((b) => b.classList.toggle('active', b.dataset.tab === k));
    history.replaceState(null, '', `#/lesson/${L.id}/${k}`);
    const el = $('#ltab');
    if (k === 'text') return lessonText(el, L);
    if (k === 'vocab') return vocabCards(el, L.vocab || []);
    if (k === 'expr') return expressions(el, L.expressions || []);
    if (k === 'book') return bookPages(el, d.book, L);
    if (k === 'ex') return lessonExercises(el, L, d);
    if (k === 'speak') return speakingPractice(el, L.speaking?.length ? L.speaking : (L.text || []).slice(0, 6));
  };
  $('.tabs', view).onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
  show(tabs.some((t) => t[0] === tab) ? tab : 'text');
  return `📗 <span class="no">${esc(L.id)} ${esc(L.title)}</span>`;
}
const nextBtn = (n) => !n ? '<span class="badge ok">🏁 آخر درس في المسار</span>' : n.state === 'locked' ? `<span class="btn" aria-disabled="true" title="أكمل تمارين هذا الدرس أولاً">🔒 الدرس التالي ${esc(n.id)}</span>` : `<a class="btn primary" href="#/lesson/${esc(n.id)}">الدرس التالي ${esc(n.id)} ←</a>`;

export function sentencesHTML(sents) {
  return sents.map((s) => `${s.p ? '<div style="height:.6rem"></div>' : ''}<div class="sent" data-say="${esc(s.no)}" tabindex="0" title="اضغط للاستماع"><div class="no" lang="nb">${hl(s.no)}</div><div class="ar">${esc(s.ar)}</div></div>`).join('');
}
export function textToolbar(allText) {
  return `<div class="row">
    <button class="btn small" data-say="${esc(allText)}">🔊 استمع للنص كاملاً</button>
    <button class="btn small" data-say="${esc(allText)}" data-slow>🐢 ببطء</button>
    <label class="row small"><input type="checkbox" class="toggle-ar" ${getPref('hideAr', false) ? '' : 'checked'}> إظهار الترجمة العربية</label>
    <span class="small muted">اضغط على أي جملة لسماعها.</span></div>`;
}
export function wireToggleAr(root) {
  const box = $('.toggle-ar', root); const target = $('.sents', root);
  const apply = () => target.classList.toggle('hide-ar', !box.checked);
  box.onchange = () => { setPref('hideAr', !box.checked); apply(); }; apply();
}
function lessonText(el, L) {
  const all = (L.text || []).map((s) => s.no).join(' ');
  html(el, `<section class="card">${textToolbar(all)}<div class="sents">${sentencesHTML(L.text || [])}</div></section>`);
  wireToggleAr(el);
}

export function vocabCards(el, vocab, { title = '' } = {}) {
  html(el, `${title}<div class="row" style="margin-bottom:.6rem"><button class="btn small" id="add-all">➕ أضف كل الكلمات إلى البطاقات</button><span class="small muted">🔊 عادي · 🐢 بطيء · الخط تحت الأصوات الصعبة على المتحدث العربي</span></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${vocab.map((v, i) => {
      const hard = markHard(v.no);
      return `<article class="vocab-card card">
        <div class="pic" data-img="${esc(v.img || '')}">${esc(v.emoji || '📝')}</div>
        <div class="w"><span class="no" lang="nb">${hard.html}</span> ${playBtn(v.no)} ${playBtn(v.no, '🐢', 'ببطء').replace('<button', '<button data-slow')}</div>
        ${v.syll ? syll(v.syll) : ''}
        <div><b>${esc(v.ar)}</b> ${v.pos ? `<span class="badge">${esc(v.pos)}</span>` : ''}</div>
        ${v.forms ? `<div class="small muted no" dir="ltr">${esc(v.forms)}</div>` : ''}
        ${v.ex ? `<div class="small example"><span class="no" lang="nb">${hl(v.ex)}</span> ${playBtn(v.ex)}<br><span class="muted">${esc(v.ex_ar || '')}</span></div>` : ''}
        ${hard.notes.length ? `<div class="small muted">⚠️ انتبه: ${hard.notes.map(esc).join('، ')} – <a href="#/pronunciation">دليل النطق</a></div>` : ''}
        <button class="btn small add-card" data-i="${i}">➕ إلى البطاقات</button>
      </article>`;
    }).join('')}</div>`);
  hydratePictures(el);
  const add = async (v) => POST('/cards', { word: v.no, data: { ar: v.ar, emoji: v.emoji, ex: v.ex, ex_ar: v.ex_ar, forms: v.forms, pos: v.pos, img: v.img } });
  $$('.add-card', el).forEach((b) => (b.onclick = async () => { try { await add(vocab[b.dataset.i]); b.textContent = '✅ أُضيفت'; b.disabled = true; refreshDash(); } catch (e) { toast(e.message); } }));
  $('#add-all', el).onclick = async (e) => { e.target.disabled = true; let n = 0; for (const v of vocab) { try { await add(v); n++; } catch { /* dup */ } } toast(`أُضيفت ${n} كلمة إلى البطاقات`); $$('.add-card', el).forEach((b) => { b.textContent = '✅ أُضيفت'; b.disabled = true; }); refreshDash(); };
}
function expressions(el, list) {
  html(el, list.length ? `<section class="card"><p class="small muted">تعابير جاهزة من الدرس – احفظها كما هي واستعملها في الكتابة والمحادثة.</p>${list.map((x) => `<div class="example"><div class="row"><span class="no" lang="nb">${hl(x.no)}</span>${playBtn(x.no)}</div><div class="muted">${esc(x.ar)}</div>${x.ex ? `<div class="small"><span class="no">${hl(x.ex)}</span> – ${esc(x.ex_ar || '')}</div>` : ''}</div>`).join('')}</section>` : '<div class="empty card">لا توجد تعابير خاصة في هذا الدرس.</div>');
}
function bookPages(el, book, L) {
  if (!book?.book) { html(el, `<div class="card"><p>📚 لم يُرفع الكتاب بعد أو لم تكتمل معالجته. هذا الدرس يقابل <b>الصفحات ${L.page}–${L.pageEnd || L.page}</b> في الكتاب.</p><a class="btn primary" href="#/books">ارفع الكتاب (PDF)</a></div>`); return; }
  if (!book.pages.length) { html(el, `<div class="card">لم أجد صفحات ${L.page}–${L.pageEnd || L.page} في «${esc(book.book.title)}». تأكد من ترقيم الصفحات في <a href="#/books/${book.book.id}">عارض الكتاب</a>.</div>`); return; }
  html(el, book.pages.map((p) => `<section class="card book-page"><div class="row"><h3>📄 صفحة ${p.book_page ?? '?'} <span class="small muted">(PDF ${p.pdf_page})</span></h3><span class="spacer"></span><button class="btn small" data-tr="${p.pdf_page}">🌐 ترجم وشرح بالعربية</button><a class="btn small" href="#/books/${book.book.id}?p=${p.pdf_page}">فتح في العارض</a></div>
    <div class="grid grid-2"><img src="${esc(p.image)}" alt="صفحة ${p.book_page}" loading="lazy"><div><details><summary>النص المستخرج (OCR)</summary><div class="ocr no" dir="ltr">${nl2br(p.text)}</div></details><div class="tr-slot"></div></div></div></section>`).join(''));
  $$('[data-tr]', el).forEach((b) => (b.onclick = async () => {
    const p = book.pages.find((x) => String(x.pdf_page) === b.dataset.tr); b.disabled = true; b.textContent = '…';
    const slot = $('.tr-slot', b.closest('section'));
    try { slot.innerHTML = translationHTML(await POST('/translate', { text: p.text.slice(0, 6000), purpose: 'book' })); }
    catch (e) { slot.innerHTML = errorBox(e.status === 503 ? 'الترجمة الآلية تحتاج تفعيل Claude API (انظر الإعدادات). ترجمة نص الدرس متوفرة في تبويب «النص».' : e); }
    b.textContent = '🌐 ترجم وشرح بالعربية'; b.disabled = false;
  }));
}
export function translationHTML(r) {
  return `<div class="stack">${r.summary_ar ? `<div class="alert ok">📝 ${esc(r.summary_ar)}</div>` : ''}
    <div class="sents">${sentencesHTML(r.sentences || [])}</div>
    ${r.vocabulary?.length ? `<h4>مفردات</h4><table class="t">${r.vocabulary.map((v) => `<tr><td class="no">${esc(v.word)} ${playBtn(v.word)}</td><td>${esc(v.ar)}</td><td class="small muted">${esc(v.note_ar || '')}</td></tr>`).join('')}</table>` : ''}
    ${r.expressions?.length ? `<h4>تعابير</h4>${r.expressions.map((x) => `<div class="example"><span class="no">${esc(x.expression)}</span> – ${esc(x.ar)}<div class="small muted">${esc(x.explanation_ar || '')}</div></div>`).join('')}` : ''}</div>`;
}

function lessonExercises(el, L, d) {
  const total = L.exercises.length;
  html(el, `<section class="card"><p class="small">أجب عن كل التمارين. الدرس يكتمل عندما تحلّها كلها بمتوسط 70% أو أكثر، فيُفتح الدرس التالي. يمكنك إعادة أي تمرين.</p><div id="exs"></div></section>`);
  renderExercises($('#exs'), L.exercises, {
    kind: 'lesson', ref: L.id, previous: d.scores,
    onResult: (r) => {
      if (!r.progress) return;
      $('#lprog').style.width = (r.progress.answered / total) * 100 + '%';
      if (r.progress.justCompleted) {
        toast('🎉 أكملت الدرس! فُتح الدرس التالي.', 4000);
        if (d.next) html($('#lnext'), nextBtn({ ...d.next, state: 'open' }));
        refreshDash();
      } else if (r.progress.answered === total && !r.progress.complete) toast(`أنهيت كل التمارين لكن المتوسط ${pct(r.progress.score)}. أعد التمارين الخاطئة لتصل إلى 70%.`, 5000);
    },
  });
}

// ---------------------------------------------------------------- speaking (repeat after me)
export function speakingPractice(el, items) {
  const rec = canRecognize();
  html(el, `<section class="card"><h3>🗣️ كرّر بعدي</h3>
    <p class="small muted">1) استمع للجملة (عادي ثم بطيء). 2) اضغط 🎙️ وقلها بصوت واضح. سأقارن ما سمعته بالجملة وأريك الكلمات التي لم تُنطق بوضوح. 3) سجّل صوتك واستمع إليه وقارنه بالنموذج.</p>
    ${rec ? '' : '<div class="alert warn small">متصفحك لا يدعم التعرف على الكلام. استعمل Chrome أو Edge (على الكمبيوتر أو أندرويد). يمكنك مع ذلك تسجيل صوتك ومقارنته بالنموذج.</div>'}
    ${items.map((s, i) => `<div class="example" data-i="${i}">
      <div class="row"><span class="no" lang="nb" style="font-size:1.15rem">${hl(s.no)}</span></div><div class="muted small">${esc(s.ar)}</div>
      <div class="row" style="margin-top:.4rem">${playBtn(s.no, '🔊 استمع')} ${playBtn(s.no, '🐢 ببطء').replace('<button', '<button data-slow')}
        ${rec ? '<button class="btn small primary sr">🎙️ قلها</button>' : ''}<button class="btn small recb">⏺️ سجّل صوتي</button></div>
      <div class="out small"></div></div>`).join('')}</section>`);
  $$('.sr', el).forEach((b) => (b.onclick = async () => {
    const box = b.closest('[data-i]'); const s = items[box.dataset.i]; const out = $('.out', box);
    b.disabled = true; b.textContent = '👂 أستمع…';
    try {
      const alts = await recognize();
      const r = await POST('/pronunciation/feedback', { target: s.no.replace(/\*/g, ''), heard: alts[0], id: s.no.slice(0, 80) });
      const words = s.no.replace(/\*/g, '').split(/\s+/).map((w) => (r.missing.includes(w.toLowerCase().replace(/[^a-zæøå]/g, '')) ? `<mark class="hl" style="background:var(--bad-soft)">${esc(w)}</mark>` : esc(w))).join(' ');
      html(out, `<div class="fb ${r.score >= 0.9 ? 'ok' : r.score >= 0.6 ? 'mid' : 'bad'}">سمعتُ: «<span class="no">${esc(alts[0])}</span>» – التطابق ${pct(r.score)}<br>${words}
        ${r.missing.length ? `<br>الكلمات المظللة لم تُفهم – استمع لها ببطء وكرّرها: ${r.missing.map((w) => playBtn(w, '🔊 ' + esc(w))).join(' ')}` : '<br>👏 ممتاز! نطق واضح.'}
        ${r.ai ? `<br>🧑‍🏫 ${esc(r.ai.feedback_ar)}${(r.ai.problem_sounds || []).map((p) => `<br>• <b class="no">${esc(p.sound)}</b>: ${esc(p.tip_ar)}`).join('')}` : ''}</div>`);
    } catch (e) { html(out, `<div class="fb bad">${esc(e.message)}</div>`); }
    b.disabled = false; b.textContent = '🎙️ قلها';
  }));
  $$('.recb', el).forEach((b) => { let cur = null; b.onclick = async () => {
    const box = b.closest('[data-i]'); const out = $('.out', box);
    if (cur) { cur.stop(); return; }
    try {
      cur = await recordClip(10000); b.textContent = '⏹️ أوقف التسجيل';
      const blob = await cur.done; const url = URL.createObjectURL(blob);
      html(out, `<div class="row"><span>صوتك:</span><audio controls src="${url}"></audio>${playBtn(items[box.dataset.i].no, '🔊 النموذج')}</div>`);
    } catch (e) { toast(e.name === 'NotAllowedError' ? 'اسمح باستعمال الميكروفون' : e.message); }
    cur = null; b.textContent = '⏺️ سجّل صوتي';
  }; });
}

export { speak, modal };
