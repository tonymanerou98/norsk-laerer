// Norwegian text-to-speech with server-side caching.
// Provider order: Azure Neural (best Norwegian voices) → Google Cloud TTS → none (client uses browser nb-NO voice).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { db } from './db.js';

const AUDIO_DIR = path.join(config.dataDir, 'audio');

export function ttsProvider() {
  if (config.tts.azureKey && config.tts.azureRegion) return 'azure';
  if (config.tts.googleKey) return 'google';
  return 'browser';
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function azure(text, rate, voice) {
  const ssml = `<speak version="1.0" xml:lang="nb-NO"><voice name="${esc(voice || config.tts.azureVoice)}"><prosody rate="${rate}">${esc(text)}</prosody></voice></speak>`;
  const r = await fetch(`https://${config.tts.azureRegion}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': config.tts.azureKey,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'norsk-laerer',
    },
    body: ssml,
  });
  if (!r.ok) throw new Error(`Azure TTS ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return Buffer.from(await r.arrayBuffer());
}

async function google(text, rate, voice) {
  const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(config.tts.googleKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: 'nb-NO', name: voice || config.tts.googleVoice },
      audioConfig: { audioEncoding: 'MP3', speakingRate: rate },
    }),
  });
  if (!r.ok) throw new Error(`Google TTS ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const { audioContent } = await r.json();
  return Buffer.from(audioContent, 'base64');
}

/** Returns { file } path of an mp3, or null when only browser TTS is available. */
export async function synthesize(text, { slow = false, voice = '' } = {}) {
  text = String(text || '').trim().slice(0, 1500);
  if (!text) throw new Error('empty text');
  const provider = ttsProvider();
  if (provider === 'browser') return null;
  const key = crypto.createHash('sha256').update([provider, voice, slow ? 'slow' : 'normal', text].join('|')).digest('hex');
  const cached = db.prepare('SELECT file FROM tts_cache WHERE key = ?').get(key);
  if (cached && fs.existsSync(path.join(AUDIO_DIR, cached.file))) return { file: path.join(AUDIO_DIR, cached.file), provider };
  const audio = provider === 'azure'
    ? await azure(text, slow ? '-30%' : '0%', voice)
    : await google(text, slow ? 0.7 : 1.0, voice);
  const file = key + '.mp3';
  fs.writeFileSync(path.join(AUDIO_DIR, file), audio);
  db.prepare('INSERT OR REPLACE INTO tts_cache (key, file, provider) VALUES (?,?,?)').run(key, file, provider);
  return { file: path.join(AUDIO_DIR, file), provider };
}

export const VOICES = {
  azure: ['nb-NO-PernilleNeural', 'nb-NO-FinnNeural', 'nb-NO-IselinNeural'],
  google: ['nb-NO-Wavenet-A', 'nb-NO-Wavenet-B', 'nb-NO-Wavenet-C', 'nb-NO-Wavenet-D', 'nb-NO-Wavenet-E'],
};
