// "My book": the learner opens their own PDF of the textbook from their device.
// The file is read in this page only: it is never uploaded or saved. Pages are drawn with pdf.js,
// and Claude can read a page image to translate and explain it in Arabic.
import MAP from './book-map.json';
import { caps, refused } from './caps.js';

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const EXPECTED_PAGES = 259;
export const book = { doc: null, name: '', pages: 0, mapped: false, offset: 0 };
const listeners = new Set();
export const onBookChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('تعذّر تحميل قارئ PDF')); document.head.appendChild(s); });
}
let libP = null;
function lib() {
  // the worker script defines window.pdfjsWorker, which pdf.js then runs inside the page
  return (libP ??= (async () => { await loadScript(CDN + 'pdf.worker.min.js'); await loadScript(CDN + 'pdf.min.js'); return window.pdfjsLib; })().catch((e) => { libP = null; throw e; }));
}

export async function openBook(file, onProgress) {
  const pdfjs = await lib();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, isEvalSupported: false });
  if (onProgress) task.onProgress = ({ loaded, total }) => onProgress(total ? loaded / total : 0);
  const doc = await task.promise;
  if (book.doc) book.doc.destroy().catch(() => {});
  Object.assign(book, { doc, name: file.name, pages: doc.numPages, mapped: doc.numPages === EXPECTED_PAGES, offset: 0 });
  listeners.forEach((fn) => fn());
  return book;
}

/** PDF page(s) for a printed page number of the book. */
export function pdfPagesFor(printed) {
  if (book.mapped && MAP[printed]) return MAP[printed];
  const p = printed + (book.offset || 2);
  return p >= 1 && p <= book.pages ? [p] : [];
}
export function printedFor(pdfPage) {
  if (book.mapped) { for (const [k, v] of Object.entries(MAP)) if (v.includes(pdfPage)) return Number(k); return null; }
  return pdfPage - (book.offset || 2);
}

/** Draw one PDF page into a new canvas. */
export async function renderPage(pdfPage, width = 900) {
  const page = await book.doc.getPage(pdfPage);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = Math.min(3, (width * (window.devicePixelRatio || 1)) / vp1.width);
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  c.className = 'book-canvas';
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  page.cleanup();
  return c;
}

const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));

/** Ask Claude to read a page image: Norwegian text + Arabic translation, words, expressions, summary. */
export async function explainPage(canvas) {
  if (!caps.sample || refused.sample) throw new Error('هذه الميزة تحتاج السماح للصفحة باستعمال Claude.');
  const lim = await caps.sample.limits().catch(() => null);
  if (!lim?.images) throw new Error('قراءة صور الصفحات غير متاحة في هذه النافذة. افتح الصفحة داخل Claude.');
  const blob = await toBlob(canvas);
  const prompt = `The image is one page of a Norwegian textbook (B1) that the learner owns. They are an Arabic speaker.
Read the Norwegian text on the page (skip page numbers, headers and decorative text). Return:
- "sentences": the page text sentence by sentence, each {"no": Norwegian sentence exactly as printed, "ar": natural Arabic translation}
- "vocabulary": up to 15 important B1–B2 words {"word": base form (en/ei/et or å), "ar": Arabic meaning, "note_ar": short note}
- "expressions": idioms/fixed expressions {"expression", "ar", "explanation_ar", "example": an everyday Norwegian example}
- "tasks_ar": if the page has exercises or questions, explain in Arabic what each asks (else [])
- "summary_ar": 2–3 sentences in Arabic about what the page is about.
Reply with ONLY one JSON object with exactly these keys.`;
  try {
    const r = await caps.sample.json(prompt, { images: blob, modelTier: 'default', cache: { gcTime: 86400000 } });
    return { sentences: r.sentences || [], vocabulary: r.vocabulary || [], expressions: r.expressions || [], tasks_ar: r.tasks_ar || [], summary_ar: r.summary_ar || '' };
  } catch (e) {
    if (e?.code === 'not_granted') { refused.sample = true; throw new Error('لم تسمح لهذه الصفحة باستعمال Claude.'); }
    if (e?.code === 'rate_limited') throw new Error('وصلت إلى حد الاستعمال مؤقتاً. حاول بعد قليل.');
    throw new Error('تعذّر قراءة الصفحة الآن. حاول مرة أخرى.');
  }
}

/** Ask Claude to write exercises about THIS page (its text, words and grammar), with answers. */
export async function pageExercises(canvas, tags) {
  if (!caps.sample || refused.sample) throw new Error('هذه الميزة تحتاج السماح للصفحة باستعمال Claude.');
  const blob = await toBlob(canvas);
  const prompt = `The image is one page of a Norwegian B1 textbook that an Arabic-speaking learner is studying for the official Norskprøven exam.
Write 6–8 exercises that test ONLY what is on this page: understanding of its text, its words and expressions, and the grammar it practises.
Mix types:
- "mcq": q in Norwegian, options = 3–4 choices, answer = the correct option text exactly.
- "tf": a statement about the page text, answer "Riktig" or "Galt".
- "fill": a sentence from or like the page with one ___ gap, answer = the missing word(s), accept = other correct answers.
- "translate": q = "Oversett til norsk", q_ar = an Arabic sentence built from the page's words, answer = Norwegian translation, accept = other correct versions.
- "order": options = the words of a sentence from the page in shuffled order, answer = the correct sentence.
Every exercise: q_ar = Arabic instruction or translation, explain_ar = short Arabic explanation of why the answer is right,
tag = one of: ${tags.join(', ')}.
If the page has no real content (cover, picture only, contents list), return {"exercises": []}.
Reply with ONLY {"exercises":[{"type","q","q_ar","options","answer","accept","explain_ar","tag"}...]}.`;
  try {
    const r = await caps.sample.json(prompt, { images: blob, modelTier: 'default', cache: false });
    return Array.isArray(r?.exercises) ? r.exercises : [];
  } catch (e) {
    if (e?.code === 'not_granted') { refused.sample = true; throw new Error('لم تسمح لهذه الصفحة باستعمال Claude.'); }
    if (e?.code === 'rate_limited') throw new Error('وصلت إلى حد الاستعمال مؤقتاً. حاول بعد قليل.');
    throw new Error('تعذّر إنشاء التمارين الآن. حاول مرة أخرى.');
  }
}
