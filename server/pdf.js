// PDF processing: page images (pdftoppm), text layer (pdftotext) or OCR (tesseract -l nor),
// printed page-number detection, duplicate-page detection and section detection.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';

const run = promisify(execFile);
const BOOKS_DIR = path.join(config.dataDir, 'books');

export async function toolStatus() {
  const check = async (bin, args) => { try { await run(bin, args, { timeout: 5000 }); return true; } catch (e) { return e.code !== 'ENOENT' && !!e.stdout; } };
  const tesseract = await check(config.ocr.tesseract, ['--version']);
  let nor = false;
  if (tesseract) { try { const { stdout } = await run(config.ocr.tesseract, ['--list-langs']); nor = /\bnor\b/.test(stdout); } catch { /* ignore */ } }
  return { pdftoppm: await check(config.ocr.pdftoppm, ['-v']), pdftotext: await check('pdftotext', ['-v']), pdfinfo: await check('pdfinfo', ['-v']), tesseract, tesseractNor: nor };
}

export const bookDir = (id) => path.join(BOOKS_DIR, String(id));

/** Remove browser print headers/footers and noise lines. */
export function cleanText(t) {
  return t.split('\n')
    .filter((l) => !/https?:\/\/|pubhtml5|flip pdf|^\s*\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}/i.test(l))
    .filter((l) => /[a-zA-ZæøåÆØÅ0-9]/.test(l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Printed page number found in running footers like "12  Kapittel 1 - ..." or "Kapittel 1 - ...  17". */
export function detectPrintedPage(text) {
  const m = text.match(/^\s*(\d{1,3})\s+Kap\w*\s+\d+/m)
    || text.match(/Kap\w*\s+\d+\s*[-–—=]+\s*[^\n]*?\s(\d{1,3})\s*$/m)
    || text.match(/^(?:Minigrammatikk|Innhold)\s+(\d{1,3})\s*$/m);
  if (m) return Number(m[1]);
  // generic books: a line holding only the page number, as the last (or first) text line
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const l of [lines[lines.length - 1], lines[0]]) { const g = l && l.match(/^[-–]?\s*(\d{1,3})\s*[-–]?$/); if (g && Number(g[1]) > 0) return Number(g[1]); }
  return null;
}

/** Fill gaps: monotonic anchors, interpolated by PDF position. Outliers are discarded. */
export function mapPrintedPages(detected) {
  const n = detected.length;
  const offsets = detected.map((p, i) => (p == null ? null : i + 1 - p));
  // keep an anchor only if its offset is plausible (0..20) and close to the median of neighbours
  const good = offsets.map((o, i) => {
    if (o == null || o < -999 || o > 40) return null;
    const near = offsets.slice(Math.max(0, i - 8), i + 9).filter((x) => x != null && x >= -999 && x <= 40).sort((a, b) => a - b);
    const med = near[Math.floor(near.length / 2)];
    return Math.abs(o - med) <= 2 ? o : null;
  });
  const result = new Array(n).fill(null);
  let last = null;
  for (let i = 0; i < n; i++) {
    if (good[i] != null) last = good[i];
    else if (last == null) { const next = good.find((x) => x != null); last = next ?? 0; }
    const page = i + 1 - (good[i] ?? last);
    result[i] = page >= 1 ? page : null;
  }
  return result;
}

const shingles = (t) => { const w = t.toLowerCase().replace(/[^a-zæøå0-9 ]/g, ' ').split(/\s+/).filter(Boolean); const s = new Set(); for (let i = 0; i + 2 < w.length; i++) s.add(w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]); return s; };
export function similarity(a, b) {
  const A = shingles(a), B = shingles(b);
  if (A.size < 15 || B.size < 15) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / Math.min(A.size, B.size);
}

/** Find section headings such as "4.2 Livet som skilt" or "10.3 Plasthvalen". */
export function detectSections(pages) {
  const found = new Map();
  for (const p of pages) {
    if (p.duplicate_of) continue;
    for (const line of p.text.split('\n')) {
      const m = line.match(/^\s*(\d{1,2})\s?[.:]\s?(\d)\s+([A-ZÆØÅ«][^\n]{2,60})$/);
      if (!m) continue;
      const id = `${Number(m[1])}.${m[2]}`;
      const title = m[3].replace(/\s+[:;|].*$/, '').trim();
      if (Number(m[1]) > 30 || found.has(id) || /\d{2,}\s*$/.test(title)) continue;
      found.set(id, { section: id, title, pdf_page: p.pdf_page });
    }
  }
  return [...found.values()];
}

