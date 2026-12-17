// Grammar, practice, reading, writing, exams.
import { $, $$, esc, hl, no, nl2br, pct, html, GET, POST, toast, modal, errorBox, status, playBtn, renderExercises, explainAgain, getPref, setPref , speak, go, ask} from './core.js';
import { refreshDash, onLeave, sentencesHTML, textToolbar, wireToggleAr, translationHTML } from './app.js';

const LV = (l) => `<span class="level-pill">${esc(l || '')}</span>`;
const STATUS_B = (s, score) => s === 'completed' ? `<span class="badge ok">✅ ${pct(score)}</span>` : s ? `<span class="badge primary">⏳ ${pct(score)}</span>` : '';

// ================================================================ GRAMMAR
export async function grammarList(view) {
  const { topics } = await GET('/grammar');
  const levels = [...new Set(topics.map((t) => t.level))];
  html(view, `<section class="card"><h1>📘 القواعد</h1><p class="muted">كل موضوع: شرح بالعربية، رسم توضيحي، أمثلة مسموعة، أخطاء شائعة عند العرب، وتمارين مع تصحيح. الرقم بجانب الموضوع = صفحات الكتاب.</p>
    <div class="row"><input id="gq" placeholder="ابحث… (مثلاً: V2، الصفات، المبني للمجهول)" style="flex:1"><select id="gl"><option value="">كل المستويات</option>${levels.map((l) => `<option>${l}</option>`).join('')}</select></div></section>
    <div class="grid" id="glist" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))"></div>`);
  const draw = () => {
    const q = $('#gq').value.trim().toLowerCase(), l = $('#gl').value;
    html($('#glist'), topics.filter((t) => (!l || t.level === l) && (!q || (t.title + ' ' + t.title_ar + ' ' + t.id).toLowerCase().includes(q))).map((t) => `
      <a class="card link" href="#/grammar/${esc(t.id)}"><div class="row">${LV(t.level)}<span class="spacer"></span>${STATUS_B(t.status, t.score)}</div>
      <h3>${esc(t.title_ar)}</h3><div class="no muted">${esc(t.title)}</div>
      <div class="small muted">الفصل ${esc(t.chapter ?? '–')}${t.bookPages ? ' · ص ' + esc(t.bookPages) : ''}</div>
      ${t.mastery != null ? `<div class="progress" title="إتقانك"><i style="width:${t.mastery}%"></i></div>` : ''}</a>`).join('') || '<div class="empty">لا نتائج</div>');
  };
  $('#gq').oninput = draw; $('#gl').onchange = draw; draw();
  return '📘 القواعد';
}

export function diagramHTML(dg) {
  if (!dg) return '';
  const cap = dg.caption_ar ? `<div class="cap">${esc(dg.caption_ar)}</div>` : '';
  if (dg.type === 'table' || dg.type === 'slots') {
    const v2 = dg.type === 'slots';
    return `<div class="diagram table-wrap"><table class="t ${v2 ? 'slots' : ''}" dir="ltr"><thead><tr>${dg.headers.map((h, i) => `<th class="${v2 && i === 1 ? 'v2' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${dg.rows.map((r) => `<tr>${r.map((c, i) => `<td class="${v2 && i === 1 ? 'v2' : ''} ${i || v2 ? 'no' : ''}" lang="nb">${hl(c)}</td>`).join('')}${v2 ? `<td>${playBtn(r.filter(Boolean).join(' ').replace(/ \./, '.'))}</td>` : ''}</tr>`).join('')}</tbody></table>${cap}</div>`;
  }
  if (dg.type === 'timeline') {
    return `<div class="diagram"><div class="timeline"><div class="axis"></div>
      ${dg.points.filter((p) => p.range).map((p) => `<div class="range" style="left:${p.range[0]}%;width:${p.range[1] - p.range[0]}%"></div>`).join('')}
      ${dg.points.map((p) => `<div class="pt" style="left:${p.pos}%"><div class="lbl" lang="nb">${esc(p.label)}</div><div class="dot"></div><div class="sub">${esc(p.sub || '')}</div></div>`).join('')}
    </div><div class="row small muted" dir="ltr" style="justify-content:space-between"><span>⟵ fortid (الماضي)</span><span>(المستقبل) framtid ⟶</span></div>${cap}</div>`;
  }
  if (dg.type === 'transform') {
    return `<div class="diagram">${dg.rows.map(([a, b]) => `<div class="transform-row"><span class="from">${hl(a)}</span><span class="arrow">➜</span><span class="to">${hl(b)}</span>${playBtn(b)}</div>`).join('')}${cap}</div>`;
  }
  if (dg.type === 'prepositions') {
    // a box and a ball: the ball's position shows the preposition's meaning
    const ball = { in: [50, 62], on: [50, 25], under: [50, 98], over: [50, 8], front: [50, 70], behind: [62, 44], beside: [92, 62], between: [50, 62] };
    const svg = (pos) => {
      const [x, y] = ball[pos] || [50, 50];
      const box = pos === 'between' ? '<rect x="10" y="45" width="22" height="34" rx="3" class="bx"/><rect x="68" y="45" width="22" height="34" rx="3" class="bx"/>' : '<rect x="28" y="40" width="44" height="44" rx="4" class="bx"/>';
      const front = pos === 'front', behind = pos === 'behind';
      return `<svg viewBox="0 0 100 110" width="110" height="110" aria-hidden="true"><style>.bx{fill:var(--surface-2);stroke:var(--primary);stroke-width:2}</style>
        ${behind ? `<circle cx="${x}" cy="${y}" r="9" fill="var(--accent)" opacity=".55"/>` : ''}${box}
        ${!behind ? `<circle cx="${x}" cy="${y}" r="${front ? 11 : 8}" fill="var(--accent)"/>` : ''}${pos === 'in' ? '<rect x="28" y="40" width="44" height="44" rx="4" fill="none" stroke="var(--primary)" stroke-width="2" stroke-dasharray="3 2"/>' : ''}</svg>`;
    };
    return `<div class="diagram prep-grid">${dg.items.map((it) => `<figure>${svg(it.pos)}<figcaption><b lang="nb">${esc(it.prep)}</b>${esc(it.ar)} ${playBtn(it.prep)}</figcaption></figure>`).join('')}</div>${cap}`;
  }
  return '';
}

