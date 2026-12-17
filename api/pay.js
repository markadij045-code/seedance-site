import fs from 'node:fs';
import path from 'node:path';
import { getBalance } from '../lib/ledger.js';
import { readLedger, writeLedger } from '../lib/ledger.js';
import * as tb from '../lib/tbank.js';
import { PACKS, startTopup, liveNow, payAllowed } from './wallet.js';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }

// Утверждённая сетка видео: HappyWan — секунды × ставка качества + 39; Seedance — прежняя формула.
const VIDEO = {
  'wan-3.0': { name: 'HappyWan', max: 45, rates: { '480p': 12, '720p': 24, '1080p': 48 }, fixed: 39 },
  'seedance-2.0': { name: 'Seedance 2.0', max: 15, base: 129, per: 15, sur: { '480p': 0, '720p': 200, '1080p': 300 } },
  'seedance-2.5': { name: 'Seedance 2.5', max: 30, base: 199, per: 30, sur: { '480p': 0, '720p': 200, '1080p': 300 } }
};
const BASE = { animate: 299, cartoon: 299 };
const PER_SEC = 30;
const SUR = { '480p': 0, '720p': 200, '1080p': 300 };

function priceFor(service, b) {
  let seconds = parseInt(b.seconds, 10);
  const quality = (b.quality === '720p' || b.quality === '1080p') ? b.quality : '480p';
  if (service === 'text2video') {
    const m = VIDEO[b.model] || VIDEO['seedance-2.5'];
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > m.max) seconds = m.max;
    const amount = m.rates ? (m.fixed + seconds * m.rates[quality]) : (m.base + (seconds - 5) * m.per + m.sur[quality]);
    return { amount: amount, desc: 'Создать видео (' + m.name + '), ' + seconds + ' сек, ' + quality + ' — Ёшкин кот', seconds: seconds, quality: quality };
  }
  if (BASE[service]) {
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > 30) seconds = 30;
    const names = { animate: 'Мультфильм: оживление фото', cartoon: 'Мультфильм из фото' };
    return { amount: BASE[service] + (seconds - 5) * PER_SEC + SUR[quality], desc: names[service] + ', ' + seconds + ' сек, ' + quality + ' — Ёшкин кот', seconds: seconds, quality: quality };
  }
  return null;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const b = req.body || {};
  if (b.accept !== true) return res.status(403).json({ error: 'Перед оплатой прими оферту и политику данных', needAccept: true });
  if (!payAllowed()) return res.status(503).json({ error: 'Приём платежей ещё не включён: ждём включения эквайринга. Деньги не спишутся.', paymentsLive: false });

  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : (b.token || '');
  let email = null;
  if (tok) {
    const S = read('sessions.json', {});
    const U = read('users.json', {});
    email = S[tok] && S[tok].email;
    if (email && U[email] && !U[email].consentAt) { U[email].consentAt = Date.now(); write('users.json', U); }
  }

  const service = b.service || 'text2video';

  if (service === 'topup') {
    if (!email) return res.status(401).json({ error: 'Войди в кабинет, чтобы пополнить баланс' });
    if (b.pd !== true) return res.status(403).json({ error: 'Отметь согласие на обработку данных', needAccept: true });
    try { return res.json(await startTopup(email, b.pack)); }
    catch (e) { return res.status(502).json({ error: 'Банк не создал платёж: ' + (e.message || e) }); }
  }

  const pr = priceFor(service, b);
  if (!pr) return res.status(400).json({ error: 'Неизвестная услуга' });

  const minBal = parseFloat(process.env.MIN_BALANCE_USD || '2');
  const bal = await getBalance();
  if (bal !== null && bal < minBal) {
    return res.status(503).json({ error: 'Сервис временно недоступен: пополняем ресурсы генерации. Попробуй через пару часов — деньги не спишутся' });
  }

  const ret = { text2video: '/gen.html', animate: '/cartoon.html', cartoon: '/cartoon.html' }[service] || '/';
  const orderId = 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  try {
    const init = await tb.init({
      orderId: orderId,
      amountRub: pr.amount,
      description: pr.desc,
      email: email,
      receiptObject: 'full_payment',
      successUrl: tb.ORIGIN + ret + '?paymentId=' + init_payment_placeholder(init),
      failUrl: tb.ORIGIN + ret + '?payfail=1'
    });
    const led = await readLedger();
    led.payments[orderId] = {
      kind: 'order', service: service, paymentId: init.paymentId, orderId: orderId, email: email,
      amountRub: pr.amount, seconds: pr.seconds, quality: pr.quality, model: b.model || '',
      prompt: String(b.prompt || '').slice(0, 400), enhancePrompt: b.enhancePrompt !== false,
      status: 'NEW', paid: false, credited: false, createdAt: Date.now()
    };
    await writeLedger(led);
    return res.json({ paymentId: init.paymentId, orderId: orderId, confirmationUrl: init.url });
  } catch (e) {
    return res.status(502).json({ error: 'Банк не создал платёж: ' + (e.message || e) });
  }
}
function init_payment_placeholder() { return ''; }
