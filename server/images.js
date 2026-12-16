// Picture lookup for vocabulary: Pexels (optional key) → Wikipedia lead image → Wikimedia Commons search.
// Results are cached; the user can skip to the next candidate if a picture does not fit.
import { config } from './config.js';
import { db } from './db.js';

const UA = 'NorskLaerer/1.0 (self-hosted language learning app)';

async function getJSON(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

async function pexels(q) {
  if (!config.images.pexelsKey) return [];
  const d = await getJSON(`https://api.pexels.com/v1/search?per_page=5&query=${encodeURIComponent(q)}`, { Authorization: config.images.pexelsKey });
  return (d.photos || []).map((p) => ({ url: p.src.medium, credit: `Foto: ${p.photographer} / Pexels`, link: p.url }));
}

async function wikipedia(q) {
  const d = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&prop=pageimages&piprop=thumbnail&pithumbsize=480&redirects=1&titles=${encodeURIComponent(q)}`);
  return Object.values(d.query?.pages || {}).filter((p) => p.thumbnail).map((p) => ({
    url: p.thumbnail.source, credit: 'Wikipedia / Wikimedia Commons', link: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title)}`,
  }));
}

async function commons(q) {
  const d = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url&iiurlwidth=480`);
  return Object.values(d.query?.pages || {}).sort((a, b) => a.index - b.index).filter((p) => p.imageinfo?.[0]?.thumburl).map((p) => ({
    url: p.imageinfo[0].thumburl, credit: 'Wikimedia Commons', link: p.imageinfo[0].descriptionurl,
  }));
}

/** Returns a list of candidate pictures for an English search term. */
export async function findImages(query) {
  query = String(query || '').trim().slice(0, 80);
  if (!query) return [];
  const key = 'img:' + query.toLowerCase();
  const row = db.prepare('SELECT value FROM image_cache WHERE key = ?').get(key);
  if (row) return JSON.parse(row.value);
  const results = [];
  for (const fn of [pexels, ...(config.images.wikimedia ? [wikipedia, commons] : [])]) {
    try { results.push(...(await fn(query))); } catch { /* try next source */ }
  }
  const seen = new Set();
  const unique = results.filter((r) => !seen.has(r.url) && seen.add(r.url)).slice(0, 8);
  if (unique.length) db.prepare('INSERT OR REPLACE INTO image_cache (key, value) VALUES (?,?)').run(key, JSON.stringify(unique));
  return unique;
}