export async function grammarTopic(view, id) {
  const { topic: t, scores } = await GET('/grammar/' + encodeURIComponent(id));
  html(view, `<section class="card"><div class="row small muted"><a href="#/grammar">📘 القواعد</a><span>›</span>${LV(t.level)}${t.bookPages ? `<span>📄 الكتاب ص ${esc(t.bookPages)}</span>` : ''}</div>
      <h1>${esc(t.title_ar)}</h1><div class="no muted">${esc(t.title)}</div><p>${nl2br(t.intro_ar)}</p>
      <div class="row"><a class="btn small" href="#/practice/${esc(t.tag)}">🛠️ تمارين إضافية في هذا الموضوع</a></div></section>
    ${t.sections.map((s, i) => `<section class="card"><h2>${i + 1}. <span class="no">${esc(s.title)}</span></h2>
      <p>${nl2br(s.explain_ar)}</p>
      ${diagramHTML(s.diagram)}
      ${(s.examples || []).map((x) => `<div class="example"><div class="row"><span class="no" lang="nb">${hl(x.no)}</span>${playBtn(x.no)}</div><div class="muted small">${esc(x.ar)}</div></div>`).join('')}
      <div class="row" style="margin-top:.6rem"><button class="btn small alt" data-s="${i}">🔁 لم أفهم – اشرح بطريقة أخرى</button></div><div class="alt-slot"></div>
    </section>`).join('')}
    ${t.common_errors?.length ? `<section class="card"><h2>⚠️ أخطاء شائعة عند المتحدثين بالعربية</h2>${t.common_errors.map((e) => `<div class="correction"><div class="err-pair"><span class="wrong no">${esc(e.wrong)}</span><span class="right no">${esc(e.right)} ${playBtn(e.right)}</span></div><div class="small">${esc(e.why_ar)}</div></div>`).join('')}</section>` : ''}
    <section class="card"><h2>✏️ تمارين</h2><div id="gex"></div></section>`);
  $$('.alt', view).forEach((b) => (b.onclick = () => {
    const sec = t.sections[b.dataset.s]; const slot = $('.alt-slot', b.closest('section'));
    if (sec.alt_ar && !slot.innerHTML) { html(slot, `<div class="alert">💡 ${nl2br(sec.alt_ar)}<div class="row" style="margin-top:.5rem"><button class="btn small ai">🧑‍🏫 ما زلت لا أفهم – شرح مخصص من المعلم</button></div></div>`); $('.ai', slot).onclick = () => explainAgain(t.id, Number(b.dataset.s)); }
    else explainAgain(t.id, Number(b.dataset.s));
  }));
  renderExercises($('#gex'), t.exercises, { kind: 'grammar', ref: t.id, previous: scores, onResult: (r) => { if (r.progress?.justCompleted) { toast('🎉 أتقنت هذا الموضوع!'); refreshDash(); } } });
  return `📘 ${esc(t.title_ar)}`;
}

