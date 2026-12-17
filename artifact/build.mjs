// Builds artifact/dist/index.html: one self-contained page (content + code + styles).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const C = path.join(root, 'content');
const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const dir = (d) => fs.readdirSync(path.join(C, d)).filter((x) => x.endsWith('.json')).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => rd(path.join(C, d, f)));
const content = {
  chapters: dir('chapters'), grammar: dir('grammar'), summaries: dir('summaries').flat(),
  ...Object.fromEntries(['reading', 'writing', 'exams', 'diagnostic', 'pronunciation', 'tags', 'dictionary'].map((k) => [k, rd(path.join(C, k + '.json'))])),
};
fs.writeFileSync(path.join(here, 'src', 'content.json'), JSON.stringify(content));

const out = await build({ entryPoints: [path.join(here, 'src', 'app.js')], bundle: true, format: 'iife', minify: true, write: false, target: 'es2020', charset: 'utf8' });
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(path.join(here, 'src', 'app.css'), 'utf8');
const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600;700&family=Inter:wght@400;600;700&display=swap">
<title>Norsk Lærer – معلّمك للنرويجية</title>
<meta name="claude:search" content="A Norwegian B1–B2 course for Arabic speakers built on the God i norsk 2 textbook: an Arabic summary of every book page, lessons, grammar, reading, writing correction, flashcards, pronunciation with word forms in spoken sentences, and Norskprøven-style practice exams. Right-to-left Arabic layout with a fjord illustration and a picture cover for each chapter, like a personal study app.">
<style>${css}</style>
</head>
<body>
  <div id="app">
    <aside id="sidebar" aria-label="القائمة الرئيسية"></aside>
    <div id="main-wrap">
      <header id="topbar">
        <button id="menu-btn" class="icon-btn" aria-label="فتح القائمة">☰</button>
        <div id="crumb"></div>
        <div id="top-actions"></div>
        <button id="tr-btn" class="tr-btn" type="button" aria-label="النطق بالحروف العربية">🔤 النطق بالعربية</button>
      </header>
      <main id="view" tabindex="-1"><div class="loading">…</div></main>
    </div>
  </div>
  <div id="toast" role="status" aria-live="polite"></div>
  <div id="modal" hidden><div class="modal-card" role="dialog" aria-modal="true"><button class="icon-btn modal-close" aria-label="إغلاق">✕</button><div class="modal-body"></div></div></div>
<script>${js}</script>
</body>
</html>
`;
fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
fs.writeFileSync(path.join(here, 'dist', 'index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(0), 'KB');
