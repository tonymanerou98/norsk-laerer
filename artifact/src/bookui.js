// Book UI: open the learner's own PDF, show the real pages in each lesson, translate/explain and practise each page.
import { $, $$, esc, html, GET, POST, toast, errorBox, renderExercises, pct } from './core.js';
import { book, openBook, pdfPagesFor, printedFor, renderPage, explainPage, pageExercises, onBookChange } from './book.js';
import { tagList } from './local-server.js';
import { content } from './content.js';
import { lessonSummaryHTML, wireSpeak } from './summaries.js';

/** "Open my book" card. Calls onOpen after the PDF is ready. */
export function bookOpener(el, onOpen) {
  html(el, `<section class="card book-open">
    <h3>📚 افتح كتابك (PDF) لترى صفحاته الحقيقية هنا</h3>
    <p class="small">اختر ملف كتاب <b>God i norsk 2 – Tekstbok B1</b> من جهازك. يُقرأ الملف داخل هذه الصفحة فقط ولا يُرفع إلى أي مكان. ستحتاج إلى اختياره مرة واحدة في كل جلسة دراسة.</p>
    <label class="btn primary" style="cursor:pointer">📂 اختر ملف الكتاب<input type="file" accept="application/pdf,.pdf" hidden class="bk-file"></label>
    <div class="bk-status small muted" style="margin-top:.5rem"></div></section>`);
  $('.bk-file', el).onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const st = $('.bk-status', el);
    st.textContent = '⏳ جارٍ فتح الكتاب… (الملف كبير، قد يستغرق دقيقة)';
    try {
      await openBook(f, (x) => { st.textContent = `⏳ جارٍ فتح الكتاب… ${Math.round(x * 100)}%`; });
      toast(book.mapped ? `✅ فُتح الكتاب (${book.pages} صفحة)` : `فُتح الملف (${book.pages} صفحة). ترقيم الصفحات قد يختلف قليلاً.`, 4000);
      onOpen?.();
    } catch (err) { st.textContent = '⚠️ ' + (err.message || err); }
  };
}

