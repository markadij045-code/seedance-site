import fs from 'node:fs';
import path from 'node:path';
import { getBalance, readLedger, writeLedger } from '../lib/ledger.js';
import * as tb from '../lib/tbank.js';
import { startTopup, payAllowed } from './wallet.js';
import { videoPrice, imagePrice, chatPrice, musicPrice } from '../lib/pricing.js';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }

function priceFor(service, b) {
  if (service === 'text2video') {
    const pr = videoPrice(b.model, b.seconds, b.quality);
    return {
      amount: pr.amount,
      desc: 'Создать видео (' + pr.name + '), ' + pr.seconds + ' сек, ' + pr.quality + ' — Ёшкин кот',
      seconds: pr.seconds, quality: pr.quality, model: pr.model
    };
  }
  if (service === 'text2image') {
    const pr = imagePrice(b.model, b.count);
    if (!pr) return null;
    return {
      amount: pr.amount,
      desc: 'Картинка (' + pr.name + '), ' + pr.count + ' шт — Ёшкин кот',
      count: pr.count, model: pr.model, aspect: b.aspect || '1:1'
    };
  }
  if (service === 'chat') {
    const pr = chatPrice(b.model);
    return { amount: pr.amount, desc: 'Ответ чат-модели (' + pr.model + ') — Ёшкин кот', model: pr.model };
  }
  if (service === 'music') {
    const pr = musicPrice(b.model);
    return { amount: pr.amount, desc: 'Песня (Suno), два трека — Ёшкин кот', model: pr.model };
  }
  // animate/cartoon из кассы убраны (см. редирект на /gen.html).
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

  // Вторая галочка — согласие на обработку персональных данных (первая — оферта, accept:true).
  if (b.pd !== true) return res.status(403).json({ error: 'Отметь согласие на обработку данных', needAccept: true });

  const pr = priceFor(service, b);
  if (!pr) return res.status(400).json({ error: 'Неизвестная услуга' });

  const minBal = parseFloat(process.env.MIN_BALANCE_USD || '2');
  const bal = await getBalance();
  if (bal !== null && bal < minBal) {
    return res.status(503).json({ error: 'Сервис временно недоступен: пополняем ресурсы генерации. Попробуй через пару часов — деньги не спишутся' });
  }

  const ret = { text2video: '/gen.html', text2image: '/images.html', chat: '/chat.html', music: '/music.html', animate: '/gen.html', cartoon: '/gen.html' }[service] || '/';
  const orderId = 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  // Банковский PaymentId становится известен только после Init, поэтому в SuccessURL/FailURL
  // кладём оба параметра: order и paymentId = orderId (наш ключ записи в книге);
  // check-payment и generate находят по нему настоящий PaymentId банка.
  const backUrl = tb.ORIGIN + ret + '?order=' + encodeURIComponent(orderId) + '&paymentId=' + encodeURIComponent(orderId);
  try {
    const init = await tb.init({
      orderId: orderId,
      amountRub: pr.amount,
      description: pr.desc,
      email: email,
      receiptObject: 'full_payment',
      successUrl: backUrl,
      failUrl: backUrl + '&payfail=1'
    });
    const led = await readLedger();
    led.payments[orderId] = {
      kind: 'order', service: service, paymentId: init.paymentId, orderId: orderId, email: email,
      amountRub: pr.amount, seconds: pr.seconds, quality: pr.quality, count: pr.count,
      aspect: pr.aspect || '', model: pr.model || b.model || '',
      prompt: String(b.prompt || '').slice(0, 400), enhancePrompt: b.enhancePrompt !== false,
      status: 'NEW', paid: false, credited: false, createdAt: Date.now()
    };
    await writeLedger(led);
    return res.json({ paymentId: init.paymentId, orderId: orderId, confirmationUrl: init.url });
  } catch (e) {
    return res.status(502).json({ error: 'Банк не создал платёж: ' + (e.message || e) });
  }
}