// ================================================================ PRACTICE (remedial)
export async function practice(view, tag, query) {
  html(view, '<div class="loading">أجهّز لك تمارين مخصصة…</div>');
  const d = await GET(`/practice/${encodeURIComponent(tag)}${query?.get('ai') ? '?ai=1' : ''}`);
  html(view, `<section class="card"><h1>🛠️ تدريب: ${esc(d.label_ar)}</h1><div class="no muted">${esc(d.label_no)}</div>
    ${d.info ? `<div class="row small"><span>إتقانك: <b>${d.info.mastery}%</b></span><span>أخطاء مفتوحة: <b>${d.info.openMistakes}</b></span>${d.info.required ? '<span class="badge bad">إلزامي – أخطاء متكررة</span>' : ''}</div>` : ''}
    <p class="small">حلّ هذه التمارين. كل إجابة صحيحة ترفع إتقانك، وعندما يصبح ≥ 60% تختفي من قائمة نقاط الضعف.</p>
    <div class="row">${d.grammar ? `<a class="btn small" href="#/grammar/${esc(d.grammar)}">📘 راجع الشرح أولاً</a>` : ''}
    ${d.aiAvailable ? `<a class="btn small primary" href="#/practice/${esc(tag)}?ai=1&t=${Date.now()}">✨ تمارين جديدة مولّدة لأخطائي</a>` : '<span class="small muted">(اسمح للصفحة باستعمال Claude لتوليد تمارين جديدة تستهدف أخطاءك بالضبط)</span>'}</div></section>
    ${d.mistakes.length ? `<details class="card"><summary>أخطاؤك الأخيرة في هذا الموضوع (${d.mistakes.length})</summary>${d.mistakes.map((m) => `<div class="correction small"><div>${esc(m.prompt)}</div><div class="err-pair"><span class="wrong no">${esc(m.user_answer)}</span><span class="right no">${esc(m.correct_answer)}</span></div><div class="muted">${esc(m.explanation_ar || '')}</div></div>`).join('')}</details>` : ''}
    <section class="card">${d.generated ? '<div class="badge primary">✨ يتضمن تمارين جديدة</div>' : ''}<div id="pex"></div>
      <div class="row" style="margin-top:1rem"><a class="btn" href="#/practice/${esc(tag)}?t=${Date.now()}">🔄 مجموعة أخرى</a></div></section>`);
  if (!d.exercises.length) html($('#pex'), '<div class="empty">لا توجد تمارين إضافية لهذا الموضوع في البنك. اسمح للصفحة باستعمال Claude لتوليد تمارين جديدة.</div>');
  else renderExercises($('#pex'), d.exercises, { kind: 'practice', ref: tag, onResult: (r) => { if (r.score >= 0.99) refreshDash(); } });
  return `🛠️ ${esc(d.label_ar)}`;
}

// ================================================================ READING
export async function readingList(view) {
  const { texts } = await GET('/reading');
  html(view, `<section class="card"><h1>📖 القراءة</h1><p class="muted">نصوص من B1 إلى B2 بالترتيب. لكل نص: ترجمة جملة بجملة، صوت، مفردات، وأسئلة (اختيار، صح/خطأ، فهم الفكرة الرئيسية والتفاصيل، إجابة مكتوبة) تُصحّح بالعربية.</p></section>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">${texts.map((t) => `<a class="card link" href="#/reading/${esc(t.id)}">
      <div class="row">${LV(t.level)}<span class="spacer"></span>${STATUS_B(t.status, t.score)}</div>
      <h3>${esc(t.emoji || '📄')} <span class="no">${esc(t.title)}</span></h3><div class="muted">${esc(t.title_ar)}</div><div class="small muted">${esc(t.topic_ar || '')} · ${t.words} كلمة</div></a>`).join('')}</div>
    <section class="card"><h2>🌐 ترجم وافهم أي نص نرويجي</h2><p class="small muted">الصق نصاً (من الكتاب، رسالة، خبر…) وسأترجمه جملة بجملة مع المفردات والتعابير.</p>
      <textarea id="free" class="no" dir="ltr" rows="5" lang="nb" placeholder="Lim inn en norsk tekst her…"></textarea>
      <div class="row"><button class="btn primary" id="tr">ترجم واشرح</button><button class="btn" id="say">🔊 استمع</button></div><div id="trout"></div></section>`);
  $('#say').onclick = (e) => { const t = $('#free').value.trim(); if (t) speak(t, { btn: e.target }); };
  $('#tr').onclick = async (e) => {
    const t = $('#free').value.trim(); if (!t) return toast('الصق نصاً أولاً');
    e.target.disabled = true; html($('#trout'), '<div class="loading">أترجم…</div>');
    try { html($('#trout'), translationHTML(await POST('/translate', { text: t.slice(0, 8000), purpose: 'free' }))); }
    catch (err) { html($('#trout'), errorBox(err.status === 503 ? 'ترجمة النصوص الحرة تحتاج السماح للصفحة باستعمال Claude. يمكنك البحث عن الكلمات في القاموس.' : err)); }
    e.target.disabled = false;
  };
  return '📖 القراءة';
}

