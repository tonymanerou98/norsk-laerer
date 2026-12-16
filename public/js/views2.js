// Flashcards, dictionary, pronunciation lab, mistakes, teacher chat, book library, settings.
import { $, $$, esc, hl, no, nl2br, pct, html, GET, POST, DEL, api, toast, modal, errorBox, status, speak, playBtn, syll, markHard, hydratePictures, renderExercises, canRecognize, getPref, setPref } from './core.js';
import { refreshDash, onLeave, speakingPractice, translationHTML } from './app.js';

// ================================================================ FLASHCARDS (SM-2)
export async function cards(view) {
  const d = await GET('/cards');
  let queue = [...d.due];
  html(view, `<section class="card"><h1>🃏 البطاقات</h1><p class="muted small">مراجعة متباعدة (SM-2): الكلمة التي تعرفها جيداً تعود بعد أيام أو أسابيع، والتي تنساها تعود قريباً. أضف كلمات من الدروس والقاموس.</p>
    <div class="row"><span class="badge primary">مستحقة اليوم: <b id="ndue">${queue.length}</b></span><span class="badge">المجموع: ${d.cards.length}</span><span class="spacer"></span>
    <label class="small row">الوجه الأمامي: <select id="dir"><option value="no">النرويجية ← العربية</option><option value="ar" ${getPref('cardDir') === 'ar' ? 'selected' : ''}>العربية ← النرويجية</option></select></label></div></section>
    <div id="review"></div>
    <section class="card"><h2>كل البطاقات</h2><input id="cq" placeholder="ابحث…"><div class="table-wrap"><table class="t" id="clist"></table></div></section>`);
  $('#dir').onchange = (e) => { setPref('cardDir', e.target.value); next(); };
  const next = () => {
    const c = queue[0];
    $('#ndue').textContent = queue.length;
    if (!c) { html($('#review'), `<div class="card empty">🎉 لا توجد بطاقات مستحقة الآن. ${d.cards.length ? 'عد غداً!' : 'أضف كلمات من <a href="#/path">الدروس</a> أو <a href="#/dictionary">القاموس</a>.'}</div>`); return; }
    const v = c.data || {}; const arFront = getPref('cardDir') === 'ar';
    const front = arFront ? `<div class="pic">${esc(v.emoji || '❓')}</div><div class="big">${esc(v.ar || '؟')}</div><div class="small muted">كيف تقولها بالنرويجية؟</div>`
      : `<div class="pic" data-img="${esc(v.img || '')}">${esc(v.emoji || '📝')}</div><div class="big no" lang="nb">${esc(c.word)}</div>${playBtn(c.word)}`;
    const back = `<div class="big no" lang="nb">${esc(c.word)}</div>${playBtn(c.word)}<div style="font-size:1.3rem"><b>${esc(v.ar || '')}</b></div>${v.forms ? `<div class="small muted no" dir="ltr">${esc(v.forms)}</div>` : ''}${v.ex ? `<div class="small"><span class="no">${hl(v.ex)}</span><br><span class="muted">${esc(v.ex_ar || '')}</span></div>` : ''}`;
    html($('#review'), `<div class="flash" id="flash"><div class="inner" tabindex="0" aria-label="اقلب البطاقة"><div class="face">${front}<div class="small muted">اضغط للقلب</div></div><div class="face back">${back}</div></div></div>
      <div class="row" id="grades" style="justify-content:center;margin-top:1rem;visibility:hidden">
        <button class="btn danger" data-q="1">❌ نسيت</button><button class="btn" data-q="3">😓 صعبة</button><button class="btn primary" data-q="4">🙂 جيدة</button><button class="btn ok" data-q="5">😎 سهلة</button></div>`);
    hydratePictures($('#review'));
    if (!arFront) speak(c.word);
    const flip = () => { $('#flash').classList.add('flipped'); $('#grades').style.visibility = 'visible'; if (arFront) speak(c.word); };
    $('#flash .inner').onclick = (e) => { if (!e.target.closest('.play')) flip(); };
    $('#flash .inner').onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } };
    $$('#grades [data-q]').forEach((b) => (b.onclick = async () => {
      const q = Number(b.dataset.q);
      try { const r = await POST(`/cards/${c.id}/review`, { quality: q }); queue.shift(); if (q < 3) queue.push(c); toast(q < 3 ? 'ستعود هذه البطاقة بعد قليل' : `المراجعة القادمة بعد ${r.interval} يوم`); next(); refreshDash(); }
      catch (e) { toast(e.message); }
    }));
  };
  const keys = (e) => { if (e.target.matches('input,textarea,select')) return; const m = { 1: 1, 2: 3, 3: 4, 4: 5 }[e.key]; if (m && $('#grades')?.style.visibility === 'visible') $(`#grades [data-q="${m}"]`)?.click(); };
  document.addEventListener('keydown', keys); onLeave(() => document.removeEventListener('keydown', keys));
  const list = () => {
    const q = $('#cq').value.trim().toLowerCase();
    html($('#clist'), `<thead><tr><th>الكلمة</th><th>المعنى</th><th>المراجعة القادمة</th><th>مرات</th><th></th></tr></thead><tbody>${d.cards.filter((c) => !q || (c.word + ' ' + (c.data.ar || '')).toLowerCase().includes(q)).map((c) => `<tr><td class="no">${esc(c.word)} ${playBtn(c.word)}</td><td>${esc(c.data.ar || '')}</td><td class="small">${esc(String(c.due).slice(0, 10))}</td><td>${c.reps}</td><td><button class="btn small danger" data-del="${c.id}" aria-label="حذف">🗑️</button></td></tr>`).join('')}</tbody>`);
  };
  $('#cq').oninput = list; list();
  $('#clist').onclick = async (e) => { const b = e.target.closest('[data-del]'); if (!b || !confirm('حذف البطاقة؟')) return; await DEL('/cards/' + b.dataset.del); d.cards = d.cards.filter((c) => String(c.id) !== b.dataset.del); queue = queue.filter((c) => String(c.id) !== b.dataset.del); list(); next(); refreshDash(); };
  next();
  return '🃏 البطاقات';
}

