// Кошелёк мышек: списание и возврат за услуги (чат, музыка).
// Баланс хранится в data/users.json (u.mice), пополнение — по-прежнему в api/wallet.js.
// Записи списаний — в data/ledger.json в массиве spends; существующая структура payments не меняется.
// Операции сериализованы очередью в процессе, запись — через временный файл и rename.
import fs from 'node:fs';
import path from 'node:path';
import { readLedger, writeLedger } from './ledger.js';

const DATA = path.join(process.cwd(), 'data');

function readJson(f, def) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; }
}
function writeJsonAtomic(f, obj) {
  fs.mkdirSync(DATA, { recursive: true });
  const file = path.join(DATA, f);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}
function tokenOf(session) {
  if (!session) return '';
  if (typeof session === 'string') return session;
  return session.token || '';
}
function emailBySession(session) {
  const tok = tokenOf(session);
  if (!tok) return null;
  const S = readJson('sessions.json', {});
  return S[tok] && S[tok].email ? S[tok].email : null;
}

// Очередь: операции со списаниями/возвратами идут строго по одной.
let queue = Promise.resolve();
function locked(fn) {
  const run = queue.then(fn, fn);
  queue = run.then(function () {}, function () {});
  return run;
}

export function getMiceBalance(session) {
  const email = emailBySession(session);
  if (!email) return { ok: false, error: 'Нужно войти в кабинет', needLogin: true };
  const U = readJson('users.json', {});
  const u = U[email];
  if (!u) return { ok: false, error: 'Аккаунт не найден' };
  return { ok: true, email: email, mice: Number(u.mice || 0) };
}

export function spendMice(session, amount, reason) {
  return locked(async function () {
    const email = emailBySession(session);
    if (!email) return { ok: false, error: 'Нужно войти в кабинет', needLogin: true };
    const amt = Math.round(Number(amount));
    if (!(amt > 0)) return { ok: false, error: 'Неверная сумма списания' };
    const U = readJson('users.json', {});
    const u = U[email];
    if (!u) return { ok: false, error: 'Аккаунт не найден' };
    const bal = Number(u.mice || 0);
    if (bal < amt) {
      return { ok: false, error: 'Не хватает мышек: нужно ' + amt + ', на балансе ' + bal, needTopup: true, balance: bal, need: amt };
    }
    const led = await readLedger();
    if (!Array.isArray(led.spends)) led.spends = [];
    const spendId = 'sp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    led.spends.push({
      id: spendId, email: email, amount: amt,
      reason: String(reason || '').slice(0, 200),
      status: 'spent', at: Date.now()
    });
    if (led.spends.length > 2000) led.spends = led.spends.slice(-2000);
    const wr = await writeLedger(led);
    if (!wr) return { ok: false, error: 'Не удалось записать списание' };
    u.mice = bal - amt;
    try {
      writeJsonAtomic('users.json', U);
    } catch (e) {
      led.spends = led.spends.filter(function (x) { return x.id !== spendId; });
      await writeLedger(led);
      return { ok: false, error: 'Не удалось списать мышки' };
    }
    return { ok: true, spendId: spendId, amount: amt, balance: u.mice, mice: u.mice };
  });
}

function refundInLedger(led, sp, reason) {
  if (!sp) return { ok: false, error: 'списание не найдено' };
  if (sp.refunded) return { ok: true, already: true, amount: 0 };
  const U = readJson('users.json', {});
  const u = U[sp.email];
  if (!u) return { ok: false, error: 'Аккаунт не найден' };
  u.mice = Number(u.mice || 0) + Number(sp.amount || 0);
  try {
    writeJsonAtomic('users.json', U);
  } catch (e) {
    return { ok: false, error: 'Не удалось вернуть мышки' };
  }
  sp.refunded = true;
  sp.refundedAt = Date.now();
  sp.refundReason = String(reason || '').slice(0, 200);
  sp.status = 'refunded';
  return { ok: true, amount: sp.amount, balance: u.mice };
}

export function refundMice(spendId, reason) {
  return locked(async function () {
    if (!spendId) return { ok: false, error: 'нет id списания' };
    const led = await readLedger();
    const sp = (led.spends || []).filter(function (x) { return x.id === spendId; })[0];
    const res = refundInLedger(led, sp, reason);
    if (res.ok && !res.already) await writeLedger(led);
    return res;
  });
}

export function attachSpendTask(spendId, taskId) {
  return locked(async function () {
    if (!spendId || !taskId) return { ok: false };
    const led = await readLedger();
    const sp = (led.spends || []).filter(function (x) { return x.id === spendId; })[0];
    if (!sp) return { ok: false };
    sp.taskId = String(taskId);
    await writeLedger(led);
    return { ok: true };
  });
}

export function refundMiceByTask(taskId, reason) {
  return locked(async function () {
    if (!taskId) return { ok: false, error: 'нет taskId' };
    const led = await readLedger();
    const sp = (led.spends || []).filter(function (x) { return x.taskId === String(taskId); })[0];
    const res = refundInLedger(led, sp, reason);
    if (res.ok && !res.already) await writeLedger(led);
    return res;
  });
}
