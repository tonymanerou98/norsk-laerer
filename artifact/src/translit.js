// Norwegian (Bokmål, Eastern pronunciation) → Arabic letters, as a reading aid under every Norwegian text.
// Special letters: پ = p, ڤ = v, گ = g (hard, as in "go"), ؤ = ø. It is an approximation: the audio (🔊) is the reference.
import { getPref } from './core.js';

const EXC = {
  jeg: 'ياي', meg: 'ماي', deg: 'داي', seg: 'ساي', de: 'دي', dem: 'دِم', det: 'دي', er: 'آر', og: 'أو', i: 'إي', ikke: 'إكّه',
  noe: 'نوئه', noen: 'نوئن', mye: 'مييه', også: 'أوسو', til: 'تيل', på: 'پو', av: 'آ', han: 'هان', hun: 'هون', vi: 'ڤي', dere: 'ديره',
  du: 'دو', ja: 'يا', nei: 'ناي', takk: 'تاكّ', morgen: 'مورن', kanskje: 'كانشه', var: 'ڤار', har: 'هار', med: 'مي', ved: 'ڤي',
  god: 'گو', godt: 'گوت', gode: 'گوده', går: 'گور', gikk: 'ييكّ', gjør: 'يؤر', gjorde: 'يوره', gjort: 'يورت', sier: 'سيير', sa: 'سا',
  sagt: 'ساكت', vet: 'ڤيت', visste: 'ڤيسته', norge: 'نورگه', norsk: 'نوشك', norske: 'نوشكه', å: 'أو', en: 'إين', et: 'إت', ei: 'اي',
  hei: 'هاي', ha: 'ها', the: 'تي', kafé: 'كافي', kaffe: 'كافّه', mann: 'مانّ', menn: 'مينّ', barn: 'بارن', bra: 'برا', meget: 'ميگت',
  si: 'سي', se: 'سي', så: 'سو', nå: 'نو', da: 'دا', når: 'نور', fordi: 'فوردي', mange: 'مانگه', penger: 'پينگر', jente: 'ينته',
  kjenne: 'شينّه', synes: 'سينس', syns: 'سينس', ble: 'بله', blitt: 'بليتّ', fått: 'فوتّ', fikk: 'فيكّ', får: 'فور', tid: 'تي', hvordan: 'ڤوردان',
  ut: 'أوت', inn: 'إنّ', opp: 'أوپّ', ned: 'نيد', hjem: 'يِم', hjemme: 'يِمّه', bare: 'باره', alle: 'آلّه', alt: 'آلت', litt: 'ليتّ',
};

const FRONT = /^(i|y|ei|øy)/;
const CONS = { b: 'ب', d: 'د', f: 'ف', g: 'گ', h: 'ه', j: 'ي', k: 'ك', l: 'ل', m: 'م', n: 'ن', p: 'پ', r: 'ر', s: 'س', t: 'ت', v: 'ڤ', 'Š': 'ش', 'Ç': 'ش', 'Ŋ': 'نگ' };
const VOW = { a: 'ا', e: 'ي', i: 'ي', o: 'و', u: 'و', y: 'ي', æ: 'ا', ø: 'ؤ', å: 'و', 'Ę': 'اي', 'Ø': 'ؤي', 'Ä': 'او' };
const VOW0 = { a: 'آ', e: 'إ', i: 'إي', o: 'أو', u: 'أو', y: 'إي', æ: 'آ', ø: 'أؤ', å: 'أو', 'Ę': 'أي', 'Ø': 'أؤي', 'Ä': 'أَو' };
const isV = (c) => c in VOW;

