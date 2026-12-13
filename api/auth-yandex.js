/* Вход через Яндекс ID. /api/auth-yandex?start=1 -> Яндекс -> ?code=... -> сессия в sessions.json.
   Пользователь заводится в users.json по email Яндекса (без пароля: hash помечен yandex:<id>).
   Секреты только в .env: YANDEX_CLIENT_ID, YANDEX_CLIENT_SECRET. */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const REDIRECT = process.env.YANDEX_REDIRECT || 'https://www.yoshkin-kot.online/api/auth-yandex';
const DATA = path.join(process.cwd(), 'data');
const STATE_F = path.join(DATA, 'yandex-state.json');

function readJson(f, def) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; }
}
function writeJson(f, v) {
  try {
    if (!fs.existsSync(DATA)) fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(path.join(DATA, f), JSON.stringify(v, null, 2));
  } catch (e) {}
}
function cid() { return process.env.YANDEX_CLIENT_ID || ''; }
function secret() { return process.env.YANDEX_CLIENT_SECRET || ''; }
function newToken() { return crypto.randomBytes(24).toString('hex'); }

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

/* Заводим/находим пользователя в users.json по email и создаём сессию в sessions.json —
   ровно в той схеме, которую читают auth.js, кабинет и кошелёк. */
function yandexSession(info) {
  const yid = String(info.id);
  const email = String(info.default_email || (info.emails && info.emails[0]) || ('yandex-' + yid + '@yandex.id')).toLowerCase();
  const name = info.real_name || info.display_name || info.login || email;
  const users = readJson('users.json', {});
  let u = users[email];
  if (!u) {
    u = { salt: crypto.randomBytes(16).toString('hex'), hash: 'yandex:' + yid, createdAt: Date.now(), consentAt: null, mice: 0, topups: [] };
    users[email] = u;
  }
  u.yandexId = yid;
  u.yandexName = name;
  u.yandexAvatar = info.default_avatar_id ? ('https://avatars.yandex.net/get-yapic/' + info.default_avatar_id + '/islands-200') : (u.yandexAvatar || '');
  writeJson('users.json', users);
  const token = newToken();
  const sessions = readJson('sessions.json', {});
  sessions[token] = { email, createdAt: Date.now(), yandexId: yid, provider: 'yandex' };
  writeJson('sessions.json', sessions);
  return { token, email, name, mice: u.mice || 0 };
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
    const states = readJson('yandex-state.json', {});
    const now = Date.now();
    for (const k of Object.keys(states)) if (now - states[k] > 600000) delete states[k];
    states[st] = now;
    writeJson('yandex-state.json', states);
    res.status(302);
    res.setHeader('Location', 'https://oauth.yandex.ru/authorize?response_type=code'
      + '&client_id=' + encodeURIComponent(cid())
      + '&redirect_uri=' + encodeURIComponent(REDIRECT)
      + '&state=' + st);
    return res.end();
  }

  if (!code) return fail(res, 'Яндекс не вернул код доступа. Попробуй ещё раз из кабинета.');
  const states = readJson('yandex-state.json', {});
  if (!state || !states[state]) return fail(res, 'Сессия входа устарела или уже использована. Начни вход заново.');
  delete states[state];
  writeJson('yandex-state.json', states);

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
    const s = yandexSession(info);
    page(res, 200, '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Входим…</title></head>'
      + '<body style="background:#0b0e09;color:#e5e7eb;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0">'
      + '<div style="text-align:center"><div style="font-size:2rem">🐾</div><p>Входим как ' + s.name + '…</p></div>'
      + '<script>try{localStorage.setItem("yk_token",' + JSON.stringify(s.token) + ');localStorage.setItem("seedgen_token",' + JSON.stringify(s.token) + ');}catch(e){}'
      + 'location.replace("/account.html");</script></body></html>');
  } catch (e) {
    fail(res, 'Яндекс отклонил вход: ' + String(e.message || e));
  }
}
