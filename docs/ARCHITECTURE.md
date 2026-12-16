# Norsk Lærer – Architecture & Teaching Design

## 1. Source book analysis

Course book: *God i norsk 2 – Tekstbok B1* (Aschehoug, 2018). The book itself is **not** part of this
repository: each learner imports their own copy as a PDF. Scanned PDFs have no text layer, so the
platform OCRs each page (Tesseract, Norwegian model). All lesson texts in `content/` are original
texts written for this platform on the book's themes; only page references point to the book.

* 15 chapters (themes) with 75 numbered sections. Each chapter ends with an *Ordliste*.
* Book pp. 224–241: *Minigrammatikk* (grammar summary). Book pp. 242–: alphabetical word list.
* PDF page ≠ printed page: a PDF may have extra cover pages or missing/duplicated pages, so the
  offset can vary through the book. The curriculum stores the **printed page**, so references match the
  physical book. The page viewer maps printed pages to PDF pages.

Each chapter has one main grammar focus (the book's own progression):

| Ch | Theme | Grammar focus |
|----|-------|---------------|
| 1 | Det flerkulturelle Norge | Nouns: inflection, definite/indefinite use |
| 2 | Veien til arbeid | Verbs: infinitive ± å, past vs. perfect, reflexive verbs, future |
| 3 | Barn og ungdom | Possessives (sin/hans), imperative, jo, man |
| 4 | Livets gang | V2 word order, conjunctions |
| 5 | Bolig og privatøkonomi | både–og / verken–eller, adjective agreement, subordinate clauses |
| 6 | Skole og utdanning | Adjective comparison |
| 7 | Jobbsøking | Indirect questions |
| 8 | I arbeid | Adverbs |
| 9 | Helse og livsstil | Det-sentences (presenting, cleft) |
| 10 | Klima og miljø | Prepositions (place, time, verb phrases) |
| 11 | Velferd | Passive voice (s-passive, bli-passive) |
| 12 | Menneskerettigheter | noen/noe, mange/mye, alle/all/alt |
| 13 | Medier | Text cohesion: connectors |
| 14 | Norges historie | Present vs. past tense systems |
| 15 | Kultur | Present participle |

## 2. Learning structure

```
Diagnostic test ─► level A1/A2/B1/B2 + weak topics
        │
        ▼
Learning path: 15 chapters × sections (= lessons, with book page refs)
   lesson = overview (AR) → vocabulary (picture, audio, pronunciation, AR, example)
          → expressions → book text (OCR + page image + AI translation)
          → grammar link → exercises (auto-graded + AI-graded) → speaking task
   gate: next lesson unlocks when ALL lesson exercises are answered and the average is ≥ 70 %
        │
Parallel tracks: Grammar course (15+ topics, diagrams) · Reading B1→B2 ·
                 Writing tasks (exam-style) · Pronunciation lab · Flashcards (SRS)
        │
Exam simulations: B1/B2 reading (timed, auto-graded) · B1/B2 writing (timed, AI-graded)
```

## 3. Application architecture

* **Backend:** Node.js 20+, Express, SQLite (better-sqlite3, one file `data/app.db`).
* **Auth:** bcrypt password hashes. Random 256-bit session token in an httpOnly SameSite=Lax
  cookie; only its SHA-256 is stored. Login is rate-limited.
* **AI:** Anthropic Claude (official SDK), with structured JSON outputs for writing corrections,
  open-answer grading, translation, alternative explanations, extra exercises and teacher chat.
  Results are cached in `ai_cache`. Without a key, the platform falls back to a rule-based writing
  checker and pre-written content.
* **TTS:** provider chain Azure Neural (nb-NO) → Google Cloud TTS (nb-NO) → browser
  `speechSynthesis` (nb-NO voice). Server audio is cached as MP3 files.
* **Images:** emoji pictograms (offline, always shown) + real photos from Wikipedia/Wikimedia
  (no key) or Pexels (optional key), cached per word. Grammar diagrams are generated SVG/HTML.
  The original book page image is shown next to each lesson text.
* **PDF pipeline:** upload → `pdftoppm` renders pages → `tesseract -l nor` OCR → page
  text and image saved → section detection (`N.N Title`) → pages linked to lessons.
* **Frontend:** dependency-free SPA (ES modules), Arabic RTL UI with LTR Norwegian spans,
  responsive CSS (mobile/tablet/desktop).

### Database tables

`users, sessions, progress, attempts, mistakes, cards, writings, exam_sessions,
chat_messages, books, book_pages, ai_cache, tts_cache, image_cache, events`

## 4. Teaching system ("personal teacher")

* **Every answer is logged** (`attempts`) with a grammar/skill tag. Wrong answers create a
  `mistakes` entry with an Arabic explanation.
* **Mastery per tag** is an exponential moving average of correctness.
  Weak = mastery < 0.6 after ≥ 3 attempts.
* **Repeated mistakes:** after 3 or more open mistakes on the same tag within 14 days, the
  teacher assigns a *remedial set*: bank exercises for that tag plus AI-generated ones. The tag stays
  "required" until 80 % of the set is correct.
* **Explain differently:** each grammar point has a second, simpler Arabic explanation. With AI, a
  new explanation is generated from the student's own mistake.
* **Gating:** a lesson completes only when all its exercises are answered with ≥ 70 % average.
* **Spaced repetition** (SM-2) for saved words. Due cards appear in the daily plan.
* **Daily plan** = due cards + current lesson + weakest topic drill + reading/writing at level.
* **Level estimate** combines the diagnostic, exam results and writing CEFR estimates.