async function pageCount(file) {
  const { stdout } = await run('pdfinfo', [file]);
  const m = stdout.match(/Pages:\s+(\d+)/);
  if (!m) throw new Error('Could not read page count');
  return Number(m[1]);
}

async function processPage(bookId, file, p) {
  const dir = bookDir(bookId);
  const tag = String(p).padStart(3, '0');
  // display image (JPEG, ~110 dpi)
  await run(config.ocr.pdftoppm, ['-f', p, '-l', p, '-r', '110', '-jpeg', '-jpegopt', 'quality=78', '-singlefile', file, path.join(dir, `page-${tag}`)]);
  // text layer first
  let text = '';
  try { ({ stdout: text } = await run('pdftotext', ['-f', p, '-l', p, '-layout', file, '-'], { maxBuffer: 8e6 })); } catch { /* ignore */ }
  if (cleanText(text).length < 80) {
    const ocrBase = path.join(dir, `ocr-${tag}`);
    await run(config.ocr.pdftoppm, ['-f', p, '-l', p, '-r', String(config.ocr.dpi), '-gray', '-png', '-singlefile', file, ocrBase]);
    try {
      const { stdout } = await run(config.ocr.tesseract, [ocrBase + '.png', 'stdout', '-l', 'nor', '--psm', '3'], { maxBuffer: 8e6, env: { ...process.env, OMP_THREAD_LIMIT: '1' } });
      text = stdout;
    } finally { fs.rmSync(ocrBase + '.png', { force: true }); }
  }
  return { text: cleanText(text), image: `page-${tag}.jpg` };
}

/** Save pages + derived structure for a book (shared by the PDF pipeline and the OCR-cache importer). */
export function finalizeBook(bookId) {
  const pages = db.prepare('SELECT pdf_page, text FROM book_pages WHERE book_id = ? ORDER BY pdf_page').all(bookId);
  const printed = mapPrintedPages(pages.map((p) => detectPrintedPage(p.text)));
  const upd = db.prepare('UPDATE book_pages SET book_page = ?, duplicate_of = ? WHERE book_id = ? AND pdf_page = ?');
  db.transaction(() => {
    pages.forEach((p, i) => {
      let dup = null;
      for (let k = Math.max(0, i - 3); k < i; k++) if (similarity(p.text, pages[k].text) > 0.85) { dup = pages[k].pdf_page; break; }
      p.duplicate_of = dup;
      upd.run(printed[i], dup, bookId, p.pdf_page);
    });
    db.prepare('DELETE FROM book_sections WHERE book_id = ?').run(bookId);
    const ins = db.prepare('INSERT INTO book_sections (book_id, section, title, pdf_page) VALUES (?,?,?,?)');
    for (const s of detectSections(pages)) ins.run(bookId, s.section, s.title, s.pdf_page);
  })();
}

const running = new Set();
export async function processBook(bookId) {
  if (running.has(bookId)) return;
  running.add(bookId);
  const book = db.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
  const file = path.join(bookDir(bookId), book.filename);
  const setStatus = db.prepare('UPDATE books SET status = ?, error = ?, pages = ?, processed = ? WHERE id = ?');
  try {
    const n = await pageCount(file);
    const done = new Set(db.prepare('SELECT pdf_page FROM book_pages WHERE book_id = ?').all(bookId).map((r) => r.pdf_page));
    setStatus.run('processing', null, n, done.size, bookId);
    const ins = db.prepare('INSERT OR REPLACE INTO book_pages (book_id, pdf_page, text, image) VALUES (?,?,?,?)');
    const queue = [];
    for (let p = 1; p <= n; p++) if (!done.has(p)) queue.push(p);
    let processed = done.size;
    const worker = async () => {
      while (queue.length) {
        const p = queue.shift();
        const { text, image } = await processPage(bookId, file, p);
        ins.run(bookId, p, text, image);
        db.prepare('UPDATE books SET processed = ? WHERE id = ?').run(++processed, bookId);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, config.ocr.concurrency) }, worker));
    finalizeBook(bookId);
    setStatus.run('done', null, n, n, bookId);
  } catch (e) {
    const msg = e.code === 'ENOENT' ? 'أداة غير مثبتة: ' + (e.path || e.message) + ' — راجع README (poppler-utils و tesseract-ocr-nor)' : String(e.message || e).slice(0, 400);
    db.prepare('UPDATE books SET status = ?, error = ? WHERE id = ?').run('error', msg, bookId);
  } finally {
    running.delete(bookId);
  }
}

/** Resume books that were interrupted by a server restart. */
export function resumePending() {
  for (const b of db.prepare("SELECT id FROM books WHERE status IN ('queued','processing')").all()) processBook(b.id);
}
