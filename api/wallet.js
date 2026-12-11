import fs from 'node:fs';
import path from 'node:path';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function authUser(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : ((req.body && req.body.token) || '');
  const s = read('sessions.json', {});
  return t && s[t] ? { token: t, email: s[t].email } : null;
}

const PACKS = [
  { id: 100, mice: 100, rub: 100, gift: 0, note: 'хватит на 20 картинок' },
  { id: 500, mice: 500, rub: 500, gift: 25, note: '+25 🐭 в подарок' },
  { id: 1000, mice: 1000, rub: 1000, gift: 100, note: '+100 🐭 в подарок' }
];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const me = authUser(req);
  if (!me) return res.status(401).json({ error: 'Сессия истекла — войди заново' });
  const U = read('users.json', {});
  const u = U[me.email];
  if (!u) return res.status(401).json({ error: 'Аккаунт удалён' });
  const b = req.body || {};

  if (b.action === 'balance') {
    return res.json({ mice: u.mice || 0, packs: PACKS, topups: u.topups || [], paymentsLive: false });
  }
  if (b.action === 'topup') {
    return res.status(503).json({ error: 'Лавка откроется вместе с эквайрингом Т-Банка и ИП. Сейчас приём платежей выключен — тестируем бесплатно.' });
  }
  return res.status(400).json({ error: 'Неизвестное действие' });
}
