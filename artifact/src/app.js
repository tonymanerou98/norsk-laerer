// Main SPA: router, shell, auth, dashboard, diagnostic, learning path, lessons.
import { $, $$, esc, hl, no, nl2br, pct, html, GET, POST, toast, modal, errorBox, status, speak, playBtn, syll, markHard, hydratePictures, renderExercises, canRecognize, recognize, getPref, setPref, go, curHash, setHashSilently, stopSpeaking } from './core.js';
import { initCaps, caps } from './caps.js';
import { loadStore, persist } from './store.js';
import * as V from './views.js';
import * as W from './views2.js';
import { lessonBookPages, bookView } from './bookui.js';
import { summaryView } from './summaries.js';
import { content } from './content.js';
import { startTranslit, trOn, TR_LEGEND } from './translit.js';
import { fjordScene, chapterCover, chColor } from './art.js';
import { formsBtn } from './wordforms.js';

export const state = { user: null, dash: null };

// ---------------------------------------------------------------- navigation
const NAV = [
  ['#/', '🏠', 'الرئيسية'],
  ['sep', 'ادرس من الكتاب'],
  ['#/path', '🗺️', 'مسار الدروس'],
  ['#/summary', '📖', 'ملخص الكتاب صفحة بصفحة'],
  ['#/book', '📚', 'صفحات كتابي الحقيقية'],
  ['#/grammar', '📘', 'القواعد'],
  ['sep', 'تدرّب كل يوم'],
  ['#/cards', '🃏', 'بطاقات الكلمات', 'cards'],
  ['#/pronunciation', '🗣️', 'النطق والاستماع'],
  ['#/reading', '📰', 'القراءة'],
  ['#/writing', '✍️', 'الكتابة والتصحيح'],
  ['#/dictionary', '🔎', 'القاموس'],
  ['#/chat', '💬', 'اسأل المعلم'],
  ['sep', 'قِس مستواك'],
  ['#/mistakes', '⚠️', 'أخطائي', 'mistakes'],
  ['#/exams', '⏱️', 'امتحانات تجريبية'],
  ['#/diagnostic', '🎯', 'تحديد المستوى'],
  ['sep', ''],
  ['#/settings', '⚙️', 'الإعدادات'],
];
function renderSidebar() {
  const d = state.dash;
  const badge = { cards: d?.cards?.due, mistakes: d?.openMistakes };
  html($('#sidebar'), `
    <div class="brand"><span class="flag" aria-hidden="true"></span><div>Norsk Lærer<small>معلّمك الشخصي للنرويجية B1–B2</small></div></div>
    ${state.user ? `<div class="row small" style="padding:0 .9rem .6rem"><span>👋 أهلاً</span><span class="level-pill">${esc(d?.level || '—')}</span>${d?.streak ? `<span title="أيام متتالية">🔥 ${d.streak}</span>` : ''}</div>` : ''}
    <nav>${NAV.map(([href, ic, label, b]) => href === 'sep' ? `<div class="sep">${esc(ic)}</div>` : `<a href="${href}" data-nav="${href}">${ic} <span>${label}</span>${b && badge[b] ? `<span class="badge ${b === 'mistakes' ? 'bad' : 'primary'}">${badge[b]}</span>` : ''}</a>`).join('')}
</nav>
    <div class="small muted" style="padding:.6rem .9rem">${persist.mode === 'cloud' ? '☁️ تقدّمك محفوظ في حسابك' : '⚠️ التقدّم غير محفوظ (افتح الصفحة وأنت مسجّل في Claude)'}</div>`);
  markActive();
}
function markActive() {
  const h = curHash();
  $$('#sidebar nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === '#/' ? h === '#/' || h === '#' : h.startsWith(a.dataset.nav || '¤')));
}
export async function refreshDash() { try { state.dash = await GET('/dashboard'); renderSidebar(); } catch { /* ignore */ } return state.dash; }

$('#menu-btn').onclick = () => $('#sidebar').classList.toggle('open');
document.addEventListener('click', (e) => { const sb = $('#sidebar'); if (sb.classList.contains('open') && (e.target.closest('#sidebar a') || (!e.target.closest('#sidebar') && !e.target.closest('#menu-btn')))) sb.classList.remove('open'); });

// ---------------------------------------------------------------- router
const routes = [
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
  [/^\/settings$/, W.settings],
  [/^\/book$/, bookView],
  [/^\/summary$/, summaryView],
];
let cleanup = null;
export function onLeave(fn) { cleanup = fn; }
async function route() {
  const h = curHash();
  const path = decodeURIComponent((h || '#/').slice(1).split('?')[0]) || '/';
  const query = new URLSearchParams((h.split('?')[1]) || '');
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  stopSpeaking();
  $('#sidebar').classList.remove('open');
  for (const [re, fn, isPublic] of routes) {
    const m = path.match(re);
    if (!m) continue;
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
window.addEventListener('nl:route', route);

// ---------------------------------------------------------------- boot
async function boot() {
  startTranslit();
  const trb = $('#tr-btn');
  const trSet = () => { trb.classList.toggle('on', trOn()); trb.title = trOn() ? 'إخفاء النطق بالحروف العربية' : 'إظهار النطق بالحروف العربية'; document.documentElement.classList.toggle('no-tr', !trOn()); };
  trb.onclick = () => { setPref('translit', !trOn()); trSet(); toast(trOn() ? '🔤 النطق بالحروف العربية: ظاهر' : 'النطق بالحروف العربية: مخفي'); };
  trSet();
  html($('#view'), '<div class="loading">جارٍ تجهيز معلّمك وتحميل تقدّمك…</div>');
  if (!caps.ready) await initCaps();
  try { await loadStore(); }
  catch (e) {
    console.warn('load failed', e);
    html($('#view'), `<div class="card empty"><h2>⚠️ تعذّر تحميل تقدّمك الآن</h2><p>تحقق من الاتصال بالإنترنت ثم أعد المحاولة. (لن يُحذف أي شيء.)</p><button class="btn primary" id="retry">🔄 أعد المحاولة</button></div>`);
    $('#retry').onclick = () => boot();
    return;
  }
  state.user = { id: 'me' };
  await refreshDash();
  route();
}
boot();

// ---------------------------------------------------------------- dashboard
const PLAN_IC = { diagnostic: '🎯', remedial: '🛠️', cards: '🃏', lesson: '📗', grammar: '📘', reading: '📖', writing: '✍️', exam: '⏱️', pronunciation: '🗣️', mistakes: '⚠️' };
async function viewDashboard(view) {
  const d = await refreshDash();
  const st = await status();
  const { chapters } = await GET('/curriculum');
  const p = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const cur = d.lessons.current ? content.lessonById.get(d.lessons.current) : null;
  const h = new Date().getHours();
  const hello = h < 11 ? 'God morgen' : h < 18 ? 'God dag' : 'God kveld';
  html(view, `
    <section class="hero">
      <div class="hero-pic">${fjordScene()}</div>
      <div class="hero-text">
        <div class="hello"><span class="no" lang="nb">${hello}!</span> 👋</div>
        <h1>معلّمك جاهز لدرس اليوم</h1>
        <div class="row hero-meta"><span class="pill">مستواك: <b>${esc(d.level || 'لم يُحدَّد بعد')}</b></span><span class="pill">🔥 ${d.streak} أيام متتالية</span><span class="pill">✏️ ${d.answeredToday} تمارين اليوم</span></div>
        ${cur ? `<a class="btn primary big cta" href="#/lesson/${esc(cur.id)}"><span>▶️ تابع الدرس ${esc(cur.id)}</span><span class="no" lang="nb">${esc(cur.title)}</span></a>
        <div class="row small"><span>📄 صفحات الكتاب ${cur.page}–${cur.pageEnd || cur.page}</span><a href="#/summary?p=${cur.page}">📖 اقرأ ملخص هذه الصفحات</a></div>` : ''}
        ${!d.diagnosticDone ? `<a class="btn ghost" href="#/diagnostic">🎯 ابدأ باختبار تحديد المستوى (15 دقيقة)</a>` : ''}
      </div>
    </section>
    ${!st.ai?.available ? `<div class="alert warn small">ℹ️ التصحيح الذكي (Claude) غير متاح في هذه النافذة: التمارين المغلقة تُصحَّح بالكامل، أما تصحيح الكتابة والمحادثة والتصريفات فتعمل عند فتح الصفحة داخل Claude والسماح لها باستعمال Claude.</div>` : ''}
    <div class="stats">
      ${[[d.lessons.completed + '/' + d.lessons.total, 'دروس مكتملة', '#/path'], [d.cards.due, 'بطاقات للمراجعة اليوم', '#/cards'], [d.openMistakes, 'أخطاء تحتاج تصحيحاً', '#/mistakes'], [d.writing.count, 'نصوص كتبتها', '#/writing']].map(([n, l, href]) => `<a class="stat" href="${href}"><b>${esc(n)}</b><span>${l}</span></a>`).join('')}
    </div>
    <section class="sec"><h2>📋 خطة اليوم</h2>
      <p class="muted small">رتّبها المعلم حسب أولويتك: الأخطاء المتكررة أولاً، ثم المراجعة، ثم الدرس الجديد.</p>
      <ol class="plan">${d.plan.map((x, i) => `<li><a href="${esc(x.href)}"><span class="num">${i + 1}</span><span class="ic">${PLAN_IC[x.type] || '•'}</span><span class="t">${esc(x.title_ar)}</span>${x.type === 'remedial' && x.priority === 1 ? '<span class="badge bad">إلزامي</span>' : ''}<span class="go">←</span></a></li>`).join('') || '<li class="empty">لا شيء الآن 🎉</li>'}</ol>
    </section>
    <section class="sec"><div class="row"><h2 style="margin:0">📚 فصول الكتاب</h2><span class="spacer"></span><a href="#/summary">ملخص كل الصفحات ←</a></div>
      <div class="covers">${chapters.map((c) => {
        const done = c.lessons.filter((l) => l.state === 'completed').length;
        return `<a class="cover" href="#/path?c=${c.no}">${chapterCover(c)}<div class="cv-body"><b>${esc(c.title_ar)}</b><span class="no small muted" lang="nb">${esc(c.title)}</span>
          <div class="row small muted"><span>ص ${esc((c.pages || []).join('–'))}</span><span class="spacer"></span><span>${done}/${c.lessons.length}</span></div><div class="progress"><i style="width:${p(done, c.lessons.length)}%"></i></div></div></a>`;
      }).join('')}</div>
    </section>
    <div class="grid grid-2">
      <section class="card"><h2>📈 تقدّمك</h2>
        ${[['الدروس', d.lessons.completed, d.lessons.total, '#/path'], ['القواعد', d.grammar.completed, d.grammar.total, '#/grammar'], ['نصوص القراءة', d.reading.completed, d.reading.total, '#/reading']].map(([l, a, b, h]) => `
          <a href="${h}" class="row" style="justify-content:space-between"><span>${l}</span><span class="small muted">${a}/${b}</span></a><div class="progress"><i style="width:${p(a, b)}%"></i></div>`).join('')}
        ${d.writing.avg != null ? `<p class="small">✍️ متوسط درجة الكتابة <b>${Math.round(d.writing.avg)}/100</b></p>` : ''}
        <h3 style="margin-top:1rem">نشاطك خلال 14 يوماً</h3>
        <canvas id="chart" height="120" style="width:100%" aria-label="نشاطك خلال 14 يوماً"></canvas>
      </section>
      <section class="card"><h2>🎯 نقاط الضعف</h2>
      ${d.weak.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>الموضوع</th><th>الإتقان</th><th></th></tr></thead><tbody>
      ${d.weak.map((w) => `<tr><td>${esc(w.label_ar)} <span class="muted small no">${esc(w.label_no || '')}</span><div class="small muted">${w.attempts} محاولات · ${w.openMistakes} أخطاء مفتوحة</div></td><td><div class="progress" style="min-width:70px"><i style="width:${w.mastery}%;background:var(--bad)"></i></div> ${w.mastery}%</td><td><a class="btn small ${w.required ? 'danger' : ''}" href="#/practice/${esc(w.tag)}">تدرّب</a>${w.grammar ? ` <a class="btn small" href="#/grammar/${esc(w.grammar)}">الشرح</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">لم أكتشف نقاط ضعف بعد. حلّ تمارين أكثر وسأتابعك.</p>'}
      </section>
    </div>
    ${d.exams.length ? `<section class="card"><h2>⏱️ آخر الامتحانات</h2>${d.exams.map((x) => `<div class="row"><span>${esc(x.result.exam || x.exam_id)}</span><span class="small muted">${esc(String(x.finished_at || '').slice(0, 10))}</span><span class="spacer"></span><span class="badge ${x.result.passed ? 'ok' : 'bad'}">${x.result.pct}% · ${esc(x.result.level || '')}</span></div>`).join('')}</section>` : ''}`);
  GET('/stats').then((s) => drawChart($('#chart'), s.days)).catch(() => {});
  return '🏠 الرئيسية';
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
    <p class="small muted">${d.questions.length} سؤالاً من B1 إلى B2. أجب بصدق ولا تخمّن عشوائياً – اترك السؤال فارغاً إن لم تعرف.</p></section>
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
async function viewPath(view, query) {
  const { chapters } = await GET('/curriculum');
  const want = Number(query?.get('c')) || 0;
  html(view, `<section class="page-head"><h1>🗺️ مسار الدروس</h1><p class="muted">الكتاب كله بالترتيب: 15 فصلاً، وكل درس عليه أرقام صفحاته. يُفتح الدرس التالي عندما تُنهي تمارين الدرس الحالي بنسبة 70% أو أكثر. الملخصات مفتوحة دائماً.</p></section>
    ${chapters.map((c) => {
      const done = c.lessons.filter((l) => l.state === 'completed').length;
      const open = c.lessons.some((l) => l.state !== 'locked');
      const isOpen = want ? want === c.no : open && done < c.lessons.length;
      return `<details class="chapter" id="ch-${c.no}" ${isOpen ? 'open' : ''} style="--ch:${chColor(c.no)[0]};--ch2:${chColor(c.no)[1]}">
        <summary><div class="ch-cover">${chapterCover(c)}</div><div class="ch-info">
          <div class="small muted">الفصل ${c.no} · ص ${esc((c.pages || []).join('–'))}</div>
          <h2>${esc(c.title_ar)}</h2><div class="no muted" lang="nb">${esc(c.title)}</div>
          <div class="row small"><span>${done}/${c.lessons.length} دروس مكتملة</span><div class="progress" style="flex:1;min-width:80px"><i style="width:${(done / c.lessons.length) * 100}%"></i></div></div>
          <div class="row small"><a class="badge" href="#/summary?c=${c.no}">📖 ملخص صفحات الفصل</a>${(c.grammar || []).map((g) => `<a class="badge primary" href="#/grammar/${esc(g)}">📘 ${esc(content.grammarById.get(g)?.title_ar || g)}</a>`).join('')}</div>
        </div></summary>
        ${c.theme_ar ? `<p class="small ch-theme">${esc(c.theme_ar)}</p>` : ''}
        <ol class="timeline">${c.lessons.map((l) => `<li class="st-${l.state}"><a href="${l.state === 'locked' ? 'javascript:void 0' : '#/lesson/' + esc(l.id)}" data-locked="${l.state === 'locked' ? 1 : ''}">
          <span class="dot">${l.state === 'completed' ? '✓' : l.state === 'locked' ? '🔒' : esc(l.id.split('.')[1])}</span>
          <span class="ic">${l.emoji || '📄'}</span>
          <span class="t"><b>${esc(l.id)}</b> <span class="no" lang="nb">${esc(l.title)}</span><br><span class="small muted">${esc(l.title_ar)} · ص ${l.page}${l.pageEnd && l.pageEnd !== l.page ? '–' + l.pageEnd : ''}</span></span>
          <span class="spacer"></span>${l.answered ? `<span class="small muted">${l.answered}/${l.total} · ${pct(l.score)}</span>` : ''}${l.state === 'open' || l.state === 'in_progress' ? '<span class="badge primary">ابدأ ←</span>' : ''}</a></li>`).join('')}</ol>
      </details>`;
    }).join('')}`);
  view.addEventListener('click', (e) => { if (e.target.closest('[data-locked="1"]')) toast('🔒 هذا الدرس مقفل: أكمل الدرس السابق أولاً (كل التمارين بنسبة 70% على الأقل). يمكنك قراءة ملخص صفحاته من «ملخص الكتاب».'); });
  if (want) setTimeout(() => $('#ch-' + want)?.scrollIntoView({ block: 'start' }), 60);
  return '🗺️ مسار الدروس';
}

// ---------------------------------------------------------------- lesson
async function viewLesson(view, id, tab = 'book') {
  let d;
  try { d = await GET('/lessons/' + encodeURIComponent(id)); }
  catch (e) {
    if (e.status === 403) { html(view, `<div class="card empty"><h2>🔒 الدرس ${esc(id)} مقفل</h2><p>${esc(e.message)}</p>${e.body?.previous ? `<a class="btn primary" href="#/lesson/${esc(e.body.previous)}">اذهب إلى الدرس ${esc(e.body.previous)}</a>` : ''} ${content.lessonById.get(id) ? `<a class="btn" href="#/summary?p=${content.lessonById.get(id).page}">📖 اقرأ ملخص صفحات هذا الدرس</a>` : ''}</div>`); return '🔒'; }
    throw e;
  }
  const L = d.lesson;
  const tabs = [['book', `📖 ملخص وصفحات الكتاب`], ['text', '📄 نص الدرس مع ترجمة'], ['vocab', `🧠 المفردات (${L.vocab?.length || 0})`], ['expr', '💬 التعابير'], ['ex', `✏️ التمارين (${L.exercises.length})`], ['speak', '🗣️ تحدّث']];
  const answered = Object.keys(d.scores || {}).length;
  html(view, `
    <section class="lesson-head" style="--ch:${chColor(d.chapter.no)[0]};--ch2:${chColor(d.chapter.no)[1]}">
      <div class="lh-art">${chapterCover({ ...(content.chapters.find((c) => c.no === d.chapter.no) || {}), no: d.chapter.no, emoji: L.emoji || '📗' })}</div>
      <div class="lh-text">
      <div class="row small crumbs"><a href="#/path?c=${d.chapter.no}">🗺️ الفصل ${d.chapter.no}: ${esc(d.chapter.title_ar)}</a><span class="spacer"></span><span class="pill">📄 الكتاب ص ${L.page}${L.pageEnd && L.pageEnd !== L.page ? '–' + L.pageEnd : ''}</span></div>
      <h1><span class="no" lang="nb">${esc(L.id)} ${esc(L.title)}</span></h1>
      <p class="lh-ar">${esc(L.title_ar)}</p>
      ${L.summary_ar ? `<p>${esc(L.summary_ar)}</p>` : ''}
      ${L.goals_ar?.length ? `<details><summary>🎯 أهداف الدرس</summary><ul>${L.goals_ar.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></details>` : ''}
      <div class="row"><span class="small">التمارين: ${answered}/${L.exercises.length}</span><div class="progress" style="flex:1"><i id="lprog" style="width:${(answered / L.exercises.length) * 100}%"></i></div>
      ${d.state.state === 'completed' ? '<span class="badge ok">✅ مكتمل</span>' : ''}</div>
      ${d.chapter.grammar?.length ? `<div class="row small">قواعد الفصل: ${d.chapter.grammar.map((g) => `<a class="badge primary" href="#/grammar/${esc(g.id)}">📘 ${esc(g.title_ar || g.id)}</a>`).join('')}</div>` : ''}
      </div>
    </section>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div id="ltab"></div>
    <div class="row" style="margin-top:1rem">${d.prev ? `<a class="btn" href="#/lesson/${esc(d.prev)}">→ الدرس السابق</a>` : ''}<span class="spacer"></span><span id="lnext">${nextBtn(d.next)}</span></div>`);

  const show = (k) => {
    $$('.tabs button', view).forEach((b) => b.classList.toggle('active', b.dataset.tab === k));
    setHashSilently(`#/lesson/${L.id}/${k}`);
    const el = $('#ltab');
    if (k === 'text') return lessonText(el, L);
    if (k === 'vocab') return vocabCards(el, L.vocab || []);
    if (k === 'expr') return expressions(el, L.expressions || []);
    if (k === 'book') return lessonBookPages(el, L);
    if (k === 'ex') return lessonExercises(el, L, d);
    if (k === 'speak') return speakingPractice(el, L.speaking?.length ? L.speaking : (L.text || []).slice(0, 6));
  };
  $('.tabs', view).onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); };
  show(tabs.some((t) => t[0] === tab) ? tab : 'book');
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
  html(el, `${title}<div class="row" style="margin-bottom:.6rem"><button class="btn small" id="add-all">➕ أضف كل الكلمات إلى البطاقات</button><span class="small muted">🔊 عادي · 🐢 بطيء · 📚 التصريفات (حاضر، ماضٍ، جمع…) في جمل · الخط تحت الأصوات الصعبة على المتحدث العربي</span></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${vocab.map((v, i) => {
      const hard = markHard(v.no);
      return `<article class="vocab-card card">
        <div class="pic" data-img="${esc(v.img || '')}">${esc(v.emoji || '📝')}</div>
        <div class="w"><span class="no" lang="nb">${hard.html}</span> ${playBtn(v.no)} ${playBtn(v.no, '🐢', 'ببطء').replace('<button', '<button data-slow')} ${formsBtn(v.no, v.ar)}</div>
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
  html(el, list.length ? `<section class="card"><p class="small muted">تعابير جاهزة من الدرس – احفظها كما هي واستعملها في الكتابة والمحادثة.</p>${list.map((x) => `<div class="example"><div class="row"><span class="no" lang="nb">${hl(x.no)}</span>${playBtn(x.no)}${formsBtn(x.no, x.ar)}</div><div class="muted">${esc(x.ar)}</div>${x.ex ? `<div class="small"><span class="no">${hl(x.ex)}</span> – ${esc(x.ex_ar || '')}</div>` : ''}</div>`).join('')}</section>` : '<div class="empty card">لا توجد تعابير خاصة في هذا الدرس.</div>');
}
function bookPages(el, _book, L) {
  html(el, `<section class="card"><h3>📚 هذا الدرس في كتابك</h3>
    <p>افتح كتاب <b>God i norsk 2 – Tekstbok B1</b> على <b>الصفحات ${L.page}${L.pageEnd && L.pageEnd !== L.page ? '–' + L.pageEnd : ''}</b>. نصوص المنصة مكتوبة على نفس موضوع الصفحات ومفرداتها، وتمارينها مبنية عليها.</p>
    <p class="small muted">تريد فهم فقرة من الكتاب نفسه؟ انسخها أو اكتبها هنا، وسيترجمها المعلم جملة جملة ويشرح مفرداتها وتعابيرها بالعربية.</p>
    <textarea id="bk-text" class="no" dir="ltr" lang="nb" rows="5" placeholder="Lim inn teksten fra boka her…"></textarea>
    <div class="row" style="margin-top:.5rem"><button class="btn primary" id="bk-tr">🌐 ترجم واشرح بالعربية</button><button class="btn small" id="bk-say">🔊 استمع</button></div>
    <div id="bk-out" style="margin-top:.8rem"></div></section>`);
  $('#bk-say', el).onclick = () => speak($('#bk-text', el).value);
  $('#bk-tr', el).onclick = async (e) => {
    const text = $('#bk-text', el).value.trim(); if (!text) return toast('ألصق نصاً أولاً');
    const b = e.currentTarget; b.disabled = true; b.textContent = '… المعلم يترجم (قد يستغرق دقيقة)';
    try { html($('#bk-out', el), translationHTML(await POST('/translate', { text: text.slice(0, 6000), purpose: 'book' }))); }
    catch (err) { html($('#bk-out', el), errorBox(err)); }
    b.disabled = false; b.textContent = '🌐 ترجم واشرح بالعربية';
  };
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
    <p class="small muted">1) استمع للجملة (عادي ثم بطيء). 2) اضغط 🎙️ وقلها بصوت واضح. سأقارن ما سمعته بالجملة وأريك الكلمات التي لم تُنطق بوضوح. </p>
    ${rec ? '' : '<div class="alert warn small">الميكروفون غير متاح هنا (يعمل في Chrome أو Edge على الكمبيوتر، وفي تطبيق Claude على الكمبيوتر). استمع للجملة وكرّرها بصوت عالٍ.</div>'}
    ${items.map((s, i) => `<div class="example" data-i="${i}">
      <div class="row"><span class="no" lang="nb" style="font-size:1.15rem">${hl(s.no)}</span></div><div class="muted small">${esc(s.ar)}</div>
      <div class="row" style="margin-top:.4rem">${playBtn(s.no, '🔊 استمع')} ${playBtn(s.no, '🐢 ببطء').replace('<button', '<button data-slow')}
        ${rec ? '<button class="btn small primary sr">🎙️ قلها</button>' : ''}</div>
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
}

export { speak, modal };
