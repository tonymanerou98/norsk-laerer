// Claude artifact capabilities (db, user, sample, tts, dictation), resolved once at boot.
export const caps = { db: null, user: null, sample: null, tts: null, dictation: null, ready: false };

const use = (name) => (window.claude?.use ? window.claude.use(name).catch(() => null) : Promise.resolve(null));
const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), ms))]);

/** Resolve every capability; those that take too long keep resolving in the background. */
export async function initCaps() {
  const names = ['db', 'user', 'sample', 'tts', 'dictation'];
  await Promise.all(names.map(async (n) => {
    const p = use(n);
    p.then((v) => { if (v) caps[n] = v; });
    const v = await within(p, n === 'db' || n === 'user' ? 20000 : 8000);
    if (v) caps[n] = v;
  }));
  caps.ready = true;
  return caps;
}

// flags set when the viewer refuses a feature: never ask again in this view
export const refused = { sample: false, tts: false, dictation: false };