export async function readingText(view, id) {
  const { text: t, scores } = await GET('/reading/' + encodeURIComponent(id));
  html(view, `<section class="card"><div class="row small muted"><a href="#/reading">📖 القراءة</a><span>›</span>${LV(t.level)}<span>${esc(t.topic_ar || '')}</span></div>
    <h1>${esc(t.emoji || '')} <span class="no">${esc(t.title)}</span></h1><div class="muted">${esc(t.title_ar)}</div></section>
    <div class="tabs"><button class="active" data-m="read">١) اقرأ</button><button data-m="vocab">٢) المفردات</button><button data-m="q">٣) الأسئلة (${t.questions.length})</button></div>
    <section class="card" id="rm-read"><p class="small muted">نصيحة: اقرأ أولاً بدون ترجمة (أطفئ الترجمة)، ثم استمع، ثم تحقق من الجمل الصعبة.</p>${textToolbar(t.text)}<div class="sents">${sentencesHTML(t.sentences)}</div></section>
    <section class="card" id="rm-vocab" hidden>${t.vocab?.length ? `<table class="t">${t.vocab.map((v) => `<tr><td class="no">${esc(v.no)} ${playBtn(v.no)}</td><td>${esc(v.ar)}</td><td><button class="btn small" data-card="${esc(v.no)}" data-ar="${esc(v.ar)}">➕ بطاقة</button></td></tr>`).join('')}</table>` : 'لا مفردات'}</section>
    <section class="card" id="rm-q" hidden><div id="rq"></div></section>`);
  wireToggleAr($('#rm-read'));
  $('.tabs', view).onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; $$('.tabs button', view).forEach((x) => x.classList.toggle('active', x === b)); ['read', 'vocab', 'q'].forEach((m) => ($('#rm-' + m).hidden = m !== b.dataset.m)); };
  $$('[data-card]', view).forEach((b) => (b.onclick = async () => { await POST('/cards', { word: b.dataset.card, data: { ar: b.dataset.ar } }); b.textContent = '✅'; b.disabled = true; }));
  renderExercises($('#rq'), t.questions, { kind: 'reading', ref: t.id, previous: scores, onResult: (r) => { if (r.progress?.justCompleted) { toast('🎉 أنهيت هذا النص!'); refreshDash(); } } });
  return `📖 ${esc(t.title)}`;
}

