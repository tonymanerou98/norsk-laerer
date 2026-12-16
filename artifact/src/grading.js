// Automatic grading of objective exercises + basic offline writing checks.
import { gradeOpenAnswer, aiAvailable } from './ai.js';

export const norm = (s) => String(s ?? '')
  .toLowerCase()
  .replace(/[«»"“”„]/g, '')
  .replace(/[’`´]/g, "'")
  .replace(/\s+([.,!?;:])/g, '$1')
  .replace(/[.!?]+$/g, '')
  .replace(/\s+/g, ' ')
  .trim();

export function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[m][n];
}

function textMatch(answer, ex) {
  const a = norm(answer);
  const candidates = [ex.answer, ...(ex.accept || [])].map(norm);
  if (candidates.includes(a)) return { score: 1 };
  // tolerate tiny spelling slips on longer answers (not on single short words: gender/ending matter)
  let best = Infinity, bestC = candidates[0];
  for (const c of candidates) { const d = levenshtein(a, c); if (d < best) { best = d; bestC = c; } }
  if (bestC.length >= 12 && best <= Math.max(1, Math.floor(bestC.length * 0.06))) {
    return { score: 0.8, note_ar: 'إجابة قريبة جداً، لكن انتبه للإملاء: ' + ex.answer };
  }
  return { score: 0 };
}

/** Grade one exercise. Returns { score 0..1, correct, correct_answer, explain_ar, ... } */
export async function grade(ex, answer, { context = '' } = {}) {
  const base = { correct_answer: ex.answer, explain_ar: ex.explain_ar || '' };
  switch (ex.type) {
    case 'mcq':
    case 'tf':
      return { ...base, score: [ex.answer, ...(ex.accept || [])].map(norm).includes(norm(answer)) ? 1 : 0 };
    case 'fill':
    case 'translate':
    case 'order': {
      const r = textMatch(answer, ex);
      return { ...base, ...r };
    }
    case 'match': {
      const given = Array.isArray(answer) ? answer : [];
      const right = ex.pairs.filter((p, i) => norm(given[i]) === norm(p.ar)).length;
      return { ...base, correct_answer: ex.pairs.map((p) => `${p.no} = ${p.ar}`).join(' · '), score: right / ex.pairs.length };
    }
    case 'open': {
      const text = String(answer || '').trim();
      if (text.length < 2) return { ...base, correct_answer: ex.reference, score: 0, feedback_ar: 'لم تكتب إجابة.' };
      if (aiAvailable()) {
        try {
          const r = await gradeOpenAnswer({ question: ex.q, reference: ex.reference, answer: text, context });
          return { ...base, correct_answer: ex.reference, score: Math.max(0, Math.min(1, r.score)), feedback_ar: r.feedback_ar, corrected_answer: r.corrected_answer, language_errors: r.language_errors, ai: true };
        } catch { /* fall through to keyword grading */ }
      }
      const kws = ex.keywords || [];
      const t = norm(text);
      const hit = kws.filter((k) => k.split('|').some((alt) => t.includes(norm(alt)))).length;
      const score = kws.length ? Math.min(1, hit / Math.max(1, Math.ceil(kws.length * 0.6))) : 0.5;
      return { ...base, correct_answer: ex.reference, score, feedback_ar: `تصحيح تلقائي بالكلمات المفتاحية (${hit}/${kws.length}). قارن إجابتك بالإجابة النموذجية. للحصول على تصحيح ذكي مفصّل اسمح للصفحة باستعمال Claude.` };
    }
    default:
      return { ...base, score: 0 };
  }
}

// ---------------- Offline writing checker (used when AI is not configured) ----------------
const ADVERBIALS = ['i dag', 'i går', 'i morgen', 'nå', 'da', 'derfor', 'deretter', 'etterpå', 'senere', 'ofte', 'noen ganger', 'heldigvis', 'dessverre', 'kanskje', 'på mandag', 'i helga', 'om sommeren', 'om vinteren', 'før', 'først', 'til slutt', 'likevel', 'dessuten', 'i fjor', 'neste år', 'hver dag', 'i tillegg', 'samtidig', 'hjemme', 'her', 'der', 'i norge'];
const SUBJ = ['jeg', 'du', 'han', 'hun', 'vi', 'dere', 'de', 'man', 'det', 'den'];
const MODALS = ['kan', 'må', 'skal', 'vil', 'bør', 'kunne', 'måtte', 'skulle', 'ville', 'burde'];
const PREPS = ['i', 'på', 'etter', 'under', 'med', 'om', 'for', 'hver', 'neste', 'forrige', 'uten', 'blant', 'gjennom', 'mellom', 'før', 'ved', 'hos'];
const IRREG = new Set(['er', 'var', 'har', 'hadde', 'kan', 'vil', 'skal', 'må', 'bør', 'kunne', 'ville', 'skulle', 'måtte', 'gikk', 'fikk', 'kom', 'tok', 'så', 'ble', 'gjorde', 'sa', 'går', 'får', 'gjør', 'ser', 'sier', 'vet', 'satt', 'lå', 'sto', 'drakk', 'spiste', 'jobbet', 'bodde']);
const NOT_FINITE = new Set(['eller', 'over', 'under', 'etter', 'per', 'mer', 'der', 'her', 'hver', 'flere', 'andre', 'eldre', 'yngre', 'større', 'bedre', 'mindre', 'lærer', 'innvandrer', 'arbeider']);
const looksFinite = (w) => !!w && !NOT_FINITE.has(w) && !SUBJ.includes(w) && (IRREG.has(w) || (w.length > 3 && /(er|ar|or|ør|år|ur)$/.test(w)));
const SUBJUNCTIONS = ['fordi', 'at', 'hvis', 'når', 'som', 'selv om', 'mens', 'om', 'før', 'etter at', 'siden'];

export function basicWritingCheck(text) {
  const issues = [];
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  for (const s of sentences) {
    const low = s.toLowerCase();
    const words = low.replace(/[.,!?;:«»"]/g, '').split(/\s+/);
    // V2: fronted adverbial followed directly by subject
    for (const adv of ADVERBIALS) {
      if (low.startsWith(adv + ' ')) {
        const rest = low.slice(adv.length + 1).replace(/^,\s*/, '').split(/\s+/);
        if (SUBJ.includes(rest[0]) && rest[1] && !['og', 'eller', 'men'].includes(rest[1])) {
          issues.push({ original: s, rule: 'V2-regelen (inversjon)', tag: 'word_order', explanation_ar: `عندما تبدأ الجملة بـ «${adv}»، يجب أن يأتي الفعل في المكان الثاني قبل الفاعل: «${adv[0].toUpperCase() + adv.slice(1)} ${rest[1]} ${rest[0]} ...».` });
        }
        break;
      }
    }
    // modal + å
    for (let i = 0; i < words.length - 1; i++) {
      if (MODALS.includes(words[i]) && words[i + 1] === 'å') issues.push({ original: s, rule: 'Modalverb + infinitiv uten å', tag: 'verb_form', explanation_ar: `بعد الأفعال المساعدة مثل «${words[i]}» يأتي المصدر بدون «å».` });
      if (['er', 'var'].includes(words[i]) && /^(gå|spise|jobbe|lese|skrive|bo|reise|lære)$/.test(words[i + 1])) issues.push({ original: s, rule: 'Presens', tag: 'verb_form', explanation_ar: `لا نستخدم «${words[i]}» مع الفعل للتعبير عن المضارع. قل مثلاً «jeg ${words[i + 1]}r» بدلاً من «jeg ${words[i]} ${words[i + 1]}».` });
    }
    // ikke position in subordinate clauses: "fordi jeg har ikke" → "fordi jeg ikke har"
    for (const sj of SUBJUNCTIONS) {
      const re = new RegExp(`\\b${sj} (${SUBJ.join('|')}|[a-zæøå]+) (er|har|kan|vil|skal|må|liker|jobber|bor|var|hadde|ville|kunne) (ikke|aldri|alltid|også|ofte)\\b`);
      const m = low.match(re);
      if (m) issues.push({ original: s, rule: 'Leddsetning: ikke/adverb før verbet', tag: 'subordinate_clause', explanation_ar: `في الجملة التابعة (بعد «${sj}») يأتي «${m[3]}» قبل الفعل: «${sj} ${m[1]} ${m[3]} ${m[2]}».` });
    }
    // V2 after a fronted prepositional phrase: "I skolen elevene bruker …" → "I skolen bruker elevene …"
    if (PREPS.includes(words[0]) && !/\?$/.test(s) && !issues.some((x) => x.original === s && x.tag === 'word_order')) {
      for (let k = 2; k <= 4 && k + 1 < words.length; k++) {
        const subj = SUBJ.includes(words[k]) || /(ene|en|et|a)$/.test(words[k]);
        if (subj && !looksFinite(words[k]) && !looksFinite(words[k - 1]) && !SUBJUNCTIONS.includes(words[k - 1]) && looksFinite(words[k + 1])) {
          issues.push({ original: s, rule: 'V2-regelen (inversjon)', tag: 'word_order', explanation_ar: `الجملة تبدأ بعبارة «${words.slice(0, k).join(' ')}»، فيجب أن يأتي الفعل «${words[k + 1]}» في المكان الثاني قبل الفاعل «${words[k]}»: «${words.slice(0, k).join(' ')} ${words[k + 1]} ${words[k]} …».` });
          break;
        }
      }
    }
    // main clause: verb before ikke/aldri … ("de ikke konsentrerer" → "de konsentrerer ikke")
    {
      const re = new RegExp(`(?:^|\\b(?:og|men|så|eller) )(${SUBJ.join('|')}) (ikke|aldri|alltid|ofte|også) ([a-zæøå]+)`);
      const m = low.replace(/[.,!?;:«»"]/g, '').match(re);
      if (m && looksFinite(m[3])) issues.push({ original: s, rule: 'Helsetning: verbet før ikke/adverb', tag: 'word_order', explanation_ar: `في الجملة الرئيسية يأتي «${m[2]}» بعد الفعل المصرّف: «${m[1]} ${m[3]} ${m[2]}» وليس «${m[1]} ${m[2]} ${m[3]}». (في الجملة التابعة بعد fordi/at/hvis يكون العكس.)` });
    }
    if (/^[a-zæøå]/.test(s)) issues.push({ original: s, rule: 'Stor forbokstav', tag: 'punctuation', explanation_ar: 'الجملة تبدأ بحرف كبير.' });
    if (/\bet (stor|liten|ny|god|fin|dyr|billig|gammel)\s/.test(low)) issues.push({ original: s, rule: 'Adjektiv i intetkjønn', tag: 'adjective', explanation_ar: 'مع الأسماء المحايدة (et) نضيف -t للصفة: et stort hus, et godt råd, et nytt land. (gammel → gammelt)' });
    if (/\b(mange) (penger|vann|tid|snø|informasjon|arbeid)\b/.test(low)) issues.push({ original: s, rule: 'mange/mye', tag: 'other', explanation_ar: 'نستخدم «mye» مع الأشياء غير المعدودة (mye tid, mye penger) و«mange» مع المعدود (mange bøker).' });
  }
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const connectors = ['og', 'men', 'fordi', 'derfor', 'dessuten', 'likevel', 'først', 'deretter', 'til slutt', 'for eksempel', 'på den ene siden', 'på den andre siden', 'i tillegg', 'selv om', 'hvis', 'når', 'som', 'at'].filter((c) => new RegExp(`\\b${c}\\b`, 'i').test(text));
  return { issues, wordCount, sentenceCount: sentences.length, connectors };
}
