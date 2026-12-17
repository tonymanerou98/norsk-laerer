// Arabic page-by-page summaries of the course book (printed page numbers), shown without needing the PDF.
import { $, $$, esc, html, speak } from './core.js';
import { content } from './content.js';
import { showForms } from './wordforms.js';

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
  return `<article class="card sum-page" id="sp-${s.p}">
    <div class="row"><span class="badge primary">ص ${s.p}</span><h3 style="margin:0">${esc(s.t)}</h3><span class="spacer"></span>
    ${lesson ? `<a class="badge" href="#/lesson/${esc(lesson.id)}">📗 الدرس ${esc(lesson.id)}</a>` : ''}</div>
    <p class="sum-text">${esc(s.s)}</p>
    ${s.w?.length ? `<div class="sum-words">${s.w.map(([no, ar]) => `<span class="chip sum-w"><button class="play" data-say="${esc(no)}" title="استمع">🔊</button> <button class="linkish" data-forms="${esc(no)}" data-forms-ar="${esc(ar)}" title="التصريفات والجمل"><span class="no" dir="ltr">${esc(no)}</span> <span class="muted">— ${esc(ar)}</span> 📚</button></span>`).join('')}</div>
    <button class="btn small sum-forms" data-p="${s.p}">📚 كل كلمات الصفحة: الحاضر والماضي والمستقبل والجمع + جملة لكل شكل 🔊</button><div class="sum-forms-out stack"></div>` : ''}
    ${s.g ? `<div class="alert small sum-g">📐 <b>القاعدة:</b> <span>${esc(s.g)}</span></div>` : ''}
  </article>`;
}

export function wireSpeak(root) {
  $$('.sum-forms', root).forEach((b) => {
    b.onclick = () => {
      const s = content.summaries.find((x) => x.p === Number(b.dataset.p));
      b.hidden = true;
      showForms(b.nextElementSibling, s.w.map(([no, ar]) => ({ no, ar })));
    };
  });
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

  const listHTML = () => groups.map(({ g, pages }) => `
    <a class="card sum-ch row" href="#/summary?c=${g.no}">
      <span style="font-size:1.6rem">${g.emoji || '📗'}</span>
      <div><b>${g.no && g.no < 99 ? `الفصل ${g.no}: ` : ''}${esc(g.title_ar)}</b><div class="small muted no" dir="ltr">${esc(g.title)}</div></div>
      <span class="spacer"></span><span class="badge">ص ${pages[0].p}–${pages[pages.length - 1].p}</span></a>`).join('');

  const draw = () => {
    const grp = groups.find((x) => String(x.g.no) === String(open));
    if (!grp) {
      html(view, `<section class="card"><h1>📖 ملخص الكتاب كاملاً</h1>
        <p class="muted">ملخص بالعربية لكل صفحة من كتاب <span class="no">God i norsk 2</span> (${total} صفحة، من ص ${content.summaries[0].p} إلى ص ${content.summaries[total - 1].p})، مع الكلمات المهمة وصوتها وتصريفاتها في جمل، والقاعدة. اقرأ الملخص قبل الدرس أو بعده للمراجعة.</p>
        <div class="row"><input id="sum-q" type="search" placeholder="ابحث في الملخصات (كلمة نرويجية أو عربية)…" style="flex:1"><label class="row small">صفحة <input id="sum-p" type="number" min="3" max="250" style="width:5rem"></label></div></section>
        <div id="sum-res" class="stack"></div><div class="stack">${listHTML()}</div>`);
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
    html(view, `<section class="card"><h1>${grp.g.emoji || '📗'} ${grp.g.no && grp.g.no < 99 ? `الفصل ${grp.g.no}: ` : ''}${esc(grp.g.title_ar)}</h1>
      <div class="muted no" dir="ltr">${esc(grp.g.title)}</div>
      <p class="small muted">الصفحات ${grp.pages[0].p}–${grp.pages[grp.pages.length - 1].p}: ملخص كل صفحة بالعربية. اضغط 🔊 لتسمع الكلمة، واضغط على الكلمة نفسها 📚 لترى تصريفها (الحاضر، الماضي، المستقبل، الجمع…) مع جملة مسموعة لكل شكل.</p>${nav}</section>
      <div class="stack">${grp.pages.map(pageCardHTML).join('')}</div><section class="card">${nav}</section>`);
    wireSpeak(view);
  };
  draw();
  if (pq) setTimeout(() => $(`#sp-${pq}`)?.scrollIntoView({ block: 'start' }), 50);
  return '📖 ملخص الكتاب';
}