// ================================================================ DICTIONARY
export async function dictionary(view) {
  const st = await status();
  html(view, `<section class="card"><h1>🔎 القاموس نرويجي ↔ عربي</h1>
    <div class="row"><input id="dq" placeholder="اكتب كلمة نرويجية أو عربية… (مثلاً: bolig أو سكن)" style="flex:1" autofocus><span class="small muted" id="dtotal"></span></div>
    <p class="small muted">يشمل كل مفردات الدروس والقراءة والقواعد. ${st.ai?.available ? 'إذا لم تجد كلمة، اضغط «اسأل المعلم» لشرحها.' : ''}</p></section>
    <div id="dres" class="grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))"></div><div id="dai"></div>`);
  let t, last = [];
  const run = async () => {
    const q = $('#dq').value.trim();
    const r = await GET('/dictionary?q=' + encodeURIComponent(q));
    last = r.results;
    $('#dtotal').textContent = q ? `${r.total} نتيجة` : `${r.total} كلمة في القاموس`;
    html($('#dres'), r.results.map((w, i) => `<article class="card vocab-card"><div class="pic" data-img="${esc(w.img || '')}">${esc(w.emoji || '📝')}</div>
      <div class="w"><span class="no" lang="nb">${markHard(w.no).html}</span> ${playBtn(w.no)}</div><div><b>${esc(w.ar)}</b> ${w.pos ? `<span class="badge">${esc(w.pos)}</span>` : ''}</div>
      ${w.forms ? `<div class="small muted no" dir="ltr">${esc(w.forms)}</div>` : ''}${w.ex ? `<div class="small"><span class="no">${hl(w.ex)}</span><br><span class="muted">${esc(w.ex_ar || '')}</span></div>` : ''}
      ${w.src ? `<div class="small muted">📍 ${esc(w.src)}</div>` : ''}<button class="btn small" data-add="${i}">➕ إلى البطاقات</button></article>`).join('')
      || `<div class="card empty">لا توجد نتيجة لـ «${esc(q)}» في القاموس المحلي.</div>`);
    hydratePictures($('#dres'));
    html($('#dai'), q && st.ai?.available && !r.results.some((w) => w.no.toLowerCase().replace(/^(å|en|ei|et) /, '') === q.toLowerCase()) ? `<div class="row"><button class="btn primary" id="ask">🧑‍🏫 اسأل المعلم عن «${esc(q)}»</button></div>` : '');
    $('#ask') && ($('#ask').onclick = lookup);
  };
  const lookup = async (e) => {
    const q = $('#dq').value.trim(); e.target.disabled = true; e.target.textContent = '…';
    try {
      const w = await POST('/dictionary/lookup', { word: q });
      html($('#dai'), `<section class="card vocab-card"><div class="row"><div class="pic" data-img="${esc(w.img)}" style="width:120px">${esc(w.emoji)}</div><div><div class="w"><span class="no">${esc(w.no)}</span> ${playBtn(w.no)}</div><b>${esc(w.ar)}</b> <span class="badge">${esc(w.pos)}</span><div class="small muted no" dir="ltr">${esc(w.forms)}</div></div></div>
        ${w.examples.map((x) => `<div class="example"><span class="no">${esc(x.no)}</span> ${playBtn(x.no)}<div class="muted small">${esc(x.ar)}</div></div>`).join('')}<p class="small">${esc(w.note_ar)}</p><button class="btn small" id="addai">➕ إلى البطاقات</button></section>`);
      hydratePictures($('#dai'));
      $('#addai').onclick = async (ev) => { await POST('/cards', { word: w.no, data: { ar: w.ar, emoji: w.emoji, img: w.img, forms: w.forms, pos: w.pos, ex: w.examples[0]?.no, ex_ar: w.examples[0]?.ar } }); ev.target.textContent = '✅'; refreshDash(); };
    } catch (err) { html($('#dai'), errorBox(err)); }
  };
  $('#dq').oninput = () => { clearTimeout(t); t = setTimeout(run, 250); };
  $('#dres').onclick = async (e) => { const b = e.target.closest('[data-add]'); if (!b) return; const w = last[b.dataset.add]; await POST('/cards', { word: w.no, data: { ar: w.ar, emoji: w.emoji, img: w.img, forms: w.forms, pos: w.pos, ex: w.ex, ex_ar: w.ex_ar } }); b.textContent = '✅ أُضيفت'; b.disabled = true; refreshDash(); };
  run();
  return '🔎 القاموس';
}

