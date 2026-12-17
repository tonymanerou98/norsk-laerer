// Arabic page-by-page summaries of the course book (printed page numbers), shown without needing the PDF.
import { $, $$, esc, html, speak } from './core.js';
import { content } from './content.js';
import { showForms } from './wordforms.js';
import { book, pdfPagesFor, renderPage } from './book.js';
import { bookOpener } from './bookui.js';
import { chapterCover, chColor } from './art.js';

const FRONT = { no: 0, title: 'Innledning', title_ar: 'مقدمة الكتاب', emoji: '📘' };
const BACK = { no: 99, title: 'Minigrammatikk og ordliste', title_ar: 'القواعد المختصرة وقائمة الكلمات', emoji: '📒' };

/** Groups of pages: front matter, the 15 chapters, then the grammar appendix and word list. */
export function summaryGroups() {
  const chs = [...content.chapters].sort((a, b) => a.no - b.no);
  const groups = new Map();
  const groupOf = (p) => {
    let g = FRONT;
    for (const c of chs) if (c.pages && p >= c.pages[0]) g = c;
    const last = chs[chs.length - 1];
    if (g === last && last.pages && p > last.pages[1]) g = BACK;
    return g;
  };
  for (const s of content.summaries) {
    const g = groupOf(s.p);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  return [...groups.entries()].map(([g, pages]) => ({ g, pages: pages.sort((a, b) => a.p - b.p) }));
}

export function summariesFor(from, to = from) {
  return content.summaries.filter((s) => s.p >= from && s.p <= to).sort((a, b) => a.p - b.p);
}

export function pageCardHTML(s) {
  const lesson = content.lessons.find((l) => s.p >= l.page && s.p <= (l.pageEnd || l.page));
  return `<article class="sum-page" id="sp-${s.p}">
    <div class="pg-tab"><span>صفحة</span><b>${s.p}</b></div>
    <div class="pg-body">
      <div class="row"><h3>${esc(s.t)}</h3><span class="spacer"></span>${lesson ? `<a class="badge" href="#/lesson/${esc(lesson.id)}">📗 الدرس ${esc(lesson.id)}</a>` : ''}</div>
      <p class="sum-text">${esc(s.s)}</p>
      ${s.w?.length ? `<div class="pg-label">🧠 كلمات الصفحة <span class="muted">— 🔊 للاستماع، واضغط الكلمة لترى تصريفها في جمل</span></div>
      <div class="sum-words">${s.w.map(([no, ar]) => `<span class="sum-w"><button class="play" data-say="${esc(no)}" title="استمع" aria-label="استمع">🔊</button><button class="linkish" data-forms="${esc(no)}" data-forms-ar="${esc(ar)}" title="التصريفات والجمل"><span class="no" lang="nb">${esc(no)}</span><span class="ar">${esc(ar)}</span></button></span>`).join('')}</div>` : ''}
      ${s.g ? `<div class="sum-g"><span class="pg-label">📐 القاعدة</span><span class="g">${esc(s.g)}</span></div>` : ''}
      <div class="row pg-actions">
        ${s.w?.length ? `<button class="btn small sum-forms" data-p="${s.p}">📚 تصريف كل الكلمات (حاضر، ماضٍ، مستقبل، جمع) في جمل 🔊</button>` : ''}
        <button class="btn small sum-img" data-p="${s.p}">🖼️ صورة الصفحة من كتابك</button>
      </div>
      <div class="sum-forms-out stack"></div><div class="sum-img-out"></div>
    </div>
  </article>`;
}

export function wireSpeak(root) {
  $$('.sum-forms', root).forEach((b) => {
    b.onclick = () => {
      const s = content.summaries.find((x) => x.p === Number(b.dataset.p));
      b.hidden = true;
      showForms($('.sum-forms-out', b.closest('.pg-body')), s.w.map(([no, ar]) => ({ no, ar })));
    };
  });
  $$('.sum-img', root).forEach((b) => { b.onclick = () => showPageImage(b); });
}

async function showPageImage(b) {
  const out = $('.sum-img-out', b.closest('.pg-body'));
  if (out.childElementCount && !$('.bk-opener', out)) { html(out, ''); b.textContent = '🖼️ صورة الصفحة من كتابك'; return; }
  if (!book.doc) {
    html(out, '<div class="bk-opener"></div>');
    bookOpener($('.bk-opener', out), () => { html(out, ''); showPageImage(b); });
    return;
  }
  html(out, '<div class="loading">… جارٍ عرض الصفحة</div>');
  const pages = pdfPagesFor(Number(b.dataset.p));
  if (!pages.length) { html(out, '<div class="empty">لم أجد هذه الصفحة في ملفك.</div>'); return; }
  const w = Math.min(900, out.clientWidth || 700);
  html(out, '');
  for (const p of pages) { const c = await renderPage(p, w); c.classList.add('pg-img'); out.appendChild(c); }
  b.textContent = '✕ إخفاء صورة الصفحة';
}

/** Summary block used inside a lesson. */
export function lessonSummaryHTML(L) {
  const list = summariesFor(L.page, L.pageEnd || L.page);
  if (!list.length) return '';
  return `<details class="card sum-lesson" open><summary><b>📄 ملخص الصفحات ${L.page}${L.pageEnd && L.pageEnd !== L.page ? '–' + L.pageEnd : ''} بالعربية</b> <span class="small muted">(${list.length} صفحات)</span></summary>
    <div class="stack" style="margin-top:.6rem">${list.map(pageCardHTML).join('')}</div></details>`;
}

/** #/summary — the whole book, page by page, grouped by chapter. ?c=<chapter no> or ?p=<page> */
export async function summaryView(view, query) {
  const groups = summaryGroups();
  const total = content.summaries.length;
  let open = query?.get('c');
  const pq = Number(query?.get('p')) || 0;
  if (pq) { const hit = groups.find((x) => x.pages.some((s) => s.p === pq)); if (hit) open = String(hit.g.no); }

  const listHTML = () => `<div class="covers">${groups.map(({ g, pages }) => `
    <a class="cover sum-ch" href="#/summary?c=${g.no}">${chapterCover(g)}<div class="cv-body">
      <span class="small muted">${g.no && g.no < 99 ? `الفصل ${g.no}` : g.no ? 'ملحق' : 'البداية'} · ص ${pages[0].p}–${pages[pages.length - 1].p}</span>
      <b>${esc(g.title_ar)}</b><span class="small muted no" lang="nb">${esc(g.title)}</span><span class="small">${pages.length} صفحة ملخّصة</span></div></a>`).join('')}</div>`;

  const draw = () => {
    const grp = groups.find((x) => String(x.g.no) === String(open));
    if (!grp) {
      html(view, `<section class="page-head"><h1>📖 ملخص الكتاب كاملاً</h1>
        <p class="muted">ملخص بالعربية لكل صفحة من كتاب <span class="no">God i norsk 2</span> (${total} صفحة، من ص ${content.summaries[0].p} إلى ص ${content.summaries[total - 1].p})، مع الكلمات المهمة وصوتها وتصريفاتها في جمل، والقاعدة. اقرأ الملخص قبل الدرس أو بعده للمراجعة.</p>
        <div class="row"><input id="sum-q" type="search" placeholder="ابحث في الملخصات (كلمة نرويجية أو عربية)…" style="flex:1"><label class="row small">صفحة <input id="sum-p" type="number" min="3" max="250" style="width:5rem"></label></div></section>
        <div id="sum-res" class="stack"></div>${listHTML()}`);
      $('#sum-p').onchange = (e) => { const p = Number(e.target.value); const hit = groups.find((x) => x.pages.some((s) => s.p === p)); if (hit) { open = String(hit.g.no); draw(); setTimeout(() => $(`#sp-${p}`)?.scrollIntoView({ block: 'start' }), 50); } };
      $('#sum-q').oninput = (e) => {
        const q = e.target.value.trim().toLowerCase();
        const res = $('#sum-res');
        if (q.length < 2) { html(res, ''); return; }
        const hits = content.summaries.filter((s) => (s.t + ' ' + s.s + ' ' + s.g + ' ' + (s.w || []).flat().join(' ')).toLowerCase().includes(q)).slice(0, 30);
        html(res, hits.length ? `<div class="small muted">${hits.length} نتيجة</div>${hits.map(pageCardHTML).join('')}` : '<div class="empty">لا نتائج</div>');
        wireSpeak(res);
      };
      return;
    }
    const idx = groups.indexOf(grp);
    const prev = groups[idx - 1], next = groups[idx + 1];
    const nav = `<div class="row">${prev ? `<a class="btn small" href="#/summary?c=${prev.g.no}">→ ${esc(prev.g.title_ar)}</a>` : ''}<span class="spacer"></span><a class="btn small" href="#/summary">كل الفصول</a><span class="spacer"></span>${next ? `<a class="btn small" href="#/summary?c=${next.g.no}">${esc(next.g.title_ar)} ←</a>` : ''}</div>`;
    html(view, `<section class="lesson-head" style="--ch:${chColor(grp.g.no)[0]};--ch2:${chColor(grp.g.no)[1]}"><div class="lh-art">${chapterCover(grp.g)}</div><div class="lh-text">
      <div class="row small crumbs"><a href="#/summary">📖 ملخص الكتاب</a><span>›</span><span>${grp.g.no && grp.g.no < 99 ? `الفصل ${grp.g.no}` : ''}</span></div>
      <h1>${esc(grp.g.title_ar)}</h1>
      <div class="no lh-ar" lang="nb">${esc(grp.g.title)}</div>
      <div class="pg-jump">${grp.pages.map((x) => `<button data-jump="${x.p}">${x.p}</button>`).join('')}</div><p class="small" style="margin:.6rem 0 0">اختر رقم الصفحة للقفز إليها. 🔊 = استمع · اضغط الكلمة = تصريفها في جمل · 🖼️ = صورة الصفحة من كتابك.</p></div></section>
      <div class="stack">${grp.pages.map(pageCardHTML).join('')}</div><section class="card">${nav}</section>`);
    wireSpeak(view);
    $$('.pg-jump [data-jump]', view).forEach((b) => { b.onclick = () => $(`#sp-${b.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  };
  draw();
  if (pq) setTimeout(() => $(`#sp-${pq}`)?.scrollIntoView({ block: 'start' }), 50);
  return '📖 ملخص الكتاب';
}