// ================================================================ WRITING
export async function writingList(view) {
  const { tasks, history } = await GET('/writing');
  const byTask = (id) => history.filter((h) => h.task_id === id);
  html(view, `<section class="card"><h1>✍️ الكتابة</h1><p class="muted">اكتب، ثم يصحّح المعلم كل خطأ: الأصل ← التصحيح، الترجمة، القاعدة، سبب الخطأ، درجات لكل معيار، تقدير المستوى، ونسخة محسّنة بمستوى B2.</p></section>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${tasks.map((t) => { const h = byTask(t.id); return `<a class="card link" href="#/writing/task/${esc(t.id)}">
      <div class="row">${LV(t.level)}<span class="badge">${esc(t.type_ar)}</span><span class="spacer"></span>${h.length ? `<span class="badge ok">${h.length}× ${h[0].score != null ? '· ' + h[0].score + '/100' : ''}</span>` : ''}</div>
      <h3>${esc(t.emoji || '✍️')} ${esc(t.title_ar)}</h3><div class="no muted small">${esc(t.title)}</div><div class="small muted">⏱️ ${t.minutes} د · ${t.minWords}–${t.maxWords} كلمة</div></a>`; }).join('')}</div>
    <section class="card"><h2>📜 نصوصي السابقة</h2>${history.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>التاريخ</th><th>المهمة</th><th>الدرجة</th><th>المستوى</th><th></th></tr></thead><tbody>${history.map((h) => `<tr><td>${esc(h.created_at.slice(0, 16))}</td><td>${esc(tasks.find((t) => t.id === h.task_id)?.title_ar || h.task_id)}</td><td>${h.score ?? '–'}</td><td>${esc(h.cefr || '–')}</td><td><a href="#/writing/result/${h.id}">عرض التصحيح</a>${h.source === 'exam' ? ' <span class="badge">امتحان</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">لم تكتب شيئاً بعد.</p>'}</section>`);
  return '✍️ الكتابة';
}

const words = (s) => (s.trim().match(/\S+/g) || []).length;
export function taskBrief(t) {
  return `<h2>${esc(t.emoji || '✍️')} ${esc(t.title_ar)}</h2><div class="row">${LV(t.level)}<span class="badge">${esc(t.type_ar || '')}</span><span class="small muted">${t.minWords}–${t.maxWords} كلمة · ${t.minutes} دقيقة</span></div>
    <div class="example"><div class="no" lang="nb">${nl2br(t.prompt)}</div>${(t.points || []).length ? `<ul class="no" lang="nb">${t.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div>
    <details><summary>الترجمة العربية للمهمة</summary><p>${nl2br(t.prompt_ar)}</p><ul>${(t.points_ar || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></details>`;
}
export async function writingEditor(view, id) {
  const { tasks } = await GET('/writing');
  const t = tasks.find((x) => x.id === id); if (!t) throw new Error('المهمة غير موجودة');
  const key = 'nl_draft_' + id;
  html(view, `<section class="card">${taskBrief(t)}
    <div class="grid grid-2">
      <details><summary>🧱 البنية المقترحة</summary><ol>${(t.structure_ar || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>
      <details><summary>💡 نصائح</summary><ul>${(t.tips_ar || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details></div>
    ${t.useful?.length ? `<details><summary>🧰 عبارات مفيدة (اضغط لإدراجها)</summary><div class="chips">${t.useful.map((u) => `<button class="chip ins" data-t="${esc(u.no)}" title="${esc(u.ar)}">${esc(u.no)}</button>`).join('')}</div></details>` : ''}</section>
  <section class="card"><div class="row"><b>نصك</b><span class="spacer"></span><label class="small row"><input type="checkbox" id="usetimer"> مؤقّت (${t.minutes} د)</label><span class="timer" id="timer" hidden></span></div>
    <textarea id="txt" class="no" dir="ltr" lang="nb" rows="14" spellcheck="false" placeholder="Skriv teksten din her…"></textarea>
    <div class="editor-meta"><span id="wc"></span><span id="saved"></span></div>
    <div class="row" style="margin-top:.6rem"><button class="btn primary" id="send">📝 صحّح نصي</button><button class="btn" id="hear">🔊 استمع لنصك</button>
    <details style="flex-basis:100%"><summary>👀 عرض نموذج إجابة (بعد المحاولة!)</summary><div class="example"><div class="no" lang="nb">${nl2br(t.model)}</div>${playBtn(t.model, '🔊')}<p class="muted small">${nl2br(t.model_ar)}</p></div></details></div></section>`);
  const ta = $('#txt'); ta.value = (() => { try { return localStorage.getItem(key) || ''; } catch { return ''; } })();
  const upd = () => { const n = words(ta.value); $('#wc').innerHTML = `${n} كلمة <span class="${n < t.minWords ? 'badge warn' : n > t.maxWords ? 'badge bad' : 'badge ok'}">${n < t.minWords ? 'أقل من المطلوب' : n > t.maxWords ? 'أكثر من المطلوب' : 'طول مناسب'}</span>`; };
  let saveT; ta.oninput = () => { upd(); clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(key, ta.value); } catch { /* */ } const sv = $('#saved'); if (sv) sv.textContent = '💾 حُفظت المسودة'; }, 600); }; upd();
  $$('.ins', view).forEach((b) => (b.onclick = () => { const p = ta.selectionStart; ta.value = ta.value.slice(0, p) + b.dataset.t + ' ' + ta.value.slice(p); ta.focus(); ta.oninput(); }));
  $('#hear').onclick = (e) => ta.value.trim() && speak(ta.value, { btn: e.target });
  let timerI;
  $('#usetimer').onchange = (e) => {
    clearInterval(timerI); $('#timer').hidden = !e.target.checked; if (!e.target.checked) return;
    const end = Date.now() + t.minutes * 60e3;
    const tick = () => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); $('#timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('#timer').classList.toggle('low', s < 300); if (!s) { clearInterval(timerI); toast('⏰ انتهى الوقت! أرسل نصك للتصحيح.', 5000); } };
    tick(); timerI = setInterval(tick, 1000);
  };
  onLeave(() => { clearInterval(timerI); clearTimeout(saveT); });
  $('#send').onclick = async (e) => {
    if (words(ta.value) < 5) return toast('اكتب 5 كلمات على الأقل');
    e.target.disabled = true; e.target.textContent = '⏳ المعلم يصحّح… (قد يستغرق دقيقة)';
    try {
      const r = await POST(`/writing/${encodeURIComponent(id)}/submit`, { text: ta.value });
      try { localStorage.removeItem(key); } catch { /* */ } clearInterval(timerI); refreshDash();
      go('#/writing/result/' + r.id);
    } catch (err) { toast(err.message); e.target.disabled = false; e.target.textContent = '📝 صحّح نصي'; }
  };
  return `✍️ ${esc(t.title_ar)}`;
}

