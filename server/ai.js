// AI teacher functions powered by Claude (Anthropic SDK).
// Every function returns validated JSON or throws AiUnavailable so callers can fall back.
import Anthropic from '@anthropic-ai/sdk';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';

export class AiUnavailable extends Error {}

const profileDir = path.join(os.homedir(), '.config', 'anthropic');
export const aiAvailable = () => config.ai.enabled && (config.ai.hasKey || fs.existsSync(profileDir));

let client = null;
const getClient = () => (client ??= new Anthropic({ maxRetries: 2, timeout: 120_000 }));

const TEACHER_SYSTEM = `أنت معلم لغة نرويجية (بوكمول) خبير ومتعاطف، تعلّم طالباً عربياً يستعد لامتحان Norskprøven بمستوى B1–B2.
You are an expert, patient Norwegian (Bokmål) teacher for an Arabic-speaking adult preparing for the Norwegian B1–B2 exam (Norskprøven).
Rules:
- Norwegian is always correct, natural Bokmål (standard written form, e.g. "jenta/jenten" both accepted, prefer common forms).
- All explanations to the student are in clear Modern Standard Arabic, short sentences, with Norwegian examples.
- Teach WHY: name the rule (e.g. V2-regelen, inversjon, samsvarsbøyning) and explain it simply in Arabic.
- Be encouraging but honest. Never invent facts about the official exam; generated tasks are practice material, not official questions.
- Arabic text must be natural, not word-by-word.`;

function hashKey(kind, payload) {
  return crypto.createHash('sha256').update(kind + '\u0000' + config.ai.model + '\u0000' + JSON.stringify(payload)).digest('hex');
}

/**
 * Call Claude and get JSON matching `schema` (structured outputs).
 * cache=true stores the result in ai_cache (for deterministic content such as translations).
 */
