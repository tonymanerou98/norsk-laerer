// Illustrations drawn in SVG: the fjord scene (home) and a cover for every chapter.
import { esc } from './core.js';

// one colour pair per chapter (dark, light), close hues so each cover has its own light
export const CH_COLORS = {
  0: ['#12557a', '#4fa3c9'], 1: ['#0f6b8f', '#5cc0dd'], 2: ['#1d5f8a', '#6aa9d6'], 3: ['#b4472e', '#f08a5d'],
  4: ['#7a3f8f', '#c58bd9'], 5: ['#2d6a4f', '#74c69d'], 6: ['#1f4e9c', '#6d9ef0'], 7: ['#9c5a12', '#f2b45a'],
  8: ['#235789', '#5fa8d3'], 9: ['#b02a46', '#f07b93'], 10: ['#2b7a5b', '#7fd1ae'], 11: ['#3d5a99', '#8aa6e6'],
  12: ['#8c2f39', '#e0707a'], 13: ['#0d5c63', '#44b6bf'], 14: ['#6b4423', '#c99364'], 15: ['#5b3c88', '#a98ad9'], 99: ['#c8102e', '#f2626f'],
};
export const chColor = (no) => CH_COLORS[no] || CH_COLORS[0];

let uid = 0;
/** A mountain-and-water cover with the chapter's motif. */
export function chapterCover(c, { label = true } = {}) {
  const [d, l] = chColor(c.no);
  const id = 'cv' + (++uid);
  return `<svg class="cover-svg" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(c.title_ar || '')}">
    <defs><linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${l}"/><stop offset="1" stop-color="${d}"/></linearGradient>
    <linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${d}"/><stop offset="1" stop-color="#0b2233"/></linearGradient></defs>
    <rect width="320" height="180" fill="url(#${id}s)"/>
    <circle cx="215" cy="56" r="34" fill="#fff" opacity=".18"/><circle cx="215" cy="56" r="22" fill="#fff" opacity=".28"/>
    <path d="M0 120 L48 70 L80 98 L128 48 L176 104 L214 76 L262 116 L320 84 L320 180 L0 180Z" fill="#fff" opacity=".22"/>
    <path d="M0 140 L60 96 L100 124 L150 82 L200 130 L246 104 L320 138 L320 180 L0 180Z" fill="${d}" opacity=".85"/>
    <path d="M150 82 L136 94 L146 92 L152 98 L160 90Z" fill="#fff" opacity=".85"/><path d="M60 96 L50 104 L58 103 L64 107Z" fill="#fff" opacity=".8"/>
    <rect y="150" width="320" height="30" fill="url(#${id}w)"/>
    <path d="M20 160 h50 M110 166 h70 M220 158 h60" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>
    <text x="115" y="84" font-size="58" text-anchor="middle" dominant-baseline="middle">${esc(c.emoji || '📗')}</text>
    ${label && c.no && c.no < 99 ? `<text x="215" y="58" font-size="26" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="middle" font-family="Inter,system-ui,sans-serif" opacity=".95">${c.no}</text>` : ''}
  </svg>`;
}

/** The home picture: a Norwegian fjord with a red cabin and the flag. */
export function fjordScene() {
  return `<svg class="fjord" viewBox="0 0 800 420" preserveAspectRatio="xMidYMid slice" role="img" aria-label="فيورد نرويجي وكوخ أحمر">
  <defs>
    <linearGradient id="fsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4ea"/><stop offset="1" stop-color="#e3f4fc"/></linearGradient>
    <linearGradient id="fwat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7fae"/><stop offset="1" stop-color="#0d4466"/></linearGradient>
    <linearGradient id="fm1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fc0d4"/><stop offset="1" stop-color="#7ea4bd"/></linearGradient>
    <linearGradient id="fm2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f86a6"/><stop offset="1" stop-color="#2f6585"/></linearGradient>
    <linearGradient id="fm3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d5e48"/><stop offset="1" stop-color="#1d4433"/></linearGradient>
  </defs>
  <rect width="800" height="420" fill="url(#fsky)"/>
  <circle cx="610" cy="96" r="70" fill="#fff6d6" opacity=".5"/><circle cx="610" cy="96" r="40" fill="#ffe08a"/>
  <path d="M-10 250 L90 140 L150 190 L250 90 L340 200 L420 130 L520 220 L610 150 L700 230 L810 160 L810 300 L-10 300Z" fill="url(#fm1)"/>
  <path d="M250 90 L222 122 L240 118 L252 128 L266 114 L282 120Z M420 130 L398 154 L414 150 L424 158 L436 148Z M610 150 L590 172 L604 168 L614 176 L624 166Z" fill="#fff"/>
  <path d="M-10 300 L60 210 L130 260 L210 190 L300 280 L300 330 L-10 330Z" fill="url(#fm2)"/>
  <path d="M520 290 L610 200 L690 250 L760 205 L810 230 L810 330 L520 330Z" fill="url(#fm2)"/>
  <path d="M210 190 L192 212 L206 208 L214 216 L226 204Z M610 200 L592 220 L606 216 L616 224 L628 212Z" fill="#fff" opacity=".9"/>
  <rect y="300" width="800" height="120" fill="url(#fwat)"/>
  <path d="M60 330 h120 M260 350 h160 M480 336 h110 M620 370 h130 M120 390 h90" stroke="#bfe6fa" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"/>
  <path d="M-10 420 L-10 340 Q120 318 260 336 Q330 346 360 372 L380 420Z" fill="url(#fm3)"/>
  <g transform="translate(140 300)">
    <ellipse cx="40" cy="44" rx="70" ry="8" fill="#000" opacity=".18"/>
    <rect x="0" y="6" width="80" height="38" fill="#c8102e"/>
    <rect x="58" y="6" width="22" height="38" fill="#9e0c24"/>
    <path d="M-8 8 L40 -24 L88 8Z" fill="#3b2b2b"/><path d="M40 -24 L88 8 L80 8 L40 -18Z" fill="#241a1a"/>
    <rect x="10" y="16" width="16" height="13" fill="#ffd977" stroke="#fff" stroke-width="2.5"/>
    <rect x="34" y="20" width="14" height="24" fill="#5a2a1d" stroke="#fff" stroke-width="2.5"/>
    <rect x="-2" y="42" width="84" height="3" fill="#fff"/>
  </g>
  <g transform="translate(270 238)">
    <rect x="0" y="0" width="3" height="100" fill="#e9eef2"/>
    <g transform="translate(3 2)"><rect width="44" height="32" fill="#ba0c2f"/><rect x="12" width="8" height="32" fill="#fff"/><rect y="12" width="44" height="8" fill="#fff"/><rect x="14" width="4" height="32" fill="#00205b"/><rect y="14" width="44" height="4" fill="#00205b"/></g>
  </g>
  <g fill="#e8eef0"><rect x="40" y="318" width="4" height="40"/><rect x="70" y="326" width="4" height="34"/></g>
  <g fill="#2f7a4d"><circle cx="42" cy="314" r="16"/><circle cx="72" cy="322" r="13"/></g>
  <g transform="translate(560 352)"><path d="M0 0 h70 l-12 14 h-48z" fill="#f4f1ea"/><rect x="30" y="-40" width="3" height="40" fill="#e9e3d6"/><path d="M33 -38 L60 -6 L33 -6Z" fill="#fff"/></g>
</svg>`;
}
