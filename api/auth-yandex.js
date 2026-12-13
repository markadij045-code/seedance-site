/* Вход через Яндекс ID. /api/auth-yandex?start=1 -> Яндекс -> ?code=... -> наш токен.
   Секреты только в .env: YANDEX_CLIENT_ID, YANDEX_CLIENT_SECRET.
   Мост: пользователь заводится в основном store сайта, чтобы кабинет и кошелёк узнали токен. */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const REDIRECT = process.env.YANDEX_REDIRECT || 'https://www.yoshkin-kot.online/api/auth-yandex';
const DATA = path.join(process.cwd(), 'data');
const STATE_F = path.join(DATA, 'yandex-state.json');
const USERS_F = path.join(DATA, 'yandex.json');
const STORE_CANDIDATES = ['users.json', 'store.json', 'auth.json', 'accounts.json'];

function readJson(f, def) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return def; }
}
function writeJson(f, v) {
  try {
    if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(f, JSON.stringify(v, null, 2));
  } catch (e) {}
}
function cid() { return process.env.YANDEX_CLIENT_ID || ''; }
function secret() { return process.env.YANDEX_CLIENT_SECRET || ''; }

function loadStore() {
  for (const name of STORE_CANDIDATES) {
    const f = path.join(DATA, name);
    if (!fs.existsSync(f)) continue;
    const d = readJson(f, null);
    if (d && typeof d === 'object') return { f, d, kind: Array.isArray(d) ? 'array' : 'map' };
  }
  return { f: path.join(DATA, 'users.json'), d: {}, kind: 'map' };
}
function records(store) {
  return store.kind === 'array' ? store.d : Object.values(store.d);
}
function tokenOf(rec) {
  return rec && (rec.token || rec.yk_token || rec.id || rec.key) || '';
}
function bridgeUser(info) {
  const store = loadStore();
  const list = records(store);
  const email = info.default_email || (info.emails && info.emails[0]) || '';
  const yid = String(info.id);
  let rec = null;
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    if (String(r.yandexId || '') === yid || (email && String(r.email || '').toLowerCase() === email.toLowerCase())) { rec = r; break; }
  }
  let token = rec ? tokenOf(rec) : '';
  if (!token) token = crypto.randomBytes(24).toString('hex');
  if (!rec) {
    rec = { token, email, name: info.real_name || info.display_name || info.login || 'Гость', yandexId: yid, created: Date.now(), balance: 0, mice: 0 };
    if (store.kind === 'array') store.d.push(rec); else store.d[token] = rec;
  } else {
    rec.yandexId = yid;
    if (email) rec.email = email;
    rec.name = info.real_name || info.display_name || rec.name;
    if (store.kind === 'map' && !store.d[tokenOf(rec)]) store.d[tokenOf(rec)] = rec;
  }
  writeJson(store.f, store.d);
  return { token, name: rec.name || email || info.login };
}

function page(res, code, html) {
  res.status(code);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}
function fail(res, msg) {
  page(res, 200, '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Вход не удался</title></head>'
    + '<body style="background:#0b0e09;color:#e5e7eb;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">'
    + '<div style="text-align:center;max-width:420px;padding:24px"><div style="font-size:2rem">🙀</div>'
    + '<p style="line-height:1.6">' + msg + '</p>'
    + '<p><a href="/account.html" style="color:#A3E635">Вернуться в кабинет</a></p></div></body></html>');
}

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.status(405); return res.json({ error: 'Метод не поддерживается' }); }
  if (!cid() || !secret()) return fail(res, 'На сервере не заполнены YANDEX_CLIENT_ID / YANDEX_CLIENT_SECRET в .env.');
  const q = req.query || {};
  const url = new URL(req.url, 'https://x');
  const code = q.code || url.searchParams.get('code');
  const state = q.state || url.searchParams.get('state');
  const start = q.start || url.searchParams.get('start');

  if (start) {
    const st = crypto.randomBytes(16).toString('hex');
    const states = readJson(STATE_F, {});
    const now = Date.now();
    for (const k of Object.keys(states)) if (now - states[k] > 600000) delete states[k];
    states[st] = now;
    writeJson(STATE_F, states);
    const auth = 'https://oauth.yandex.ru/authorize?response_type=code'
      + '&client_id=' + encodeURIComponent(cid())
      + '&redirect_uri=' + encodeURIComponent(REDIRECT)
      + '&state=' + st;
    res.status(302);
    res.setHeader('Location', auth);
    return res.end();
  }

  if (!code) return fail(res, 'Яндекс не вернул код доступа. Попробуй ещё раз из кабинета.');
  const states = readJson(STATE_F, {});
  if (!state || !states[state]) return fail(res, 'Сессия входа устарела или уже использована. Начни вход заново.');
  delete states[state];
  writeJson(STATE_F, states);

  try {
    const tr = await fetch('https://oauth.yandex.ru/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        client_id: cid(),
        client_secret: secret()
      }).toString()
    });
    const td = await tr.json();
    if (!tr.ok || !td.access_token) throw new Error(td.error_description || td.error || ('HTTP ' + tr.status));
    const ir = await fetch('https://login.yandex.ru/info?format=json', {
      headers: { Authorization: 'Bearer ' + td.access_token }
    });
    const info = await ir.json();
    if (!ir.ok || !info.id) throw new Error('Яндекс не отдал профиль');
    const yid = String(info.id);
    const users = readJson(USERS_F, {});
    const linked = bridgeUser(info);
    users[yid] = { token: linked.token, yandexId: yid, login: info.login || '', name: linked.name, email: info.default_email || '', avatar: info.default_avatar_id ? ('https://avatars.yandex.net/get-yapic/' + info.default_avatar_id + '/islands-200') : '', created: (users[yid] && users[yid].created) || Date.now() };
    writeJson(USERS_F, users);
    const tok = linked.token;
    page(res, 200, '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Входим…</title></head>'
      + '<body style="background:#0b0e09;color:#e5e7eb;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">'
      + '<div style="text-align:center"><div style="font-size:2rem">🐾</div><p>Входим как ' + (linked.name || info.login) + '…</p></div>'
      + '<script>try{localStorage.setItem("yk_token",' + JSON.stringify(tok) + ');localStorage.setItem("seedgen_token",' + JSON.stringify(tok) + ');}catch(e){}'
      + 'location.replace("/account.html");</script></body></html>');
  } catch (e) {
    fail(res, 'Яндекс отклонил вход: ' + String(e.message || e));
  }
}