// ================================================================ PRONUNCIATION LAB
export async function pronunciation(view) {
  const d = await GET('/pronunciation');
  const st = await status();
  html(view, `<section class="card"><h1>🗣️ مختبر النطق والاستماع</h1><p>${nl2br(d.intro_ar)}</p>
    <div class="row small"><span>الصوت: <b>${st.tts?.provider === 'browser' ? 'صوت المتصفح' : st.tts?.provider === 'azure' ? 'Azure Neural (نرويجي حقيقي)' : 'Google WaveNet (نرويجي حقيقي)'}</b></span>
    <label class="row"><input type="checkbox" id="slow" ${getPref('slow', false) ? 'checked' : ''}> 🐢 تشغيل بطيء دائماً</label></div>
    ${st.tts?.provider === 'browser' ? '<div class="alert warn small">تستعمل الآن صوت المتصفح. جودته تعتمد على جهازك وقد لا يوجد صوت نرويجي. لصوت نرويجي طبيعي فعّل Azure أو Google TTS (انظر <a href="#/settings">الإعدادات</a>).</div>' : ''}
    <div class="row">${d.sections.map((s) => `<a class="badge primary" href="#pr-${esc(s.id)}" data-jump="${esc(s.id)}">${esc(s.emoji || '')} ${esc(s.title)}</a>`).join('')}<a class="badge ok" data-jump="shadow" href="#pr-shadow">🎧 تمرين الظل</a></div></section>
    ${d.sections.map((s) => `<section class="card" id="pr-${esc(s.id)}"><h2>${esc(s.emoji || '')} <span class="no">${esc(s.title)}</span> – ${esc(s.title_ar)}</h2>
      <p>${nl2br(s.explain_ar)}</p>${s.tip_ar ? `<div class="alert ok small">💡 ${nl2br(s.tip_ar)}</div>` : ''}
      <div class="table-wrap"><table class="t"><thead><tr><th>الكلمة</th><th>المقاطع (المشدّد بالأسود)</th><th>المعنى</th><th>ملاحظة</th><th></th></tr></thead><tbody>
      ${s.items.map((it) => `<tr><td class="no" lang="nb" style="font-size:1.1rem">${markHard(it.no).html}</td><td>${syll(it.syll)}</td><td>${esc(it.ar)}</td><td class="small">${esc(it.note_ar || '')}</td><td style="white-space:nowrap">${playBtn(it.no)} ${playBtn(it.no, '🐢', 'ببطء').replace('<button', '<button data-slow')} ${canRecognize() ? `<button class="play sr1" data-t="${esc(it.no)}" title="قلها">🎙️</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      ${s.pairs?.length ? `<h3>👂 أزواج متشابهة – هل تسمع الفرق؟</h3><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">${s.pairs.map((p) => `<div class="example"><div class="row">${playBtn(p.a, '🔊')}<b class="no">${esc(p.a)}</b><span class="small muted">${esc(p.a_ar)}</span></div><div class="row">${playBtn(p.b, '🔊')}<b class="no">${esc(p.b)}</b><span class="small muted">${esc(p.b_ar)}</span></div></div>`).join('')}</div>
        <button class="btn small quiz" data-s="${esc(s.id)}">🎲 اختبر أذنك</button><div class="quiz-slot"></div>` : ''}
    </section>`).join('')}
    <section class="card" id="pr-shadow"><h2>🎧 تمرين الظل (Shadowing)</h2><p class="small">استمع للجملة ثم كرّرها فوراً بنفس الإيقاع والنغمة. سجّل صوتك وقارنه.</p><div id="shadow"></div></section>`);
  $('#slow').onchange = (e) => setPref('slow', e.target.checked);
  $$('[data-jump]', view).forEach((a) => (a.onclick = (e) => { e.preventDefault(); $('#pr-' + a.dataset.jump).scrollIntoView({ behavior: 'smooth' }); }));
  $$('.sr1', view).forEach((b) => (b.onclick = async () => {
    const { recognize } = await import('./core.js');
    b.classList.add('busy');
    try { const alts = await recognize(); const r = await POST('/pronunciation/feedback', { target: b.dataset.t, heard: alts[0], id: b.dataset.t }); toast(`${r.score >= 0.99 ? '✅ ممتاز' : '❌ سمعت'}: «${alts[0]}»${r.ai?.feedback_ar ? ' – ' + r.ai.feedback_ar : ''}`, 6000); }
    catch (e) { toast(e.message); }
    b.classList.remove('busy');
  }));
  $$('.quiz', view).forEach((b) => (b.onclick = () => {
    const s = d.sections.find((x) => x.id === b.dataset.s); const slot = $('.quiz-slot', b.parentElement);
    let score = 0, n = 0;
    const round = () => {
      const p = s.pairs[Math.floor(Math.random() * s.pairs.length)]; const target = Math.random() < 0.5 ? p.a : p.b;
      html(slot, `<div class="example"><p>استمع واختر الكلمة التي سمعتها: ${playBtn(target, '🔊 استمع')}</p><div class="row">${[p.a, p.b].map((w) => `<button class="btn pick" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div><div class="small muted">${n ? `النتيجة: ${score}/${n}` : ''}</div></div>`);
      speak(target);
      $$('.pick', slot).forEach((x) => (x.onclick = () => { n++; if (x.dataset.w === target) { score++; toast('✅ صحيح'); } else toast(`❌ كانت «${target}»`); POST('/pronunciation/feedback', { target, heard: x.dataset.w, id: 'pair:' + target }).catch(() => {}); round(); }));
    };
    round();
  }));
  speakingPractice($('#shadow'), d.shadowing);
  return '🗣️ النطق والاستماع';
}

// ================================================================ MISTAKES
export async function mistakes(view) {
  const d = await GET('/mistakes');
  const open = d.mistakes.filter((m) => !m.resolved);
  const byTag = {};
  open.forEach((m) => (byTag[m.tag] ??= { ar: m.tag_ar, grammar: m.grammar, n: 0 }).n++);
  html(view, `<section class="card"><h1>⚠️ أخطائي</h1><p class="muted small">كل خطأ ترتكبه في التمارين والكتابة يُحفظ هنا مع التصحيح والشرح. عندما تتكرر 3 أخطاء في نفس الموضوع خلال أسبوعين، يطلب منك المعلم تمارين إضافية إلزامية.</p>
    <div class="row">${Object.entries(byTag).sort((a, b) => b[1].n - a[1].n).map(([tag, x]) => `<a class="badge ${x.n >= 3 ? 'bad' : 'warn'}" href="#/practice/${esc(tag)}">${esc(x.ar)}: ${x.n}</a>`).join('') || '<span class="badge ok">لا أخطاء مفتوحة 🎉</span>'}</div></section>
    <div class="grid grid-2"><section class="card"><h2>📊 إتقانك لكل موضوع</h2>${d.mastery.sort((a, b) => a.value - b.value).map((m) => `<div class="crit"><a href="#/practice/${esc(m.tag)}">${esc(m.ar)}</a><div class="progress"><i style="width:${m.value}%;${m.value < 60 ? 'background:var(--bad)' : ''}"></i></div><b>${m.value}%</b></div>`).join('') || '<p class="muted">لا بيانات بعد.</p>'}</section>
    <section class="card"><h2>🎯 نقاط الضعف</h2>${d.weak.map((w) => `<div class="row"><span>${esc(w.label_ar)}</span><span class="spacer"></span>${w.required ? '<span class="badge bad">إلزامي</span>' : ''}<a class="btn small" href="#/practice/${esc(w.tag)}">تدرّب</a></div>`).join('') || '<p class="muted">لا توجد.</p>'}</section></div>
    <section class="card"><div class="tabs"><button class="active" data-f="open">مفتوحة (${open.length})</button><button data-f="all">الكل (${d.mistakes.length})</button></div><div id="mlist"></div></section>`);
  let f = 'open';
  const draw = () => html($('#mlist'), d.mistakes.filter((m) => f === 'all' || !m.resolved).map((m) => `<div class="correction" ${m.resolved ? 'style="opacity:.55"' : ''}>
    <div class="row small muted"><span class="badge">${esc(m.tag_ar)}</span><span>${esc(m.source)}</span><span>${esc(String(m.created_at).slice(0, 10))}</span><span class="spacer"></span>
      ${m.grammar ? `<a href="#/grammar/${esc(m.grammar)}">📘 الشرح</a>` : ''}${!m.resolved ? `<button class="btn small ok" data-res="${m.id}">✔️ فهمته</button>` : '<span class="badge ok">مُعالج</span>'}</div>
    <div class="no small" lang="nb">${esc(m.prompt)}</div>
    <div class="err-pair"><span class="wrong no">${esc(m.user_answer || '—')}</span><span class="right no">${esc(m.correct_answer)} ${m.correct_answer ? playBtn(m.correct_answer) : ''}</span></div>
    <div class="small">💡 ${esc(m.explanation_ar || '')}</div></div>`).join('') || '<div class="empty">لا شيء هنا.</div>');
  $('.tabs', view).onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; $$('.tabs button', view).forEach((x) => x.classList.toggle('active', x === b)); draw(); };
  $('#mlist').onclick = async (e) => { const b = e.target.closest('[data-res]'); if (!b) return; await POST(`/mistakes/${b.dataset.res}/resolve`); d.mistakes.find((m) => String(m.id) === b.dataset.res).resolved = 1; draw(); refreshDash(); };
  draw();
  return '⚠️ أخطائي';
}

// ================================================================ TEACHER CHAT
const ACT = { grammar: (r) => `#/grammar/${r}`, lesson: (r) => `#/lesson/${r}`, flashcards: () => '#/cards', writing: () => '#/writing', reading: (r) => (r ? `#/reading/${r}` : '#/reading'), pronunciation: () => '#/pronunciation', exam: () => '#/exams' };
function bubble(m) {
  if (m.role === 'user') return `<div class="bubble user" ${/[a-zæøå]{3}/i.test(m.content) && !/[\u0600-\u06FF]/.test(m.content) ? 'dir="ltr" lang="nb"' : ''}>${esc(m.content)}</div>`;
  const c = typeof m.content === 'string' ? { reply: m.content } : m.content;
  const act = c.suggested_action && c.suggested_action !== 'none' && ACT[c.suggested_action];
  return `<div class="bubble assistant">${esc(c.reply)}${(c.norwegian_examples || []).map((x) => `<div class="example" style="white-space:normal"><span class="no">${esc(x.no)}</span> ${playBtn(x.no)}<div class="small muted">${esc(x.ar)}</div></div>`).join('')}${act ? `<div><a class="btn small primary" href="${esc(act(c.suggested_ref || ''))}">اذهب ←</a></div>` : ''}</div>`;
}
export async function chat(view) {
  const d = await GET('/chat');
  html(view, `<section class="card chat"><div class="row"><h2 style="margin:0">💬 اسأل المعلم</h2><span class="spacer"></span><button class="btn small" id="clr">🧹 محادثة جديدة</button></div>
    ${!d.aiAvailable ? '<div class="alert warn">المحادثة مع المعلم تحتاج Claude API. انظر <a href="#/settings">الإعدادات</a> لمعرفة ما يجب ضبطه. باقي المنصة يعمل بدونه.</div>' : ''}
    <div class="msgs" id="msgs">${d.messages.length ? d.messages.map(bubble).join('') : `<div class="bubble assistant">مرحباً! أنا معلّمك. اسألني بالعربية عن أي قاعدة أو كلمة، أو اكتب لي بالنرويجية وسأصحّح لك. أعرف مستواك وأخطاءك الأخيرة.\n\nأمثلة:\n• ما الفرق بين «som» و«hvis»؟\n• صحّح: «I går jeg gikk på jobb.»\n• La oss snakke om været! (لنتحدث بالنرويجية)</div>`}</div>
    <form id="cf"><textarea id="cm" placeholder="اكتب سؤالك… (Enter للإرسال، Shift+Enter لسطر جديد)" ${d.aiAvailable ? '' : 'disabled'}></textarea><button class="btn primary" ${d.aiAvailable ? '' : 'disabled'}>إرسال</button></form></section>`);
  const msgs = $('#msgs'); msgs.scrollTop = msgs.scrollHeight;
  $('#cm').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cf').requestSubmit(); } };
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); const m = $('#cm').value.trim(); if (!m) return;
    $('#cm').value = ''; msgs.insertAdjacentHTML('beforeend', bubble({ role: 'user', content: m }) + '<div class="bubble assistant typing">…</div>'); msgs.scrollTop = msgs.scrollHeight;
    try { const r = await POST('/chat', { message: m }); $('.typing', msgs).outerHTML = bubble({ role: 'assistant', content: r }); }
    catch (err) { $('.typing', msgs).outerHTML = `<div class="bubble assistant">⚠️ ${esc(err.message)}</div>`; }
    msgs.scrollTop = msgs.scrollHeight;
  };
  $('#clr').onclick = async () => { if (!confirm('مسح المحادثة؟')) return; await DEL('/chat'); chat(view); };
  return '💬 اسأل المعلم';
}

// ================================================================ BOOKS (PDF)
export async function books(view) {
  const [{ books: list }, st] = await Promise.all([GET('/books'), status()]);
  const t = st.tools || {};
  html(view, `<section class="card"><h1>📚 الكتاب (PDF)</h1>
    <p class="small muted">ارفع كتابك (حتى 300 ميغابايت). سيحوّل الخادم كل صفحة إلى صورة ونص (مع OCR بالنرويجية إن لزم)، ويربط الصفحات بالدروس حسب أرقامها، فتظهر صفحات الكتاب داخل كل درس. الملف يبقى على خادمك فقط.</p>
    ${!t.pdftoppm || !t.tesseract ? `<div class="alert warn small">أدوات المعالجة الناقصة على الخادم: ${[!t.pdftoppm && 'poppler-utils (pdftoppm/pdftotext)', !t.tesseract && 'tesseract-ocr', t.tesseract && !t.tesseractNor && 'tesseract-ocr-nor'].filter(Boolean).join('، ')}. راجع README.</div>` : t.tesseractNor ? '' : '<div class="alert warn small">حزمة اللغة النرويجية لـ tesseract غير مثبتة (tesseract-ocr-nor) – سيُستعمل OCR إنجليزي أضعف.</div>'}
    <form id="up" class="row"><input type="file" name="pdf" accept="application/pdf" required><input name="title" placeholder="العنوان (اختياري)"><button class="btn primary">⬆️ رفع ومعالجة</button></form><div class="progress" id="upbar" hidden><i></i></div></section>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">${list.map((b) => `<div class="card"><h3>📘 ${esc(b.title)} ${b.is_main ? '<span class="badge ok">الكتاب الرئيسي</span>' : ''}</h3>
      <div class="small">${b.status === 'done' ? `✅ ${b.pages} صفحة` : b.status === 'error' ? `❌ خطأ: ${esc(b.error || '')}` : `⏳ ${b.status === 'queued' ? 'في الانتظار' : 'قيد المعالجة'} ${b.processed}/${b.pages || '?'}`}</div>
      ${b.status === 'processing' || b.status === 'queued' ? `<div class="progress"><i style="width:${b.pages ? (b.processed / b.pages) * 100 : 3}%"></i></div>` : ''}
      <div class="row" style="margin-top:.6rem">${b.status === 'done' ? `<a class="btn small primary" href="#/books/${b.id}">📖 فتح</a>` : ''}${!b.is_main && b.status === 'done' ? `<button class="btn small" data-main="${b.id}">⭐ اجعله الرئيسي</button>` : ''}<button class="btn small danger" data-del="${b.id}">🗑️</button></div></div>`).join('') || '<div class="card empty">لم ترفع أي كتاب بعد.</div>'}</div>`);
  $('#up').onsubmit = (e) => {
    e.preventDefault(); const fd = new FormData(e.target); const bar = $('#upbar'); bar.hidden = false;
    const x = new XMLHttpRequest(); x.open('POST', '/api/books');
    x.upload.onprogress = (ev) => { if (ev.lengthComputable) $('i', bar).style.width = (ev.loaded / ev.total) * 100 + '%'; };
    x.onload = () => { const r = JSON.parse(x.responseText || '{}'); if (x.status >= 400) return toast(r.error || 'فشل الرفع'); toast('✅ رُفع الكتاب. بدأت المعالجة في الخلفية.'); books(view); };
    x.onerror = () => toast('فشل الرفع'); x.send(fd); $('button', e.target).disabled = true;
  };
  view.onclick = async (e) => {
    const m = e.target.closest('[data-main]'), d = e.target.closest('[data-del]');
    if (m) { await POST(`/books/${m.dataset.main}/main`); books(view); }
    if (d && confirm('حذف الكتاب وكل صفحاته المعالجة؟')) { await DEL('/books/' + d.dataset.del); books(view); }
  };
  if (list.some((b) => b.status === 'processing' || b.status === 'queued')) { const tm = setTimeout(() => location.hash === '#/books' && books(view), 4000); onLeave(() => clearTimeout(tm)); }
  return '📚 الكتاب';
}

export async function bookView(view, id, query) {
  const d = await GET('/books/' + id);
  const pages = d.pages; if (!pages.length) throw new Error('لا توجد صفحات معالجة بعد');
  let cur = Number(query?.get('p')) || pages[0].pdf_page;
  html(view, `<section class="card"><div class="row"><a href="#/books">📚</a><h2 style="margin:0">${esc(d.book.title)}</h2><span class="spacer"></span>
    <label class="small">الدرس/القسم: <select id="sec"><option value="">—</option>${d.sections.map((s) => `<option value="${s.pdf_page}">${esc(s.section)} ${esc(s.title || '')}${s.book_page ? ' – ص ' + s.book_page : ''}</option>`).join('')}</select></label>
    <label class="small">صفحة الكتاب: <input id="bp" type="number" style="width:5rem"></label></div></section>
    <div class="row"><button class="btn" id="prev">→ السابقة</button><span id="pinfo" class="small"></span><button class="btn" id="nextp">التالية ←</button><span class="spacer"></span><button class="btn small" id="trp">🌐 ترجم الصفحة</button><button class="btn small" id="study">✨ حوّل الصفحة إلى درس وتمارين</button></div>
    <div class="grid grid-2" style="margin-top:.6rem"><section class="card book-page" id="pimg"></section><section class="card"><div id="ptext"></div><div id="pextra"></div></section></div>`);
  const load = async () => {
    const p = await GET(`/books/${id}/pages/${cur}`);
    history.replaceState(null, '', `#/books/${id}?p=${cur}`);
    $('#pinfo').textContent = `صفحة الكتاب ${p.book_page ?? '?'} · PDF ${p.pdf_page}/${p.total}`;
    html($('#pimg'), `<img src="${esc(p.image)}" alt="صفحة ${p.pdf_page}">`);
    html($('#ptext'), `${p.lesson ? `<a class="btn small primary" href="#/lesson/${esc(p.lesson.id)}">📗 افتح الدرس ${esc(p.lesson.id)} <span class="no">${esc(p.lesson.title)}</span> في المنصة</a>` : ''}${p.duplicate_of ? `<div class="alert small">هذه الصفحة مكررة (نفس الصفحة ${p.duplicate_of}).</div>` : ''}<div class="row"><b>النص المستخرج</b>${playBtn(p.text.slice(0, 1400), '🔊')}</div><div class="ocr no" dir="ltr" lang="nb">${nl2br(p.text) || '<i>لا نص</i>'}</div>`);
    html($('#pextra'), ''); d._text = p.text;
  };
  const go = (n) => { const i = pages.findIndex((p) => p.pdf_page === cur); const nx = pages[Math.min(pages.length - 1, Math.max(0, i + n))]; cur = nx.pdf_page; load(); };
  $('#prev').onclick = () => go(-1); $('#nextp').onclick = () => go(1);
  $('#sec').onchange = (e) => { if (e.target.value) { cur = Number(e.target.value); load(); } };
  $('#bp').onchange = (e) => { const p = pages.find((x) => x.book_page === Number(e.target.value)); if (p) { cur = p.pdf_page; load(); } else toast('لم أجد هذه الصفحة'); };
  $('#trp').onclick = async (e) => { e.target.disabled = true; html($('#pextra'), '<div class="loading">أترجم…</div>'); try { html($('#pextra'), translationHTML(await POST('/translate', { text: d._text.slice(0, 6000), purpose: 'book' }))); } catch (err) { html($('#pextra'), errorBox(err.status === 503 ? 'الترجمة تحتاج Claude API.' : err)); } e.target.disabled = false; };
  $('#study').onclick = async (e) => {
    e.target.disabled = true; html($('#pextra'), '<div class="loading">أحضّر ملخصاً ومفردات وتمارين من هذه الصفحة…</div>');
    try {
      const r = await POST(`/books/${id}/study`, { from: cur, to: cur });
      html($('#pextra'), `<div class="alert ok">${esc(r.summary_ar)}</div><h3>مفردات</h3><table class="t">${r.vocab.map((v) => `<tr><td>${esc(v.emoji)}</td><td class="no">${esc(v.no)} ${playBtn(v.no)}</td><td>${esc(v.ar)}</td><td><button class="btn small" data-c="${esc(v.no)}" data-ar="${esc(v.ar)}" data-e="${esc(v.emoji)}">➕</button></td></tr>`).join('')}</table>
        ${r.expressions.length ? `<h3>تعابير</h3>${r.expressions.map((x) => `<div class="example"><span class="no">${esc(x.no)}</span> – ${esc(x.ar)}</div>`).join('')}` : ''}<h3>تمارين</h3><div id="bex"></div>`);
      renderExercises($('#bex'), r.exercises, { kind: 'book', ref: `${id}:${cur}` });
      $$('[data-c]', $('#pextra')).forEach((b) => (b.onclick = async () => { await POST('/cards', { word: b.dataset.c, data: { ar: b.dataset.ar, emoji: b.dataset.e } }); b.textContent = '✅'; }));
    } catch (err) { html($('#pextra'), errorBox(err.status === 503 ? 'هذه الميزة تحتاج Claude API (انظر الإعدادات).' : err)); }
    e.target.disabled = false;
  };
  load();
  return '📖 ' + esc(d.book.title);
}

// ================================================================ SETTINGS / STATUS
export async function settings(view) {
  const st = await status(); const t = st.tools || {};
  const ok = (b) => (b ? '<span class="badge ok">✅ يعمل</span>' : '<span class="badge bad">❌ غير مفعّل</span>');
  html(view, `<section class="card"><h1>⚙️ الإعدادات وحالة الخدمات</h1>
    <div class="table-wrap"><table class="t"><thead><tr><th>الخدمة</th><th>الحالة</th><th>ما الذي تفعله</th></tr></thead><tbody>
      <tr><td>🧠 Claude API (${esc(st.ai?.model || '')})</td><td>${ok(st.ai?.available)}</td><td>تصحيح الكتابة الكامل، الإجابات المفتوحة، المحادثة مع المعلم، توليد تمارين جديدة، الترجمة الحرة، «اشرح بطريقة أخرى» المخصص، تحويل صفحات الكتاب إلى دروس.</td></tr>
      <tr><td>🔊 الصوت النرويجي</td><td>${st.tts?.provider === 'browser' ? '<span class="badge warn">صوت المتصفح فقط</span>' : `<span class="badge ok">✅ ${esc(st.tts.provider)}</span>`}</td><td>نطق كل الكلمات والجمل والنصوص (عادي وبطيء). Azure/Google يعطيان صوتاً نرويجياً بشرياً حقيقياً.</td></tr>
      <tr><td>🖼️ الصور</td><td>${st.images?.pexels ? '<span class="badge ok">Pexels + Wikipedia</span>' : st.images?.wikimedia ? '<span class="badge ok">Wikipedia/Commons</span>' : '<span class="badge warn">رموز تعبيرية فقط</span>'}</td><td>صور حقيقية للمفردات والبطاقات.</td></tr>
      <tr><td>📄 معالجة PDF</td><td>${ok(t.pdftoppm && t.pdftotext)} ${t.tesseract ? `<span class="badge ${t.tesseractNor ? 'ok' : 'warn'}">OCR ${t.tesseractNor ? 'نرويجي' : 'بدون النرويجية'}</span>` : '<span class="badge bad">لا OCR</span>'}</td><td>استخراج الصفحات والنص من الكتاب.</td></tr>
    </tbody></table></div></section>
    <section class="card"><h2>🔧 كيف أفعّل الخدمات؟</h2><p class="small">ضع القيم في ملف <code>.env</code> في مجلد المشروع (انسخ <code>.env.example</code>) ثم أعد تشغيل الخادم. التفاصيل الكاملة في README.</p>
      <ol><li><b>Claude API</b> (مطلوب للتصحيح الذكي): على جهازك نفّذ <code dir="ltr">ant auth login</code> مرة واحدة، أو ضع <code dir="ltr">ANTHROPIC_API_KEY=...</code> (من console.anthropic.com). يُحسب الاستعمال على حسابك في Anthropic.</li>
      <li><b>صوت نرويجي حقيقي</b> (موصى به): إما Azure Speech: <code dir="ltr">AZURE_SPEECH_KEY</code> و<code dir="ltr">AZURE_SPEECH_REGION</code> (مثل westeurope) – الطبقة المجانية 500 ألف حرف شهرياً، أو Google: <code dir="ltr">GOOGLE_TTS_API_KEY</code>. الأصوات تُحفظ مؤقتاً على الخادم فلا تُدفع مرتين.</li>
      <li><b>صور أفضل</b> (اختياري): <code dir="ltr">PEXELS_API_KEY</code> مجاني من pexels.com/api.</li>
      <li><b>OCR للكتاب</b>: ثبّت <code dir="ltr">poppler-utils tesseract-ocr tesseract-ocr-nor</code>.</li></ol></section>
    <section class="card"><h2>🎛️ تفضيلاتي</h2>
      ${st.tts?.voices?.length ? `<label>الصوت: <select id="voice"><option value="">افتراضي</option>${st.tts.voices.map((v) => `<option ${getPref('voice') === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label> <button class="btn small" data-say="Hei! Jeg heter Kari, og jeg skal hjelpe deg med å lære norsk.">🔊 تجربة</button>` : `<p class="small">صوت المتصفح: ${'speechSynthesis' in window ? ((speechSynthesis.getVoices().filter((v) => /^(nb|no|nn)/i.test(v.lang)).map((v) => esc(v.name)).join('، ')) || 'لا يوجد صوت نرويجي مثبت في هذا الجهاز') : 'غير مدعوم'}</p><button class="btn small" data-say="Hei! Jeg heter Kari, og jeg skal hjelpe deg med å lære norsk.">🔊 تجربة</button>`}
      <label class="row"><input type="checkbox" id="pslow" ${getPref('slow', false) ? 'checked' : ''}> تشغيل بطيء افتراضياً</label>
      <label class="row"><input type="checkbox" id="pphotos" ${getPref('photos', true) ? 'checked' : ''}> إظهار الصور الحقيقية للمفردات</label>
      <label class="row">المظهر: <select id="pdark">${[['', 'حسب الجهاز'], ['light', 'فاتح'], ['dark', 'ليلي']].map(([v, l]) => `<option value="${v}" ${(getPref('theme') || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></section>`);
  $('#voice') && ($('#voice').onchange = (e) => setPref('voice', e.target.value));
  $('#pslow').onchange = (e) => setPref('slow', e.target.checked);
  $('#pphotos').onchange = (e) => setPref('photos', e.target.checked);
  $('#pdark').onchange = (e) => { setPref('theme', e.target.value); applyTheme(); };
  return '⚙️ الإعدادات';
}
export function applyTheme() { const t = getPref('theme'); document.documentElement.dataset.theme = t || ''; }
applyTheme();
