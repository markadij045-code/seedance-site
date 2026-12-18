// api/cashbox.js — служебная касса владельца. Публичная касса (PAYMENTS_LIVE) не затрагивается.
import crypto from 'node:crypto';

const ORIGIN = 'https://yoshkin-kot.online';
const isTest = () => ['1', 'true', 'yes', 'on'].includes(String(process.env.TBANK_TEST || '').trim().toLowerCase());
const base = () => (isTest() ? 'https://rest-api-test.tinkoff.ru/v2' : 'https://securepay.tinkoff.ru/v2');

function sign(params) {
  const p = Object.assign({}, params, { Password: process.env.TBANK_PASSWORD || '' });
  delete p.Token;
  const keys = Object.keys(p).filter(function (k) {
    const v = p[k];
    return v !== undefined && v !== null && typeof v !== 'object';
  }).sort();
  const line = keys.map(function (k) { return String(p[k]); }).join('');
  return crypto.createHash('sha256').update(line, 'utf8').digest('hex');
}

async function call(method, params) {
  const body = Object.assign({ TerminalKey: process.env.TBANK_TERMINAL_KEY || '' }, params);
  body.Token = sign(body);
  const r = await fetch(base() + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('Банк ответил не JSON (HTTP ' + r.status + ')'); }
  if (data.Success === false) {
    throw new Error((data.Message || 'Ошибка банка') + (data.Details ? ': ' + data.Details : '') + ' [код ' + (data.ErrorCode || '?') + ']');
  }
  return data;
}

function isOwner(b) {
  const secret = String(process.env.ADMIN_SECRET || '');
  const given = String((b && b.adminPassword) || '');
  if (!secret || !given || secret.length !== given.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(secret), Buffer.from(given)); } catch (e) { return false; }
}

function receipt(kop, email) {
  return {
    Email: email || process.env.OWNER_EMAIL || 'yoshki-n-kot@yandex.ru',
    Taxation: 'usn_income',
    Items: [{
      Name: 'Услуги генерации контента — Ёшкин кот',
      Price: kop,
      Quantity: 1,
      Amount: kop,
      PaymentObject: 'service',
      PaymentSubject: 'service',
      Tax: 'none'
    }]
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const b = req.body || {};
  if (!isOwner(b)) return res.status(403).json({ error: 'Нужен пароль админа' });

  const key = String(process.env.TBANK_TERMINAL_KEY || '');
  const pass = String(process.env.TBANK_PASSWORD || '');

  try {
    if (b.action === 'config') {
      return res.json({
        testMode: isTest(),
        host: base(),
        terminalDemo: /demo/i.test(key),
        keyMasked: key ? key.slice(0, 4) + '…' + key.slice(-4) : 'пусто',
        passwordSet: pass.length > 0,
        paymentsLive: process.env.PAYMENTS_LIVE === 'true',
        caSet: !!process.env.NODE_EXTRA_CA_CERTS
      });
    }

    if (!key || !pass) return res.status(500).json({ error: 'В .env нет ключа или пароля терминала' });

    if (b.action === 'create') {
      const rub = Math.round(Number(b.amount));
      if (!(rub >= 10 && rub <= 100000)) return res.status(400).json({ error: 'Сумма от 10 до 100000 ₽' });
      const kop = rub * 100;
      const orderId = 'cb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      const init = await call('Init', {
        Amount: kop,
        OrderId: orderId,
        Description: 'Услуги генерации контента — Ёшкин кот, проверка кассы',
        Receipt: receipt(kop, b.email),
        SuccessURL: ORIGIN + '/cashbox.html?paid=' + orderId,
        FailURL: ORIGIN + '/cashbox.html?fail=' + orderId,
        NotificationURL: ORIGIN + '/api/tbank-notify'
      });
      return res.json({ paymentId: String(init.PaymentId), orderId: orderId, url: init.PaymentURL, amount: rub });
    }

    if (b.action === 'qr') {
      const q = await call('GetQr', { PaymentId: String(b.paymentId) });
      return res.json({ image: q.Image || null, payload: q.Data || null });
    }

    if (b.action === 'state') {
      const s = await call('GetState', { PaymentId: String(b.paymentId) });
      return res.json({ status: s.Status, amount: Number(s.Amount || 0) / 100, paymentId: String(s.PaymentId) });
    }

    if (b.action === 'refund') {
      const st = await call('GetState', { PaymentId: String(b.paymentId) });
      const kop = Number(st.Amount || 0);
      if (!kop) return res.status(400).json({ error: 'У платежа нет суммы для возврата' });
      const c = await call('Cancel', { PaymentId: String(b.paymentId), Amount: kop, Receipt: receipt(kop, b.email) });
      return res.json({ status: c.Status, amount: kop / 100, paymentId: String(c.PaymentId) });
    }

    return res.status(400).json({ error: 'Неизвестное действие' });
  } catch (e) {
    return res.status(502).json({ error: e.message || String(e) });
  }
}
