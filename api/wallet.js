import fs from 'node:fs';
import path from 'node:path';
import { readLedger, writeLedger } from '../lib/ledger.js';
import * as tb from '../lib/tbank.js';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }
function authUser(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : ((req.body && req.body.token) || '');
  const s = read('sessions.json', {});
  return t && s[t] ? { token: t, email: s[t].email } : null;
}

export const PACKS = [
  { id: 100, mice: 100, rub: 100, gift: 0, note: 'хватит на 20 картинок' },
  { id: 500, mice: 500, rub: 500, gift: 25, note: '+25 🐭 в подарок' },
  { id: 1000, mice: 1000, rub: 1000, gift: 100, note: '+100 🐭 в подарок' }
];

export function liveNow() { return process.env.PAYMENTS_LIVE === 'true'; }
export function payAllowed() { return liveNow() || tb.isTest(); }

export const OWN_MIN = 100;
export const OWN_MAX = 100000;

function badAmount(msg) {
  const e = new Error(msg);
  e.code = 'BAD_AMOUNT';
  return e;
}

export async function startTopup(email, packId, ownAmount) {
  let pack;
  const hasOwn = ownAmount !== undefined && ownAmount !== null && ownAmount !== '';
  if (hasOwn) {
    if (typeof ownAmount === 'string' && !/^\d+$/.test(ownAmount.trim())) throw badAmount('Своя сумма — целое число от ' + OWN_MIN + ' до ' + OWN_MAX + ' ₽');
    const n = Number(ownAmount);
    if (!Number.isFinite(n) || Math.floor(n) !== n || n < OWN_MIN || n > OWN_MAX) {
      throw badAmount('Своя сумма — целое число от ' + OWN_MIN + ' до ' + OWN_MAX + ' ₽');
    }
    // Своя сумма = мышки 1:1, без подарка; подарки только у пакетов.
    pack = { id: 'own', mice: n, rub: n, gift: 0, note: '' };
  } else {
    pack = PACKS.filter(function (p) { return p.id === Number(packId); })[0];
    if (!pack) throw badAmount('Неизвестный набор мышек');
  }
  const orderId = 'tp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const desc = 'Услуги генерации контента: баланс ' + (pack.mice + pack.gift) + ' мышек — Ёшкин кот';
  const init = await tb.init({
    orderId: orderId,
    amountRub: pack.rub,
    description: desc,
    email: email,
    receiptObject: 'full_prepayment',
    successUrl: tb.ORIGIN + '/topup.html?result=ok&order=' + orderId,
    failUrl: tb.ORIGIN + '/topup.html?result=fail&order=' + orderId
  });
  const led = await readLedger();
  led.payments[orderId] = {
    kind: 'topup', paymentId: init.paymentId, orderId: orderId, email: email,
    packId: pack.id, mice: pack.mice, gift: pack.gift, amountRub: pack.rub,
    status: 'NEW', paid: false, credited: false, createdAt: Date.now()
  };
  await writeLedger(led);
  return { paymentId: init.paymentId, orderId: orderId, confirmationUrl: init.url, pack: pack };
}

function findRec(led, id) {
  if (!id) return null;
  if (led.payments[id]) return led.payments[id];
  const keys = Object.keys(led.payments);
  for (let i = 0; i < keys.length; i++) {
    const r = led.payments[keys[i]];
    if (r && String(r.paymentId) === String(id)) return r;
  }
  return null;
}

export async function creditTopup(id, paymentId, status) {
  const led = await readLedger();
  const rec = findRec(led, id);
  if (!rec || rec.kind !== 'topup') return { ok: false, error: 'платёж не найден в книге' };
  if (paymentId) rec.paymentId = String(paymentId);
  rec.status = status || rec.status;
  if (rec.credited) { await writeLedger(led); return { ok: true, already: true, mice: rec.mice + rec.gift, email: rec.email }; }
  const U = read('users.json', {});
  const u = U[rec.email];
  if (!u) return { ok: false, error: 'аккаунт не найден' };
  u.mice = (u.mice || 0) + rec.mice + rec.gift;
  u.topups = u.topups || [];
  u.topups.unshift({ id: rec.packId, rub: rec.amountRub, mice: rec.mice, gift: rec.gift, at: Date.now(), paymentId: rec.paymentId });
  write('users.json', U);
  rec.paid = true; rec.credited = true; rec.paidAt = Date.now();
  await writeLedger(led);
  return { ok: true, mice: rec.mice + rec.gift, email: rec.email };
}

export async function markPaid(id, paymentId, status) {
  const led = await readLedger();
  const rec = findRec(led, id);
  if (!rec) return null;
  if (paymentId) rec.paymentId = String(paymentId);
  rec.status = status || rec.status;
  rec.paid = true; rec.paidAt = rec.paidAt || Date.now();
  await writeLedger(led);
  return rec;
}

export { findRec };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const b = req.body || {};
  const me = authUser(req);

  // Баланс и наборы видны и без входа: вход нужен только на шаге оплаты.
  if (b.action === 'balance') {
    if (!me) return res.json({ mice: 0, packs: PACKS, topups: [], paymentsLive: liveNow(), testMode: tb.isTest() && !liveNow(), needLogin: true });
    const U = read('users.json', {});
    const u = U[me.email];
    if (!u) return res.status(401).json({ error: 'Аккаунт удалён' });
    return res.json({ mice: u.mice || 0, packs: PACKS, topups: u.topups || [], paymentsLive: liveNow(), testMode: tb.isTest() && !liveNow() });
  }

  if (!me) return res.status(401).json({ error: 'Сессия истекла — войди заново' });
  const U = read('users.json', {});
  const u = U[me.email];
  if (!u) return res.status(401).json({ error: 'Аккаунт удалён' });

  if (b.action === 'topup') {
    if (!payAllowed()) return res.status(503).json({ error: 'Приём платежей ещё не включён. Деньги не спишутся.', paymentsLive: false });
    if (b.accept !== true || b.pd !== true) return res.status(403).json({ error: 'Перед оплатой отметь обе галочки: оферта с правилами платежей и согласие на обработку данных', needAccept: true });
    // Согласие фиксируется при каждом пополнении (решение владельца 22.12).
    u.consentAt = Date.now();
    write('users.json', U);
    if (!tb.configured()) return res.status(500).json({ error: 'Терминал Т-Банка не настроен на сервере' });
    try {
      const out = await startTopup(me.email, b.pack, b.amount);
      return res.json(out);
    } catch (e) {
      if (e && e.code === 'BAD_AMOUNT') return res.status(400).json({ error: e.message || 'Неверная сумма' });
      return res.status(502).json({ error: 'Банк не создал платёж: ' + (e.message || e) });
    }
  }
  return res.status(400).json({ error: 'Неизвестное действие' });
}
