import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DATA = path.join(process.cwd(), 'data');
function ensure() { fs.mkdirSync(DATA, { recursive: true }); }
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { ensure(); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }
const users = () => read('users.json', {});
const sessions = () => read('sessions.json', {});
function hash(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString('hex'); }
function newToken() { return crypto.randomBytes(24).toString('hex'); }
function authUser(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : ((req.body && req.body.token) || '');
  const s = sessions();
  return t && s[t] ? { token: t, email: s[t].email } : null;
}
const attempts = {};
function locked(email) {
  const a = attempts[email];
  if (!a) return false;
  if (Date.now() > a.until) { delete attempts[email]; return false; }
  return a.n >= 5;
}
function fail(email) {
  const a = attempts[email] || (attempts[email] = { n: 0, until: 0 });
  a.n++; a.until = Date.now() + 15 * 60 * 1000;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const b = req.body || {};
  const action = b.action;
  const U = users(), S = sessions();
  const email = String(b.email || '').trim().toLowerCase();

  if (action === 'register') {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Похоже, в email опечатка' });
    if (String(b.password || '').length < 8) return res.status(400).json({ error: 'Пароль минимум 8 символов' });
    if (U[email]) return res.status(409).json({ error: 'Такой email уже зарегистрирован — войди' });
    const salt = crypto.randomBytes(16).toString('hex');
    U[email] = { salt, hash: hash(b.password, salt), createdAt: Date.now(), consentAt: null, mice: 0, topups: [] };
    write('users.json', U);
    const t = newToken(); S[t] = { email, createdAt: Date.now() }; write('sessions.json', S);
    return res.json({ token: t, email, createdAt: U[email].createdAt, mice: 0, consentAt: null });
  }

  if (action === 'login') {
    if (locked(email)) return res.status(429).json({ error: 'Слишком много попыток. Подожди 15 минут' });
    const u = U[email];
    if (!u || hash(b.password || '', u.salt) !== u.hash) { fail(email); return res.status(401).json({ error: 'Email или пароль не совпали' }); }
    delete attempts[email];
    const t = newToken(); S[t] = { email, createdAt: Date.now() }; write('sessions.json', S);
    return res.json({ token: t, email, createdAt: u.createdAt, mice: u.mice || 0, consentAt: u.consentAt || null });
  }

  const me = authUser(req);
  if (!me) return res.status(401).json({ error: 'Сессия истекла — войди заново' });
  const u = U[me.email];
  if (!u) return res.status(401).json({ error: 'Аккаунт удалён' });

  if (action === 'me') return res.json({ email: me.email, createdAt: u.createdAt, mice: u.mice || 0, consentAt: u.consentAt || null, topups: u.topups || [] });

  // Принятие оферты и политики — в момент оплаты, не при регистрации.
  if (action === 'accept') {
    if (b.offer !== true || b.pd !== true) return res.status(400).json({ error: 'Нужны обе отметки: оферта и политика данных' });
    u.consentAt = Date.now();
    write('users.json', U);
    return res.json({ ok: true, consentAt: u.consentAt });
  }

  if (action === 'password') {
    if (hash(b.old || '', u.salt) !== u.hash) return res.status(401).json({ error: 'Текущий пароль не совпал' });
    if (String(b.next || '').length < 8) return res.status(400).json({ error: 'Новый пароль минимум 8 символов' });
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = hash(b.next, u.salt);
    write('users.json', U);
    for (const k in S) { if (S[k].email === me.email && k !== me.token) delete S[k]; }
    write('sessions.json', S);
    return res.json({ ok: true });
  }

  if (action === 'logout') { delete S[me.token]; write('sessions.json', S); return res.json({ ok: true }); }

  if (action === 'logout_all') {
    for (const k in S) { if (S[k].email === me.email) delete S[k]; }
    write('sessions.json', S);
    return res.json({ ok: true });
  }

  if (action === 'delete') {
    if (hash(b.password || '', u.salt) !== u.hash) return res.status(401).json({ error: 'Пароль не совпал — аккаунт не удалён' });
    delete U[me.email]; write('users.json', U);
    for (const k in S) { if (S[k].email === me.email) delete S[k]; }
    write('sessions.json', S);
    return res.json({ ok: true });
  }

  return res.status(400).json({ error: 'Неизвестное действие' });
}
