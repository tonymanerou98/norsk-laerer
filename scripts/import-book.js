#!/usr/bin/env node
// Import a PDF textbook from disk (alternative to uploading it in the web UI).
// Usage: npm run import-book -- /path/to/book.pdf ["Book title"]
// The book is shared with every account on this server and becomes the main book
// (its pages then appear inside the lessons). Re-running resumes an interrupted import.
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../server/db.js';
import { processBook, bookDir, toolStatus } from '../server/pdf.js';

const [file, titleArg] = process.argv.slice(2);
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run import-book -- /path/to/book.pdf ["Title"]');
  process.exit(1);
}
const head = fs.readFileSync(file).subarray(0, 5).toString();
if (head !== '%PDF-') { console.error('Not a PDF file:', file); process.exit(1); }

const tools = await toolStatus();
if (!tools.pdftoppm || !tools.pdftotext) { console.error('Missing poppler-utils (pdftoppm/pdftotext). Install it first – see README.'); process.exit(1); }
if (!tools.tesseract) console.warn('⚠ tesseract not found: scanned pages will have no text (install tesseract-ocr tesseract-ocr-nor).');
else if (!tools.tesseractNor) console.warn('⚠ Norwegian OCR data missing (tesseract-ocr-nor) – OCR quality will be lower.');

const title = (titleArg || path.basename(file).replace(/\.pdf$/i, '')).slice(0, 150);
let book = db.prepare('SELECT * FROM books WHERE title = ? AND user_id IS NULL').get(title);
if (!book) {
  const info = db.prepare('INSERT INTO books (user_id, title, filename, is_main) VALUES (NULL, ?, ?, 0)').run(title, 'book.pdf');
  book = db.prepare('SELECT * FROM books WHERE id = ?').get(info.lastInsertRowid);
  fs.mkdirSync(bookDir(book.id), { recursive: true });
  fs.copyFileSync(file, path.join(bookDir(book.id), 'book.pdf'));
  console.log(`Created book #${book.id} "${title}"`);
} else console.log(`Resuming book #${book.id} "${title}" (${book.status})`);
db.transaction(() => { db.prepare('UPDATE books SET is_main = 0').run(); db.prepare('UPDATE books SET is_main = 1 WHERE id = ?').run(book.id); })();

const timer = setInterval(() => {
  const b = db.prepare('SELECT processed, pages FROM books WHERE id = ?').get(book.id);
  process.stdout.write(`\r  processed ${b.processed}/${b.pages || '?'} pages`);
}, 2000);
await processBook(book.id);
clearInterval(timer);
const done = db.prepare('SELECT * FROM books WHERE id = ?').get(book.id);
if (done.status !== 'done') { console.error('\n✖ Failed:', done.error); process.exit(1); }
const mapped = db.prepare('SELECT COUNT(*) n FROM book_pages WHERE book_id = ? AND book_page IS NOT NULL').get(book.id).n;
const sections = db.prepare('SELECT COUNT(*) n FROM book_sections WHERE book_id = ?').get(book.id).n;
console.log(`\n✔ Done: ${done.pages} pages, ${mapped} with a printed page number, ${sections} lesson headings found. It is now the main book.`);
