import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Minimal .env loader (no dependency). Existing environment variables win.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const env = process.env;
export const config = {
  port: Number(env.PORT || 3000),
  dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
  secureCookies: env.SECURE_COOKIES === 'true',
  allowRegistration: env.ALLOW_REGISTRATION !== 'false',
  ai: {
    // Credentials are resolved by the Anthropic SDK (ANTHROPIC_API_KEY, or an `ant auth login` profile).
    enabled: env.AI_DISABLED !== 'true',
    model: env.AI_MODEL || 'claude-opus-5-5',
    hasKey: Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE),
  },
  tts: {
    azureKey: env.AZURE_SPEECH_KEY || '',
    azureRegion: env.AZURE_SPEECH_REGION || '',
    azureVoice: env.AZURE_TTS_VOICE || 'nb-NO-PernilleNeural',
    googleKey: env.GOOGLE_TTS_API_KEY || '',
    googleVoice: env.GOOGLE_TTS_VOICE || 'nb-NO-Wavenet-A',
  },
  images: {
    pexelsKey: env.PEXELS_API_KEY || '',
    wikimedia: env.WIKIMEDIA_IMAGES !== 'false',
  },
  ocr: {
    tesseract: env.TESSERACT_BIN || 'tesseract',
    pdftoppm: env.PDFTOPPM_BIN || 'pdftoppm',
    dpi: Number(env.OCR_DPI || 200),
    concurrency: Number(env.OCR_CONCURRENCY || 2),
  },
};

for (const d of ['', 'audio', 'books', 'uploads']) fs.mkdirSync(path.join(config.dataDir, d), { recursive: true });
