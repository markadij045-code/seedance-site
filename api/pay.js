import fs from 'node:fs';
import path from 'node:path';
import { getBalance } from '../lib/ledger.js';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }

// === 4 МОДЕЛИ С ЦЕНАМИ ===
const MODELS = {
  'wan-3.0': { name: 'Wan 3.0', basePrice: 99, perSecond: 10, maxDuration: 30 },
  'kling-standard': { name: 'Kling', basePrice: 129, perSecond: 15, maxDuration: 10 },
  'seedance-2.0': { name: 'Seedance 2.0', basePrice: 129, perSecond: 15, maxDuration: 15 },
  'seedance-2.5': { name: 'Seedance 2.5', basePrice: 199, perSecond: 30, maxDuration: 30 }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Метод не поддерживается' });
  }

  const body = req.body || {};

  // 1) Согласие с офертой и политикой — строго перед оплатой.
  if (body.accept !== true) {
    return res.status(403).json({ error: 'Перед оплатой прими оферту и политику данных', needAccept: true });
  }

  // 2) Предохранитель запуска: платежи выключены до ИП и эквайринга Т-Банка.
  if (process.env.PAYMENTS_LIVE !== 'true') {
    return res.status(503).json({ error: 'Приём платежей ещё не включён: ждём ИП и эквайринг Т-Банка. Деньги не спишутся.', paymentsLive: false });
  }

  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : (body.token || '');
  if (tok) {
    const S = read('sessions.json', {});
    const U = read('users.json', {});
    const em = S[tok] && S[tok].email;
    if (em && U[em] && !U[em].consentAt) { U[em].consentAt = Date.now(); write('users.json', U); }
  }

  const shopId = process.env.YOOKASSA_SHOP_ID;
  const secret = process.env.YOOKASSA_SECRET_KEY;
  if (!shopId || !secret) {
    return res.status(500).json({ error: 'Платёжный провайдер не настроен' });
  }

  const service = body.service || 'text2video';
  const prompt = body.prompt || '';
  const modelKey = body.model || 'seedance-2.5';
  const enhancePrompt = body.enhancePrompt !== false;

  const BASE = { motion: 199, lipsync: 199, cartoon: 199, animate: 199 };
  const PER_SEC = 30;
  const QUALITY_SURCHARGE = { '480p': 0, '720p': 200, '1080p': 300 };
  const QUALITY_SERVICES = { text2video: true, cartoon: true, animate: true };

  let seconds = parseInt(body.seconds, 10);
  let quality = (body.quality === '720p' || body.quality === '1080p') ? body.quality : '480p';
  const surcharge = QUALITY_SERVICES[service] ? QUALITY_SURCHARGE[quality] : 0;

  let price;
  if (service === 'avatar') {
    seconds = 0;
    price = { amount: '499.00', desc: 'Говорящий аватар Ёшкин кот' };
  } else if (service === 'text2video') {
    const model = MODELS[modelKey] || MODELS['seedance-2.5'];
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > model.maxDuration) seconds = model.maxDuration;
    const amount = model.basePrice + (seconds - 5) * model.perSecond + surcharge;
    const qLabel = quality !== '480p' ? ', ' + quality : '';
    price = { amount: amount + '.00', desc: 'Создать видео (' + model.name + '), ' + seconds + ' сек' + qLabel + ' Ёшкин кот' };
  } else if (BASE[service]) {
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > 30) seconds = 30;
    const amount = BASE[service] + (seconds - 5) * PER_SEC + surcharge;
    const names = { motion: 'Моушен контроль', lipsync: 'Липсинк (дубляж)', cartoon: 'Мультфильм из фото', animate: 'Мультфильм: оживление' };
    const qLabel = (QUALITY_SERVICES[service] && quality !== '480p') ? ', ' + quality : '';
    price = { amount: amount + '.00', desc: names[service] + ', ' + seconds + ' сек' + qLabel + ' Ёшкин кот' };
  } else {
    seconds = 5;
    price = { amount: '199.00', desc: 'Видео Ёшкин кот' };
  }

  const minBal = parseFloat(process.env.MIN_BALANCE_USD || '2');
  const bal = await getBalance();
  if (bal !== null && bal < minBal) {
    return res.status(503).json({ error: 'Сервис временно недоступен: пополняем ресурсы генерации. Попробуй через пару часов — деньги не спишутся' });
  }

  const returnUrls = {
    'text2video': 'https://www.yoshkin-kot.online/gen.html',
    'animate':    'https://www.yoshkin-kot.online/cartoon.html',
    'cartoon':    'https://www.yoshkin-kot.online/cartoon.html',
    'avatar':     'https://www.yoshkin-kot.online/avatar.html',
    'motion':     'https://www.yoshkin-kot.online/motion.html',
    'lipsync':    'https://www.yoshkin-kot.online/lipsync.html'
  };
  const returnUrl = returnUrls[service] || 'https://www.yoshkin-kot.online/';

  const auth = 'Basic ' + Buffer.from(shopId + ':' + secret).toString('base64');

  try {
    const r = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
        'Idempotence-Key': 'pay-' + Date.now() + '-' + Math.random().toString(36).slice(2)
      },
      body: JSON.stringify({
        amount: { value: price.amount, currency: 'RUB' },
        capture: true,
        confirmation: { type: 'redirect', return_url: returnUrl },
        description: price.desc,
        metadata: {
          service: service,
          prompt: prompt,
          seconds: String(seconds),
          quality: quality,
          model: modelKey,
          enhancePrompt: String(enhancePrompt),
          accepted: 'true'
        }
      })
    });
    const data = await r.json();
    if (!r.ok) {
      const msg = data.description || (data.error && data.error.message) || 'Ошибка платёжного провайдера';
      return res.status(502).json({ error: msg });
    }
    return res.json({
      paymentId: data.id,
      confirmationUrl: data.confirmation && data.confirmation.confirmation_url
    });
  } catch (e) {
    return res.status(500).json({ error: 'Не удалось связаться с платёжным провайдером: ' + e.message });
  }
}