function word(w) {
  const low = w.toLowerCase();
  if (EXC[low]) return EXC[low];
  let s = low.normalize('NFC').replace(/[éèê]/g, 'e').replace(/[óòô]/g, 'o').replace(/aa/g, 'å');
  s = s.replace(/^hv/, 'v').replace(/^(gj|hj|lj)/, 'j').replace(/^g(?=i|y|ei|øy)/, 'j');
  s = s.replace(/skj/g, 'Š').replace(/sk(?=i|y|ei|øy)/g, 'Š').replace(/sj/g, 'Š').replace(/ch/g, 'Š').replace(/rs/g, 'Š');
  s = s.replace(/^k(?=i|y|ei|øy)/, 'Ç').replace(/kj/g, 'Ç').replace(/tj/g, 'Ç');
  s = s.replace(/ig(e?)$/, 'i$1').replace(/ige(r|n|t)$/, 'ie$1');
  s = s.replace(/([aeiouyæøålnr])d$/, '$1').replace(/nd(?=[aeiouyæøå])/g, 'nn').replace(/ld(?=e)/g, 'll');
  s = s.replace(/ighet/g, 'ihet');
  s = s.replace(/ng/g, 'Ŋ').replace(/nk/g, 'Ŋk').replace(/ei/g, 'Ę').replace(/øy/g, 'Ø').replace(/au/g, 'Ä');
  s = s.replace(/x/g, 'ks').replace(/z/g, 's').replace(/q/g, 'k').replace(/w/g, 'v').replace(/ph/g, 'f').replace(/th/g, 't').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k');
  let out = '', nv = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (isV(c)) {
      if (i === 0) out += VOW0[c];
      else if (c === 'e' && nv > 0) out += i === s.length - 1 ? 'ه' : '';
      else out += VOW[c];
      nv++;
    } else if (CONS[c]) {
      out += CONS[c];
      if (s[i + 1] === c && c !== 'Ŋ') { out += 'ّ'; i++; }
    }
  }
  return out || w;
}

const PUNCT = { ',': '،', '?': '؟', ';': '؛' };
/** Transliterate a Norwegian text (words, expressions or sentences). */
export function translit(text) {
  return String(text || '').replace(/\*/g, '').split(/([A-Za-zÆØÅæøåéèêóòô]+)/).map((t, i) => (i % 2 ? word(t) : t.replace(/_{2,}/g, '…').replace(/[^\s\d.!:«»"'()\-–—…/,?;]/g, '').replace(/[,?;]/g, (m) => PUNCT[m]))).join('').trim();
}

// ---------------- put the pronunciation under every Norwegian text on the page ----------------
const SKIP = '#sidebar, #crumb, .tabs, textarea, input, select, option, svg, .tr, [data-notr], .cover, .chapter > summary .no, .pg-jump, .hello';
const BLOCK = new Set(['DIV', 'P', 'TD', 'TH', 'LI', 'H1', 'H2', 'H3', 'H4', 'ARTICLE', 'SECTION', 'BLOCKQUOTE']);
export const trOn = () => getPref('translit', true);

function annotate(el) {
  if (el.dataset.tr || el.closest(SKIP) || el.parentElement?.closest('.no, [lang="nb"]')) return;
  const c = el.cloneNode(true); c.querySelectorAll('button, .tr, .play').forEach((x) => x.remove());
  const text = c.textContent.replace(/\s+/g, ' ').trim();
  if (!text || !/[A-Za-zÆØÅæøå]/.test(text) || text.length > 400) return;
  el.dataset.tr = '1';
  const tr = document.createElement(BLOCK.has(el.tagName) ? 'div' : 'span');
  tr.className = 'tr'; tr.dir = 'rtl'; tr.setAttribute('aria-hidden', 'true');
  tr.textContent = translit(text);
  if (['TD', 'TH', 'LI'].includes(el.tagName)) { el.appendChild(tr); return; }
  if (BLOCK.has(el.tagName)) { el.insertAdjacentElement('afterend', tr); return; }
  if (text.length <= 48) {
    const wrap = document.createElement('span'); wrap.className = 'trw';
    el.replaceWith(wrap); wrap.append(el, tr);
  } else el.insertAdjacentElement('afterend', tr);
}
function scan(root) {
  if (!(root instanceof Element)) return;
  if (root.matches?.('.no, [lang="nb"]')) annotate(root);
  root.querySelectorAll?.('.no, [lang="nb"]').forEach(annotate);
}
export function startTranslit() {
  document.documentElement.classList.toggle('no-tr', !trOn());
  const mo = new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach(scan); });
  for (const id of ['view', 'modal']) { const el = document.getElementById(id); if (el) { mo.observe(el, { childList: true, subtree: true }); scan(el); } }
}
export const TR_LEGEND = 'النطق بالحروف العربية تقريبي، والمرجع هو الصوت 🔊. حروف خاصة: پ = p، ڤ = v، گ = g (مثل جيم المصرية)، ؤ = ø (قل «إي» بشفتين مدوّرتين)، ي في كلمات y تُقال بشفتين مدوّرتين، الشدّة ّ = حرف مضاعف يُقال بقوة. المقطع الأول غالباً هو المنبور.';