function translationBlock(r) {
  return `<div class="stack">${r.summary_ar ? `<div class="alert ok">📝 ${esc(r.summary_ar)}</div>` : ''}
    <div class="sents">${(r.sentences || []).map((s) => `<div class="sent" data-say="${esc(s.no)}" tabindex="0" title="اضغط للاستماع"><div class="no" lang="nb">${esc(s.no)}</div><div class="ar">${esc(s.ar)}</div></div>`).join('')}</div>
    ${r.vocabulary?.length ? `<h4>🧠 مفردات الصفحة</h4><table class="t">${r.vocabulary.map((v) => `<tr><td class="no"><button class="play" data-say="${esc(v.word)}">🔊</button> ${esc(v.word)}</td><td>${esc(v.ar)}</td><td class="small muted">${esc(v.note_ar || '')}</td><td><button class="btn small add-w" data-w="${esc(v.word)}" data-ar="${esc(v.ar)}">➕</button></td></tr>`).join('')}</table>` : ''}
    ${r.expressions?.length ? `<h4>💬 تعابير</h4>${r.expressions.map((x) => `<div class="example"><span class="no">${esc(x.expression)}</span> <button class="play" data-say="${esc(x.expression)}">🔊</button> – ${esc(x.ar)}<div class="small muted">${esc(x.explanation_ar || '')}</div>${x.example ? `<div class="small no">${esc(x.example)}</div>` : ''}</div>`).join('')}` : ''}
    ${r.tasks_ar?.length ? `<h4>📋 تمارين الكتاب في هذه الصفحة</h4><ul>${r.tasks_ar.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</div>`;
}

/** One real page: image + Claude's reading + exercises about the page. */
async function pageSection(pdfPage) {
  const sec = document.createElement('section');
  sec.className = 'card book-page';
  const printed = printedFor(pdfPage);
  sec.innerHTML = `<div class="row"><h3>📄 صفحة ${printed ?? '?'} <span class="small muted">(PDF ${pdfPage})</span></h3><span class="spacer"></span>
      <button class="btn small primary bp-tr">🌐 ترجم واشرح بالعربية</button><button class="btn small bp-ex">✏️ تمارين على هذه الصفحة</button></div>
    <div class="grid grid-2"><div class="bp-img"><div class="loading">جارٍ عرض الصفحة…</div></div><div><div class="bp-tr-out"></div></div></div>
    <div class="bp-ex-out"></div>`;
  let canvas = null;
  renderPage(pdfPage, 700).then((c) => { canvas = c; $('.bp-img', sec).replaceChildren(c); }).catch((e) => { $('.bp-img', sec).innerHTML = errorBox(e); });
  const saved = await GET('/booknotes/' + pdfPage);
  const showTr = (r) => { html($('.bp-tr-out', sec), translationBlock(r)); $('.sents', sec)?.classList.remove('hide-ar'); };
  const showEx = (d) => {
    const box = $('.bp-ex-out', sec);
    if (!d?.note?.exercises?.length) { html(box, '<div class="empty small">لا توجد تمارين لهذه الصفحة.</div>'); return; }
    html(box, `<h4>✏️ تمارين من الصفحة ${printed ?? ''}</h4><div class="bp-exs"></div><button class="btn small bp-regen">🔄 تمارين جديدة</button>`);
    renderExercises($('.bp-exs', box), d.note.exercises, { kind: 'book', ref: 'p' + pdfPage, previous: d.scores });
    $('.bp-regen', box).onclick = () => makeEx(true);
  };
  if (saved?.note?.explain) { showTr(saved.note.explain); $('.bp-tr', sec).textContent = '🔄 أعد الترجمة'; }
  if (saved?.note?.exercises?.length) showEx(saved);

  const busy = (b, on, label) => { b.disabled = on; if (label) b.textContent = label; };
  $('.bp-tr', sec).onclick = async (e) => {
    const b = e.currentTarget; if (!canvas) return toast('انتظر حتى تظهر الصفحة');
    busy(b, true, '… المعلم يقرأ الصفحة (حتى دقيقة)');
    try { const r = await explainPage(canvas); await POST('/booknotes/' + pdfPage, { explain: r }); showTr(r); busy(b, false, '🔄 أعد الترجمة'); }
    catch (err) { html($('.bp-tr-out', sec), errorBox(err)); busy(b, false, '🌐 ترجم واشرح بالعربية'); }
  };
  async function makeEx(again) {
    const b = $('.bp-ex', sec); if (!canvas) return toast('انتظر حتى تظهر الصفحة');
    busy(b, true, '… المعلم يكتب التمارين (حتى دقيقة)');
    try {
      const list = await pageExercises(canvas, tagList());
      if (!list.length) { toast('هذه الصفحة بلا محتوى للتمارين (غلاف أو صورة أو فهرس).'); busy(b, false, '✏️ تمارين على هذه الصفحة'); return; }
      await POST('/booknotes/' + pdfPage, { exercises: list });
      showEx(await GET('/booknotes/' + pdfPage));
    } catch (err) { html($('.bp-ex-out', sec), errorBox(err)); }
    busy(b, false, again ? '✏️ تمارين على هذه الصفحة' : '✏️ تمارين على هذه الصفحة');
  }
  $('.bp-ex', sec).onclick = () => makeEx(false);
  sec.addEventListener('click', async (e) => {
    const a = e.target.closest('.add-w'); if (!a) return;
    try { await POST('/cards', { word: a.dataset.w, data: { ar: a.dataset.ar } }); a.textContent = '✅'; a.disabled = true; } catch (err) { toast(err.message); }
  });
  return sec;
}

/** Lesson tab: the real pages of the lesson. */
export function lessonBookPages(outer, L) {
  html(outer, `${lessonSummaryHTML(L)}<div class="bk-real"></div>`);
  wireSpeak(outer);
  const el = $('.bk-real', outer);
  const range = `${L.page}${L.pageEnd && L.pageEnd !== L.page ? '–' + L.pageEnd : ''}`;
  if (!book.doc) {
    html(el, `<div class="alert">📖 هذا الدرس = <b>الصفحات ${range}</b> في كتابك.</div><div class="bk-opener"></div>`);
    bookOpener($('.bk-opener', el), () => lessonBookPages(outer, L));
    return;
  }
  const printed = []; for (let p = L.page; p <= (L.pageEnd || L.page); p++) printed.push(p);
  const pdfPages = [...new Set(printed.flatMap(pdfPagesFor))];
  html(el, `<div class="alert small">📖 الصفحات ${range} من كتابك. ابدأ بقراءة الصفحة، ثم «ترجم واشرح»، ثم «تمارين على هذه الصفحة». تُحفظ الترجمة والتمارين ونتائجك.</div><div class="bk-pages stack"></div>`);
  const box = $('.bk-pages', el);
  (async () => { for (const p of pdfPages) box.appendChild(await pageSection(p)); })();
}

/** Full book viewer: #/book?p=<printed page> */
export async function bookView(view, query) {
  if (!book.doc) {
    html(view, '<div class="bk-opener"></div>');
    bookOpener($('.bk-opener', view), () => bookView(view, query));
    return '📚 كتابي';
  }
  let printed = Number(query?.get('p')) || 9;
  const lessonFor = (pg) => content.lessons.find((l) => pg >= l.page && pg <= (l.pageEnd || l.page));
  const draw = async () => {
    const l = lessonFor(printed);
    html(view, `<section class="card"><div class="row"><h2 style="margin:0">📚 <span class="no">${esc(book.name.replace(/\.pdf$/i, '').slice(0, 60))}</span></h2><span class="spacer"></span>
      <button class="btn small" id="bk-prev">→ السابقة</button><label class="row small">صفحة <input id="bk-n" type="number" min="1" max="${book.pages}" value="${printed}" style="width:5rem"></label><button class="btn small" id="bk-next">التالية ←</button></div>
      ${l ? `<div class="row small" style="margin-top:.5rem">هذه الصفحة في <a class="badge primary" href="#/lesson/${esc(l.id)}">📗 الدرس ${esc(l.id)} <span class="no">${esc(l.title)}</span></a></div>` : ''}</section><div id="bk-one"></div>`);
    $('#bk-prev').onclick = () => { printed = Math.max(1, printed - 1); draw(); };
    $('#bk-next').onclick = () => { printed = printed + 1; draw(); };
    $('#bk-n').onchange = (e) => { printed = Math.max(1, Number(e.target.value) || 1); draw(); };
    const pages = pdfPagesFor(printed);
    if (!pages.length) { html($('#bk-one'), '<div class="empty card">لا توجد هذه الصفحة في الملف.</div>'); return; }
    for (const p of pages) $('#bk-one').appendChild(await pageSection(p));
  };
  draw();
  return '📚 كتابي';
}
export { onBookChange };
