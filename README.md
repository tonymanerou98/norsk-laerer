# Norsk Lærer 🇳🇴 – معلّمك الشخصي للنرويجية (B1–B2)

منصة تعليمية كاملة لتعلّم النرويجية من A2 إلى B2 بشرح عربي، مبنية على كتاب **God i norsk 2 – Tekstbok B1**.
فيها مسار دروس مرتبط بصفحات الكتاب، وقواعد مع رسوم توضيحية، وقراءة، وكتابة يصحّحها الذكاء الاصطناعي،
ونطق بصوت نرويجي حقيقي، وبطاقات مراجعة متباعدة، وقاموس، وامتحانات تجريبية بتوقيت، ومعلّم يتابع أخطاءك.

*English summary at the end.*

---

## ١) التشغيل لأول مرة

تحتاج **Node.js 22** أو أحدث.

```bash
# أدوات معالجة الـ PDF والـ OCR (لاستخراج صفحات الكتاب)
# Ubuntu / Debian:
sudo apt install poppler-utils tesseract-ocr tesseract-ocr-nor
# macOS:  brew install poppler tesseract tesseract-lang

npm install
cp .env.example .env      # ثم عدّل القيم (انظر القسم ٢)
npm start                 # افتح http://localhost:3000
```

أنشئ حسابك من صفحة الدخول، ثم ابدأ **اختبار تحديد المستوى**. بعد ذلك ضع
`ALLOW_REGISTRATION=false` في `.env` حتى لا يستطيع أحد غيرك إنشاء حساب.

### استيراد الكتاب
إما من داخل الموقع: **الكتاب (PDF) ← رفع ومعالجة**، أو من الطرفية:

```bash
npm run import-book -- "/path/to/God i norsk.pdf" "God i norsk B1 – Tekstbok"
```

المعالجة تحوّل كل صفحة إلى صورة ونص (OCR بالنرويجية)، وتتعرف على أرقام صفحات الكتاب المطبوعة،
فتظهر الصفحات المناسبة داخل كل درس في تبويب «صفحات الكتاب». الـ 259 صفحة تأخذ بضع دقائق.
الكتاب يبقى على جهازك فقط في مجلد `data/` (ولا يُرفع إلى git).

---

## ٢) الخدمات الخارجية – ماذا تحتاج أن تضبط بالضبط؟

كل شيء يعمل بدون أي مفتاح، **ما عدا** الميزات المذكورة أدناه. صفحة **الإعدادات** في الموقع تعرض حالة كل خدمة.

| الخدمة | ماذا تضع في `.env` | ماذا تفعل | بدونها |
|---|---|---|---|
| **Claude** (المعلم الذكي) | نفّذ `ant auth login` مرة واحدة على الجهاز، أو `ANTHROPIC_API_KEY=...` | تصحيح الكتابة الكامل (كل خطأ، سببه، درجات المعايير، المستوى، نسخة B2)، تصحيح الإجابات المفتوحة، المحادثة مع المعلم، تمارين جديدة تستهدف أخطاءك، ترجمة أي نص، «اشرح بطريقة أخرى» المخصص، تحويل صفحات الكتاب إلى دروس | التمارين المغلقة تُصحَّح بالكامل مع الشرح العربي؛ الكتابة تحصل على «فحص أساسي» (V2، ikke، الصفات، أدوات الربط، الطول) مع نموذج إجابة؛ المحادثة متوقفة |
| **صوت نرويجي حقيقي** | `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (مثل `westeurope`)، **أو** `GOOGLE_TTS_API_KEY` | صوت بشري طبيعي (nb-NO) لكل كلمة وجملة ونص، عادي وبطيء. الملفات تُحفظ مؤقتاً فلا تُدفع مرتين | يُستعمل صوت المتصفح (nb-NO). جودته تعتمد على جهازك، وبعض الأجهزة لا تملك صوتاً نرويجياً |
| **صور** (اختياري) | `PEXELS_API_KEY` | صور أكثر للمفردات | صور من Wikipedia/Commons، أو رمز تعبيري |

### Claude – التفاصيل
* **الطريقة الأسهل:** ثبّت أداة `ant` ثم نفّذ `ant auth login` (تسجيل دخول من المتصفح، بلا مفتاح). الخادم يقرأ الدخول تلقائياً.
  أو أنشئ مفتاحاً في <https://console.anthropic.com> وضعه في `ANTHROPIC_API_KEY`.
* إذا كنت تستعمل Claude Code على نفس الجهاز ونبّهك أن تسجيل دخوله `/login` سينتهي أو انتهى، نفّذ `/login` أولاً
  **قبل** `ant auth login`. وإلا قد ينتقل Claude Code بلا سؤال إلى تسجيل الدخول الجديد، فيُرسل المحادثة إلى منظمة Console وتُحتسب عليها.
* النموذج: `claude-opus-5-5` (يمكن تغييره بـ `AI_MODEL`). الاستعمال يُحتسب على حسابك في Anthropic.
  كل نتيجة تُحفظ مؤقتاً (نفس النص لا يُصحَّح مرتين).
* فعّلتُ **الاحتياط من جهة الخادم** (`fallbacks: "default"`): إذا رفض النموذج طلباً لأسباب أمان، يعيد الخادم المحاولة تلقائياً على نموذج بديل مناسب.

### Azure Speech (موصى به للصوت)
1. في <https://portal.azure.com> أنشئ مورد **Speech** (الطبقة المجانية F0 تكفي: 500 ألف حرف شهرياً).
2. انسخ **Key 1** و**Region** إلى `AZURE_SPEECH_KEY` و`AZURE_SPEECH_REGION`.
3. الأصوات المتاحة: `nb-NO-PernilleNeural` (افتراضي)، `nb-NO-FinnNeural`، `nb-NO-IselinNeural`، ويمكن اختيارها من الإعدادات.

### Google TTS (بديل)
فعّل **Cloud Text-to-Speech API** في مشروع Google Cloud، وأنشئ API key مقيّداً بهذه الخدمة، وضعه في `GOOGLE_TTS_API_KEY`.

### الميكروفون والتعرّف على الكلام
تمارين «قلها» تستعمل التعرّف على الكلام في المتصفح (nb-NO)، ويعمل في **Chrome أو Edge**. تسجيل صوتك ومقارنته بالنموذج يعمل في كل المتصفحات.
الميكروفون يتطلب `localhost` أو **HTTPS**.

---

## ٣) الاستعمال على الهاتف
* في نفس الشبكة: شغّل الخادم على الكمبيوتر وافتح `http://<عنوان-الكمبيوتر>:3000` من الهاتف. الميكروفون لن يعمل بدون HTTPS.
* أو انشره على خادم (VPS) خلف HTTPS (Caddy/Nginx)، وضع `SECURE_COOKIES=true` و`ALLOW_REGISTRATION=false`.
* النسخ الاحتياطي: انسخ مجلد `data/` (قاعدة البيانات `app.db` والكتاب والأصوات).