const CRIT = { task: 'إنجاز المهمة', vocabulary: 'المفردات', grammar: 'القواعد', structure: 'البنية والفقرات', coherence: 'الترابط وأدوات الربط' };
export function feedbackHTML(text, fb) {
  if (!fb) return '';
  if (fb.source === 'basic') {
    return `<div class="alert warn">ℹ️ هذا <b>فحص أساسي آلي</b> (بدون ذكاء اصطناعي): يكتشف أخطاء شائعة محددة فقط، ولا يعطي درجة أو مستوى. ${fb.aiError ? `(سبب: ${esc(fb.aiError)})` : 'للتصحيح الكامل لكل خطأ مع الدرجات ونسخة B2، اسمح للصفحة باستعمال Claude (يُطلب ذلك مرة واحدة).'}</div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr))">
        <div class="stat card"><b>${fb.wordCount}</b><span>كلمة ${fb.wordTarget ? `(المطلوب ${fb.wordTarget[0]}–${fb.wordTarget[1]})` : ''}</span></div>
        <div class="stat card"><b>${fb.sentenceCount}</b><span>جملة</span></div>
        <div class="stat card"><b>${fb.connectors?.length || 0}</b><span>أدوات ربط</span></div></div>
      ${fb.connectors?.length ? `<p>أدوات الربط التي استعملتها: ${fb.connectors.map((c) => `<span class="badge ok no">${esc(c)}</span>`).join(' ')}</p>` : '<p class="alert bad">لم تستعمل أدوات ربط (derfor, fordi, men, likevel, dessuten…). هذا ضروري في B1–B2.</p>'}
      <h3>⚠️ مشاكل محتملة (${fb.issues.length})</h3>${fb.issues.map((c) => `<div class="correction"><div class="err-pair"><span class="wrong no">${esc(c.original)}</span></div><div><b>${esc(c.rule)}</b></div><div class="small">${esc(c.explanation_ar)}</div></div>`).join('') || '<p class="muted">لم يكتشف الفحص الأساسي مشاكل شائعة.</p>'}
      ${fb.model ? `<h3>📄 نموذج إجابة للمقارنة</h3><div class="example"><div class="no" lang="nb">${nl2br(fb.model)}</div>${playBtn(fb.model)}<p class="small muted">${nl2br(fb.model_ar || '')}</p></div>` : ''}`;
  }
  let marked = esc(text);
  for (const c of fb.corrections || []) { if (c.original && c.original.length > 1) marked = marked.replace(esc(c.original), `<mark class="hl" style="background:var(--bad-soft)" title="${esc(c.corrected)}">${esc(c.original)}</mark>`); }
  return `<div class="grid grid-2">
    <section><div class="row"><div class="stat card" style="flex:1"><b>${fb.score}/100</b><span>الدرجة</span></div><div class="stat card" style="flex:1"><b>${esc(fb.cefr)}</b><span>المستوى التقديري</span></div></div>
      ${Object.entries(fb.criteria || {}).map(([k, v]) => `<div class="crit"><span>${CRIT[k] || k}</span><div class="progress"><i style="width:${v * 10}%"></i></div><b>${v}/10</b></div>${fb.criteria_comments_ar?.[k] ? `<div class="small muted" style="margin:-.2rem 0 .5rem">${esc(fb.criteria_comments_ar[k])}</div>` : ''}`).join('')}</section>
    <section><p>${nl2br(fb.summary_ar)}</p>
      ${fb.strengths_ar?.length ? `<h4>👍 نقاط القوة</h4><ul>${fb.strengths_ar.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      ${fb.improve_ar?.length ? `<h4>🎯 ما تحتاج تحسينه</h4><ul>${fb.improve_ar.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}</section></div>
    <h3>📝 نصك مع تحديد الأخطاء</h3><div class="example no" dir="ltr" lang="nb" style="white-space:pre-wrap">${marked}</div>
    <h3>🔍 كل الأخطاء (${fb.corrections?.length || 0})</h3>
    ${(fb.corrections || []).map((c, i) => `<div class="correction"><div class="row small muted"><span>${i + 1}</span><span class="badge">${esc(c.rule)}</span>${c.tag ? `<a class="small" href="#/practice/${esc(c.tag)}">تمارين ←</a>` : ''}</div>
      <div class="err-pair"><span class="wrong no">${esc(c.original)}</span><span class="right no">${esc(c.corrected)} ${playBtn(c.corrected)}</span></div>
      <div class="small muted">${esc(c.corrected_ar)}</div><div>💡 ${esc(c.explanation_ar)}</div>${c.cause_ar ? `<div class="small">🧭 <b>لماذا وقعت في هذا الخطأ؟</b> ${esc(c.cause_ar)}</div>` : ''}</div>`).join('')}
    <h3>✅ نصك بعد التصحيح</h3><div class="example"><div class="no" lang="nb" style="white-space:pre-wrap">${esc(fb.corrected_text)}</div>${playBtn(fb.corrected_text, '🔊')}</div>
    <h3>🚀 نسخة محسّنة بمستوى B2</h3><div class="example"><div class="no" lang="nb" style="white-space:pre-wrap">${esc(fb.b2_version)}</div>${playBtn(fb.b2_version, '🔊')}<details><summary>الترجمة</summary><p>${nl2br(fb.b2_version_ar)}</p></details></div>
    ${fb.b2_notes_ar?.length ? `<h4>لماذا هذه النسخة أفضل؟</h4><ul>${fb.b2_notes_ar.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}`;
}
export async function writingResult(view, wid) {
  const w = await GET('/writings/' + wid);
  html(view, `<section class="card"><div class="row small muted"><a href="#/writing">✍️ الكتابة</a><span>›</span><span>${esc(w.created_at)}</span></div>
    <h1>📝 تصحيح: ${esc(w.task?.title_ar || w.task_id)}</h1>${feedbackHTML(w.text, w.feedback)}
    <div class="row" style="margin-top:1rem">${w.task && !w.task.examOnly ? `<a class="btn primary" href="#/writing/task/${esc(w.task_id)}">✍️ اكتب النص مرة أخرى</a>` : ''}<a class="btn" href="#/mistakes">⚠️ قائمة أخطائي</a></div></section>`);
  return '📝 تصحيح الكتابة';
}

// ================================================================ EXAMS
export async function examList(view) {
  const d = await GET('/exams');
  const st = await status();
  html(view, `<section class="card"><h1>⏱️ امتحانات تجريبية</h1><div class="alert warn small">${esc(d.disclaimer_ar)}</div>
    ${!st.ai?.available ? '<div class="alert small">ℹ️ أجزاء الكتابة والأسئلة المفتوحة تحتاج Claude لتُقيَّم بدرجة. بدونه تُصحَّح أسئلة القراءة المغلقة فقط.</div>' : ''}</section>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${d.exams.map((e) => {
      const last = d.sessions.find((s) => s.exam_id === e.id && s.result);
      const open = d.sessions.find((s) => s.exam_id === e.id && !s.finished_at);
      return `<div class="card"><div class="row">${LV(e.level)}<span class="badge">${esc(e.type)}</span><span class="spacer"></span><span class="small">⏱️ ${e.minutes} د</span></div>
        <h3>${esc(e.title_ar)}</h3><div class="no small muted">${esc(e.title)}</div><p class="small">${esc(e.description_ar)}</p>
        ${last ? `<p class="small">آخر نتيجة: <span class="badge ${last.result.passed ? 'ok' : 'bad'}">${last.result.pct}% · ${esc(last.result.level)}</span> <a href="#/exam/${last.id}">التقرير</a></p>` : ''}
        <div class="row">${open ? `<a class="btn" href="#/exam/${open.id}">↩️ تابع الجلسة المفتوحة</a>` : ''}<button class="btn primary" data-start="${esc(e.id)}" data-min="${e.minutes}">▶️ ابدأ الامتحان</button></div></div>`;
    }).join('')}</div>`);
  $$('[data-start]', view).forEach((b) => (b.onclick = async () => {
    if (!(await ask(`سيبدأ المؤقت (${b.dataset.min} دقيقة) فوراً. هل أنت مستعد؟`, 'ابدأ'))) return;
    const r = await POST(`/exams/${b.dataset.start}/start`); go('#/exam/' + r.sessionId);
  }));
  return '⏱️ الامتحانات';
}

function restore(root, answers) {
  $$('.ex', root).forEach((box) => {
    const v = answers[box.dataset.id]; if (v == null) return;
    const opt = $$('.opt', box).find((o) => o.dataset.v === v); if (opt) opt.classList.add('sel');
    const inp = $('.inp', box); if (inp) inp.value = v;
    if (Array.isArray(v)) $$('select', box).forEach((s, i) => (s.value = v[i] || ''));
  });
}
export async function examSession(view, sid) {
  const { session: s, exam } = await GET('/exams/session/' + sid);
  if (s.finished_at) return examReport(view, s.result, exam);
  const answers = { ...s.answers };
  html(view, `<section class="card" style="position:sticky;top:60px;z-index:5"><div class="row"><b>${esc(exam.title_ar)}</b><span class="spacer"></span><span class="small muted" id="autosave"></span><span class="timer" id="timer"></span><button class="btn primary" id="finish">✅ إنهاء وتسليم</button></div></section>
    <div class="alert small">لا تُعرض الإجابات الصحيحة قبل التسليم. إجاباتك تُحفظ تلقائياً؛ يمكنك إغلاق الصفحة والعودة.</div>
    ${exam.parts.map((p, i) => p.reading ? `<section class="card"><h2>الجزء ${i + 1}: قراءة – <span class="no">${esc(p.text.title)}</span></h2>
      <div class="example no" dir="ltr" lang="nb" style="white-space:pre-wrap;line-height:1.9">${esc(p.text.text)}</div><div class="exq" data-p="${i}"></div></section>`
      : `<section class="card">${taskBrief(p.task).replace('<h2>', `<h2>الجزء ${i + 1}: كتابة – `)}
      <textarea class="no wtxt" data-key="writing:${esc(p.writing)}" dir="ltr" lang="nb" rows="12" spellcheck="false"></textarea><div class="editor-meta"><span class="wc"></span></div></section>`).join('')}`);
  exam.parts.forEach((p, i) => {
    if (!p.reading) return;
    const el = $(`.exq[data-p="${i}"]`);
    const { answers: a } = renderExercises(el, p.text.questions, { mode: 'collect' });
    Object.assign(a, Object.fromEntries(p.text.questions.map((q) => [q.id, answers[q.id]]).filter(([, v]) => v != null)));
    restore(el, answers);
    const sync = () => setTimeout(() => { Object.assign(answers, Object.fromEntries(Object.entries(a).filter(([, v]) => v != null))); dirty = true; });
    el.addEventListener('click', sync); el.addEventListener('input', sync); el.addEventListener('change', sync);
  });
  $$('.wtxt', view).forEach((ta) => { ta.value = answers[ta.dataset.key] || ''; const wc = () => ($('.wc', ta.parentElement).textContent = words(ta.value) + ' كلمة'); wc(); ta.oninput = () => { answers[ta.dataset.key] = ta.value; dirty = true; wc(); }; });
  let dirty = false, finishing = false;
  const save = async () => { if (!dirty) return; dirty = false; try { await POST(`/exams/session/${sid}/save`, { answers }); const as = $('#autosave'); if (as) as.textContent = '💾 ' + new Date().toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' }); } catch { dirty = true; } };
  const saveI = setInterval(save, 15000);
  const deadline = new Date(s.deadline).getTime();
  const finish = async (auto) => {
    if (finishing) return; finishing = true; clearInterval(saveI); clearInterval(tI);
    html(view, `<div class="card loading">${auto ? '⏰ انتهى الوقت. ' : ''}جارٍ التصحيح… (الكتابة قد تستغرق دقيقة)</div>`);
    try { const r = await POST(`/exams/session/${sid}/finish`, { answers }); refreshDash(); examReport(view, r, exam); }
    catch (e) { html(view, errorBox(e)); }
  };
  const tick = () => { if (!$('#timer')) return; const left = Math.round((deadline - Date.now()) / 1000); const t = Math.max(0, left); $('#timer').textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; $('#timer').classList.toggle('low', t < 300); if (left <= 0) finish(true); };
  const tI = setInterval(tick, 1000); tick();
  $('#finish').onclick = async () => { if (await ask('هل تريد تسليم الامتحان الآن؟', 'سلّم')) finish(false); };
  const beforeUnload = () => { if (dirty) POST(`/exams/session/${sid}/save`, { answers }).catch(() => {}); };
  window.addEventListener('beforeunload', beforeUnload);
  onLeave(() => { clearInterval(saveI); clearInterval(tI); window.removeEventListener('beforeunload', beforeUnload); if (!finishing) { dirty = true; save(); } });
  return `⏱️ ${esc(exam.title_ar)}`;
}

function examReport(view, r, exam) {
  html(view, `<section class="card"><h1>📊 نتيجة: ${esc(exam.title_ar)}</h1>
    <div class="row"><div class="stat card" style="flex:1"><b>${r.pct}%</b><span>النتيجة</span></div><div class="stat card" style="flex:1"><b>${esc(r.level)}</b><span>المستوى التقديري</span></div><div class="stat card" style="flex:1"><b>${r.passed ? '✅' : '❌'}</b><span>${r.passed ? 'ناجح (≥70%)' : 'لم تصل إلى 70%'}</span></div></div>
    ${r.late ? '<div class="alert warn small">سُلّم بعد انتهاء الوقت.</div>' : ''}
    <p class="small muted">تقدير تدريبي فقط وليس نتيجة رسمية.</p></section>
    ${r.parts.map((p) => p.type === 'reading' ? `<section class="card"><h2>📖 <span class="no">${esc(p.title)}</span>: ${Math.round(p.score * 10) / 10}/${p.max}</h2>
      ${p.items.map((it) => `<div class="correction small"><div class="no">${esc(it.q)}</div><div class="err-pair"><span class="${it.score >= 0.6 ? 'right' : 'wrong'} no">${esc(Array.isArray(it.answer) ? it.answer.join(' / ') : it.answer || '—')}</span>${it.score < 0.99 ? `<span class="right no">${esc(Array.isArray(it.correct_answer) ? it.correct_answer.join(' / ') : it.correct_answer)}</span>` : ''}</div><div>💡 ${esc(it.explain_ar || '')}</div></div>`).join('')}</section>`
      : `<section class="card"><h2>✍️ <span class="no">${esc(p.task)}</span></h2><p>${p.words} كلمة · ${p.score != null ? `الدرجة ${Math.round(p.score * 100)}/100 · ${esc(p.cefr || '')}` : p.writingId ? 'فحص أساسي فقط (بدون درجة)' : 'لم تكتب نصاً كافياً'}</p>
      ${p.writingId ? `<a class="btn primary" href="#/writing/result/${p.writingId}">📝 التصحيح الكامل للنص</a>` : ''}</section>`).join('')}
    <a class="btn" href="#/exams">↩️ الامتحانات</a> <a class="btn" href="#/mistakes">⚠️ أخطائي</a>`);
}
