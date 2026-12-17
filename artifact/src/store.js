// Per-learner storage in the artifact's private database (data/users/<id>/...).
// Everything is loaded into memory at start; each change is written back one document at a time.
import { caps } from './caps.js';

export const S = {
  profile: { level: null, diagnostic: null },
  progress: {},   // "kind|item" -> {kind,item_id,status,score,best_score,data,updated_at}
  scores: {},     // "kind|ref"  -> {exerciseId: latest score}
  mastery: {},    // tag -> {value,n}
  days: {},       // "YYYY-MM-DD" -> {n,sum}
  chat: [],       // [{id,role,content,created_at}]
  gen: [],        // generated exercises (last 80)
  mistakes: [],   // collection
  cards: [],      // collection
  writings: [],   // collection
  exams: [],      // collection
  wordforms: [],  // collection: forms + sentences of a word {id, key, data}
  booknotes: [],  // collection: Claude's reading of a book page {id: pdfPage, explain, exercises}
};
export const persist = { mode: 'memory', error: null }; // 'cloud' | 'memory'

let base = null;
const DOCS = ['profile', 'progress', 'scores', 'mastery', 'days', 'chat', 'gen'];
const COLS = ['mistakes', 'cards', 'writings', 'exams', 'booknotes', 'wordforms'];

export const nowStr = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
let lastId = 0;
export const newId = () => { const t = Date.now(); lastId = t > lastId ? t : lastId + 1; return lastId; };

function withTimeout(p, ms) {
  let t; return Promise.race([p.finally(() => clearTimeout(t)), new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })]);
}

/** Load the learner's data. Throws on timeout/error so the page can offer a retry (never seeds anything). */
export async function loadStore() {
  const { db, user } = caps;
  if (!db || !user) { persist.mode = 'memory'; return; }
  const id = await withTimeout(Promise.resolve(user.id()), 10000);
  if (!id) { persist.mode = 'memory'; return; }
  base = 'data/users/' + id;
  const docSnaps = await withTimeout(db.collection(base).get(), 10000);
  for (const d of docSnaps.docs) {
    const name = d.id ?? d.ref?.id ?? String(d.path || '').split('/').pop();
    if (DOCS.includes(name)) {
      const j = d.data()?.j;
      if (typeof j === 'string') { try { S[name] = JSON.parse(j); } catch { /* keep default */ } }
    }
  }
  await Promise.all(COLS.map(async (c) => {
    const snap = await withTimeout(db.collection(`${base}/lists/${c}`).get(), 10000);
    S[c] = snap.docs.map((d) => { try { return JSON.parse(d.data()?.j); } catch { return null; } }).filter((x) => x && x.id != null).sort((a, b) => a.id - b.id);
  }));
  persist.mode = 'cloud';
}

// ---- writes: one at a time per document, latest value wins
const queues = new Map();
function write(path, value, del = false) {
  if (persist.mode !== 'cloud') return;
  const q = queues.get(path) || { busy: false, next: undefined };
  q.next = { value, del }; queues.set(path, q);
  if (!q.busy) pump(path, q);
}
async function pump(path, q) {
  q.busy = true;
  while (q.next) {
    const job = q.next; q.next = undefined;
    try {
      const ref = caps.db.doc(path);
      if (job.del) await ref.delete(); else await ref.set(job.value);
      persist.error = null;
    } catch (e) { persist.error = e?.message || String(e); console.warn('save failed', path, e); }
  }
  q.busy = false;
}

/** Save one of the single documents (profile, progress, …). */
export function saveDoc(name) { if (base) write(`${base}/${name}`, { j: JSON.stringify(S[name]) }); }
/** Save / delete one item of a collection (mistakes, cards, writings, exams). */
export function saveItem(col, item) { if (base) write(`${base}/lists/${col}/${item.id}`, { id: item.id, j: JSON.stringify(item) }); }
export function deleteItem(col, id) { if (base) write(`${base}/lists/${col}/${id}`, null, true); }
