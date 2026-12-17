// Клиент интернет-эквайринга Т-Банка. Подпись: корневые скалярные поля по алфавиту + Password, SHA-256.
// Вложенные объекты (Receipt) в подписи НЕ участвуют. Суммы в копейках.
import crypto from 'node:crypto';

const TEST = /^(1|true|yes)$/i.test(String(process.env.TBANK_TEST || ''));
const BASE = TEST ? 'https://rest-api-test.tinkoff.ru/v2' : 'https://securepay.tinkoff.ru/v2';
export const ORIGIN = 'https://yoshkin-kot.online';
export function isTest() { return TEST; }
function term() { return process.env.TBANK_TERMINAL_KEY || ''; }
function pass() { return process.env.TBANK_PASSWORD || ''; }
export function configured() { return !!(term() && pass()); }

export function sign(params) {
  const pairs = {};
  Object.keys(params || {}).forEach(function (k) {
    const v = params[k];
    if (v === null || v === undefined) return;
    if (typeof v === 'object') return;
    pairs[k] = typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v);
  });
  pairs.Password = pass();
  const str = Object.keys(pairs).sort().map(function (k) { return pairs[k]; }).join('');
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

export async function call(method, params) {
  if (!configured()) throw new Error('Терминал Т-Банка не настроен (TBANK_TERMINAL_KEY / TBANK_PASSWORD)');
  const root = Object.assign({}, params, { TerminalKey: term() });
  root.Token = sign(root);
  const r = await fetch(BASE + '/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(root)
  });
  const d = await r.json().catch(function () { return null; });
  if (!d) throw new Error('Банк ответил непонятно (HTTP ' + r.status + ')');
  if (d.Success === false) throw new Error((d.Message || 'Банк отклонил запрос') + (d.Details ? ': ' + d.Details : ''));
  return d;
}

export function receipt(amountKop, name, email, object) {
  return {
    Email: email || undefined,
    Taxation: 'usn_income',
    Items: [{
      Name: String(name || 'Услуги генерации контента — Ёшкин кот').slice(0, 128),
      Price: amountKop,
      Quantity: 1,
      Amount: amountKop,
      PaymentObject: object || 'full_payment',
      PaymentSubject: 'service',
      Tax: 'none'
    }]
  };
}

export async function init(o) {
  const kop = Math.round(Number(o.amountRub) * 100);
  const params = {
    Amount: kop,
    OrderId: String(o.orderId).slice(0, 35),
    Description: String(o.description || 'Услуги Ёшкин кот').slice(0, 140),
    Language: 'ru',
    PayType: 'O',
    SuccessURL: o.successUrl,
    FailURL: o.failUrl,
    NotificationURL: o.notifyUrl || (ORIGIN + '/api/tbank-notify'),
    Receipt: receipt(kop, o.description, o.email, o.receiptObject)
  };
  const d = await call('Init', params);
  return { paymentId: String(d.PaymentId), orderId: String(d.OrderId), url: d.PaymentURL, amountKop: kop };
}

export async function getState(paymentId) {
  return call('GetState', { PaymentId: String(paymentId) });
}

export async function cancel(paymentId, amountRub, description, email) {
  const params = { PaymentId: String(paymentId) };
  if (amountRub) {
    const kop = Math.round(Number(amountRub) * 100);
    params.Amount = kop;
    params.Receipt = receipt(kop, description || 'Возврат по оферте — Ёшкин кот', email, 'full_payment');
  }
  return call('Cancel', params);
}

// Проверка уведомления банка: тот же алгоритм, но без поля Token.
export function verifyNotify(body) {
  const b = Object.assign({}, body || {});
  const got = String(b.Token || '').toLowerCase();
  delete b.Token;
  if (!got) return false;
  return sign(b) === got;
}
