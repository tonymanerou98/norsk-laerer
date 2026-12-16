import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, j } from './db.js';
import { config } from './config.js';

const SESSION_DAYS = 30;
const COOKIE = 'nl_session';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// very small in-memory rate limiter for login/registration
const hits = new Map();
function limited(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha(token), userId, expires.toISOString());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.secureCookies, expires, path: '/' });
}

export function publicUser(u) {
  return u && { id: u.id, email: u.email, name: u.name, level: u.level, settings: j(u.settings, {}), created_at: u.created_at };
}

export function attachUser(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha(token), new Date().toISOString());
    if (row) req.user = row;
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً' });
  next();
}

const emailOk = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length < 200;

export function authRoutes(app) {
  app.post('/api/auth/register', (req, res) => {
    if (!config.allowRegistration) return res.status(403).json({ error: 'التسجيل مغلق' });
    if (limited('reg:' + req.ip, 20)) return res.status(429).json({ error: 'محاولات كثيرة، حاول لاحقاً' });
    const { email, password, name } = req.body || {};
    if (!emailOk(email)) return res.status(400).json({ error: 'البريد الإلكتروني غير صالح' });
    if (typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل' });
    const cleanName = String(name || '').trim().slice(0, 60) || email.split('@')[0];
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase())) return res.status(409).json({ error: 'هذا البريد مسجل مسبقاً' });
    const info = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?,?,?)')
      .run(email.toLowerCase(), cleanName, bcrypt.hashSync(password, 11));
    createSession(res, info.lastInsertRowid);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid)) });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (limited('login:' + req.ip + ':' + String(email).toLowerCase())) return res.status(429).json({ error: 'محاولات كثيرة، حاول بعد 15 دقيقة' });
    const u = emailOk(email) && db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
    if (!u || typeof password !== 'string' || !bcrypt.compareSync(password, u.password_hash)) {
      return res.status(401).json({ error: 'البريد أو كلمة المرور غير صحيحة' });
    }
    createSession(res, u.id);
    res.json({ user: publicUser(u) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => res.json({ user: publicUser(req.user) || null }));

  app.put('/api/auth/settings', requireUser, (req, res) => {
    const cur = j(req.user.settings, {});
    const allowed = ['ttsRate', 'ttsVoice', 'showTranslit', 'dailyGoal', 'theme'];
    for (const k of allowed) if (k in (req.body || {})) cur[k] = req.body[k];
    db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify(cur), req.user.id);
    res.json({ settings: cur });
  });

  app.put('/api/auth/password', requireUser, (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (!bcrypt.compareSync(String(oldPassword || ''), req.user.password_hash)) return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    if (typeof newPassword !== 'string' || newPassword.length < 8) return res.status(400).json({ error: 'كلمة المرور الجديدة قصيرة' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 11), req.user.id);
    res.json({ ok: true });
  });

  // cleanup expired sessions hourly
  setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString()), 3600e3).unref();
}