export async function aiJSON(kind, { system = TEACHER_SYSTEM, prompt, schema, effort = 'medium', maxTokens = 16000, cache = false, history = null }) {
  if (!aiAvailable()) throw new AiUnavailable('AI is not configured');
  const key = cache ? hashKey(kind, { prompt, schema }) : null;
  if (key) {
    const row = db.prepare('SELECT value FROM ai_cache WHERE key = ?').get(key);
    if (row) return JSON.parse(row.value);
  }
  const messages = history ? [...history, { role: 'user', content: prompt }] : [{ role: 'user', content: prompt }];
  let response;
  try {
    response = await getClient().beta.messages.create({
      model: config.ai.model,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      output_config: { effort, format: { type: 'json_schema', schema } },
      messages,
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AiUnavailable('مفتاح Claude API غير صالح أو بدون صلاحية');
    } else if (err instanceof Anthropic.RateLimitError) {
      throw new AiUnavailable('تم تجاوز حد الاستخدام مؤقتاً، حاول بعد دقيقة');
    } else if (err instanceof Anthropic.APIConnectionError) {
      throw new AiUnavailable('تعذر الاتصال بخدمة الذكاء الاصطناعي');
    } else if (err instanceof Anthropic.APIError) {
      throw new AiUnavailable('خطأ من خدمة الذكاء الاصطناعي: ' + (err.status || '') + ' ' + (err.message || '').slice(0, 200));
    }
    throw new AiUnavailable(String(err?.message || err).slice(0, 200));
  }
  if (response.stop_reason === 'refusal') throw new AiUnavailable('رفض النموذج هذا الطلب');
  if (response.stop_reason === 'max_tokens') throw new AiUnavailable('الإجابة كانت أطول من المسموح، جرّب نصاً أقصر');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { throw new AiUnavailable('تعذّر قراءة إجابة الذكاء الاصطناعي'); }
  if (key) db.prepare('INSERT OR REPLACE INTO ai_cache (key, kind, value) VALUES (?,?,?)').run(key, kind, JSON.stringify(data));
  return data;
}

// ---------- JSON schema helpers ----------
const S = (type, extra = {}) => ({ type, ...extra });
const str = S('string');
const num = S('number');
const obj = (props) => ({ type: 'object', properties: props, required: Object.keys(props), additionalProperties: false });
const arr = (items) => ({ type: 'array', items });

const exerciseSchema = obj({
  type: S('string', { enum: ['mcq', 'fill', 'tf', 'order', 'translate'] }),
  q: str, q_ar: str,
  options: arr(str),
  answer: str,
  accept: arr(str),
  explain_ar: str,
  tag: str,
});

// ---------- teacher functions ----------

export async function correctWriting({ task, text, level = 'B1' }) {
  const schema = obj({
    score: num,
    cefr: S('string', { enum: ['A1', 'A2', 'A2+', 'B1', 'B1+', 'B2', 'B2+', 'C1'] }),
    criteria: obj({ task: num, vocabulary: num, grammar: num, structure: num, coherence: num }),
    criteria_comments_ar: obj({ task: str, vocabulary: str, grammar: str, structure: str, coherence: str }),
    corrections: arr(obj({
      original: str, corrected: str, corrected_ar: str,
      explanation_ar: str, cause_ar: str, rule: str,
      tag: S('string', { enum: ['word_order', 'verb_tense', 'verb_form', 'noun_form', 'gender', 'adjective', 'preposition', 'pronoun', 'possessive', 'spelling', 'vocabulary', 'connectors', 'punctuation', 'subordinate_clause', 'passive', 'other'] }),
    })),
    strengths_ar: arr(str),
    improve_ar: arr(str),
    corrected_text: str,
    b2_version: str,
    b2_version_ar: str,
    b2_notes_ar: arr(str),
    summary_ar: str,
  });
  const prompt = `Evaluate and correct this Norwegian text written by an Arabic-speaking learner (target level ${level}).

TASK GIVEN TO THE STUDENT:
${task}

STUDENT TEXT:
"""
${text}
"""

Instructions:
1. Find EVERY grammatical, spelling, word-order, preposition and vocabulary error. One entry per error sentence/phrase in "corrections": "original" = the student's exact sentence or phrase, "corrected" = corrected version, "corrected_ar" = Arabic translation of the corrected sentence, "explanation_ar" = why it is wrong (in Arabic, name the rule simply), "cause_ar" = in Arabic, the likely reason THIS learner made the mistake (e.g. transfer from Arabic word order or grammar, confusion with English, over-generalising a Norwegian rule, a spelling-by-ear habit) and a short tip to avoid it, "rule" = short Norwegian rule name (e.g. "V2-regelen", "inversjon", "adjektiv samsvarsbøyning").
2. Score each criterion 0–10 (task fulfilment, vocabulary, grammar, sentence structure, coherence/cohesion) with Arabic comments. "score" = overall 0–100.
3. Estimate the CEFR level honestly in the Norskprøven scale (A2, B1, B2...).
4. "corrected_text" = the student's text with minimal corrections only.
5. "b2_version" = a rewritten model text at B2 level that keeps the student's ideas, using richer connectors (dessuten, derimot, likevel, på den ene siden...), varied sentence structure and precise vocabulary. "b2_version_ar" = its Arabic translation. "b2_notes_ar" = 3–6 notes explaining in Arabic what makes the rewrite B2.
6. strengths_ar / improve_ar: concrete points in Arabic. summary_ar: 2–3 encouraging sentences in Arabic.
If the text is empty or not Norwegian, score 0 and explain in summary_ar.`;
  return aiJSON('writing', { prompt, schema, effort: 'high', maxTokens: 24000 });
}

export async function gradeOpenAnswer({ question, reference, answer, context = '' }) {
  const schema = obj({ score: num, correct: S('boolean'), corrected_answer: str, feedback_ar: str, language_errors: arr(obj({ original: str, corrected: str, explanation_ar: str })) });
  const prompt = `Grade a learner's short written answer to a Norwegian comprehension/language question.
${context ? `CONTEXT (text the question is about):\n"""${context.slice(0, 6000)}"""\n` : ''}QUESTION: ${question}
MODEL ANSWER / KEY POINTS: ${reference}
STUDENT ANSWER: ${answer}

score: 0..1 for content (does the answer show understanding?). correct = score >= 0.6.
corrected_answer: the student's answer rewritten in correct Norwegian.
feedback_ar: short Arabic feedback: what was right/missing and why.
language_errors: grammar/spelling errors in the student's answer (may be empty).`;
  return aiJSON('grade', { prompt, schema, effort: 'low', maxTokens: 4000 });
}

export async function translateText({ text, purpose = 'reading' }) {
  const schema = obj({
    sentences: arr(obj({ no: str, ar: str })),
    vocabulary: arr(obj({ word: str, ar: str, note_ar: str })),
    expressions: arr(obj({ expression: str, ar: str, explanation_ar: str, example: str })),
    summary_ar: str,
  });
  const prompt = `Translate this Norwegian ${purpose} text into natural Arabic, sentence by sentence (keep the original sentence in "no").
The text may come from OCR and contain small OCR errors: silently correct obvious OCR errors in "no".
Then list up to 15 important B1–B2 words (base form, with en/ei/et for nouns and å for verbs) with Arabic meaning,
and the idiomatic expressions with an Arabic explanation and an everyday example sentence. summary_ar: 2–3 sentence summary in Arabic.

TEXT:
"""
${text.slice(0, 12000)}
"""`;
  return aiJSON('translate', { prompt, schema, effort: 'low', maxTokens: 16000, cache: true });
}

export async function explainDifferently({ topic, explanation, mistake = '' }) {
  const schema = obj({ explanation_ar: str, analogy_ar: str, steps_ar: arr(str), examples: arr(obj({ no: str, ar: str, note_ar: str })), mini_check: arr(obj({ q: str, answer: str })) });
  const prompt = `The student did not understand this explanation of "${topic}":
"""${explanation}"""
${mistake ? `Their recent mistake: ${mistake}\n` : ''}Explain it again in a DIFFERENT way in Arabic: simpler words, a comparison to Arabic grammar or daily life where helpful (analogy_ar),
a step-by-step recipe (steps_ar), 4 graded Norwegian examples with Arabic translation, and 3 tiny self-check questions (q in Norwegian, with answer).`;
  return aiJSON('explain', { prompt, schema, effort: 'medium', maxTokens: 6000 });
}

export async function generateExercises({ topic, description = '', level = 'B1', count = 6, mistakes = [] }) {
  const schema = obj({ exercises: arr(exerciseSchema) });
  const prompt = `Create ${count} new practice exercises for an Arabic-speaking learner at level ${level}.
Topic / grammar tag: ${topic}. ${description}
${mistakes.length ? `The learner recently made these mistakes (target them):\n${mistakes.map((m) => '- ' + m).join('\n')}\n` : ''}
Use a mix of types:
- "mcq": q = sentence/question in Norwegian with ___ where relevant, options = 3–4 choices, answer = the correct option text exactly.
- "fill": q contains one ___ gap, answer = the word(s) for the gap, accept = other acceptable answers.
- "tf": q = statement in Norwegian, options = ["Riktig","Galt"], answer = "Riktig" or "Galt".
- "order": options = the words shuffled, answer = the correct sentence.
- "translate": q_ar holds an Arabic sentence, q = "Oversett til norsk", answer = best Norwegian translation, accept = other correct versions.
For every exercise: q_ar = Arabic instruction/translation, explain_ar = clear Arabic explanation of the rule, tag = "${topic}".
Empty arrays where not used (options for fill/translate, accept for mcq/tf).`;
  return aiJSON('exercises', { prompt, schema, effort: 'medium', maxTokens: 12000 });
}

export async function lessonFromText({ title, text }) {
  const schema = obj({
    summary_ar: str,
    vocab: arr(obj({ no: str, ar: str, emoji: str, ex: str, ex_ar: str })),
    expressions: arr(obj({ no: str, ar: str, ex: str, ex_ar: str })),
    exercises: arr(exerciseSchema),
  });
  const prompt = `Build study material from this textbook section "${title}" for an Arabic-speaking B1 learner.
Summary in Arabic (4–6 sentences), 10–15 key words (with en/ei/et or å; a fitting emoji; example sentence + Arabic),
key expressions, and 6 comprehension/vocabulary exercises about the text (types mcq, tf, fill; tag "reading" or a grammar tag).
OCR text (may contain OCR noise; ignore garbage lines):
"""
${text.slice(0, 14000)}
"""`;
  return aiJSON('lesson', { prompt, schema, effort: 'medium', maxTokens: 16000, cache: true });
}

export async function teacherReply({ history, message, profile }) {
  const schema = obj({ reply: str, norwegian_examples: arr(obj({ no: str, ar: str })), suggested_action: S('string', { enum: ['none', 'grammar', 'lesson', 'flashcards', 'writing', 'reading', 'pronunciation', 'exam'] }), suggested_ref: str });
  const system = `${TEACHER_SYSTEM}

You are now chatting with the student inside their learning platform. Student profile (JSON): ${JSON.stringify(profile)}.
Answer in Arabic unless the student writes Norwegian and asks for Norwegian practice; then reply in simple Norwegian with an Arabic translation in brackets.
If they write Norwegian, gently correct mistakes (show wrong → right, and why in Arabic).
Keep replies focused (max ~200 words), use Markdown-free plain text with line breaks.
suggested_action/suggested_ref: optionally point to a platform section (e.g. grammar topic id like "v2" or lesson id like "4.1"); else "none" and "".`;
  return aiJSON('chat', { system, prompt: message, history, schema, effort: 'low', maxTokens: 4000 });
}

export async function pronunciationFeedback({ target, heard }) {
  const schema = obj({ score: num, feedback_ar: str, problem_sounds: arr(obj({ sound: str, tip_ar: str })) });
  const prompt = `A learner tried to say the Norwegian phrase: "${target}". Speech recognition heard: "${heard}".
score 0..1 for how close it is. Explain in Arabic which words/sounds probably went wrong (think of typical Arabic-speaker issues: y/u/ø vowels, kj/sj/skj, long vs short vowels, silent letters, stress) and give tips.`;
  return aiJSON('pron', { prompt, schema, effort: 'low', maxTokens: 3000 });
}