---

## ٤) كيف تدرس كل يوم (30–60 دقيقة)
1. افتح **لوحة التحكم ← خطة اليوم**. المعلم يرتّبها: التمارين الإلزامية للأخطاء المتكررة، ثم البطاقات المستحقة، ثم الدرس التالي، ثم القواعد والقراءة، وكتابة نص كل يومين إلى ثلاثة.
2. **الدرس:** اقرأ النص واستمع إليه (اضغط أي جملة)، ثم المفردات (أضفها إلى البطاقات)، ثم التعابير وصفحات الكتاب، ثم **التمارين**. الدرس التالي يُفتح عندما تحلّ كل التمارين بمتوسط **70%** أو أكثر.
3. كل خطأ يُحفظ في **أخطائي**. عند **3 أخطاء** في نفس الموضوع خلال أسبوعين تظهر **تمارين إضافية إلزامية**.
4. مرة في الأسبوع: **امتحان تجريبي** بتوقيت (قراءة وكتابة، B1 أو B2). هذه امتحانات تدريبية تشبه بنية Norskprøven، وليست رسمية.

---

## ٥) محتوى المنصة
* **15 فصلاً / 73 درساً**. كل درس يتبع الفصل وأرقام صفحات الكتاب، وفيه نص أصلي مكتوب للمنصة (ليس نسخاً من الكتاب) مع ترجمة كل جملة، ومفردات بصور ونطق ومقاطع ونبر، وتعابير، وتمارين.
* **23 موضوع قواعد** بشرح عربي، وشرح بديل، ورسوم (جداول، محور زمني، مخطط V2، صور حروف الجر)، وأخطاء العرب الشائعة، وتمارين.
* **8 نصوص قراءة** (A2–B2) و**10 مهام كتابة** (رسالة، شكوى، طلب، رأي، مقارنة، إيجابيات وسلبيات، حجاج، نص طويل) مع نماذج إجابات.
* **6 امتحانات تجريبية** (نصوصها لا تظهر في التدريب). **اختبار تحديد مستوى** من 28 سؤالاً.
* **مختبر نطق** (y/u/o/ø/æ/å، الصوائت الطويلة والقصيرة، kj/sj، rs، الحروف الصامتة، النبر، النغمة) مع أزواج تمييز وتمرين ظل.
* **قاموس** فيه نحو 990 كلمة (نرويجي ↔ عربي)، و**بطاقات** بنظام SM-2.

## ٦) للمطوّر
```bash
npm test          # اختبارات الـ API والمحتوى (كل تمرين يُصحَّح بإجابته الصحيحة)
npm run dev       # إعادة تشغيل تلقائية
```
البنية: `server/` (Express 5 + SQLite)، `public/` (واجهة بلا إطار عمل، RTL)، `content/` (المنهج بصيغة JSON)، `docs/ARCHITECTURE.md`.

---

## English summary

A self-hosted Norwegian (B1–B2) learning platform with Arabic explanations, built around *God i norsk 2 – Tekstbok B1*.

**Setup.** Install Node 22+, `poppler-utils`, `tesseract-ocr` and `tesseract-ocr-nor`. Then run `npm install`, `cp .env.example .env` and `npm start`, and open http://localhost:3000. Register your account, then set `ALLOW_REGISTRATION=false`.

**Import the book** in the UI (Books → upload) or with:

```bash
npm run import-book -- book.pdf "Title"
```

**Optional services:**

* **Claude.** Run `ant auth login` once on the machine (no key to manage), or set `ANTHROPIC_API_KEY`. This enables full writing correction, open-answer grading, the teacher chat, generated practice, translation and book-to-lesson.
  * If Claude Code on the same machine warns that its own `/login` is expiring or has ended, run `/login` there *before* `ant auth login`. Otherwise Claude Code can switch to that sign-in without asking, which sends the conversation so far to the Console organization and bills it there.
  * The model is `claude-opus-5-5`. Server-side refusal fallbacks (`fallbacks: "default"`) are enabled.
* **Text-to-speech.** Set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`, or `GOOGLE_TTS_API_KEY`, for natural nb-NO voices. Without them, the browser's `speechSynthesis` is used.
* **Pictures.** Set `PEXELS_API_KEY` for more photos. Wikipedia/Commons is used by default.

Without Claude, all closed exercises are graded with Arabic explanations, and writing gets a rule-based basic check plus a model answer.

Data (SQLite database, book pages, audio cache) lives in `data/`, which is git-ignored. The book is copyrighted and stays on your machine.
