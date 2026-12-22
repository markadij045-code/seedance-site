import fs from 'node:fs';
import path from 'node:path';
import { startTopup, payAllowed } from './wallet.js';

const DATA = path.join(process.cwd(), 'data');
function read(f, def) { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return def; } }
function write(f, obj) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(obj, null, 2)); }

// Публичная касса с прохода 1b продаёт только пополнение кошелька (лавка мышек).
// Прямой банковский платёж за услуги убран: услуги списывают мышки с баланса.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  const b = req.body || {};
  const service = b.service || 'text2video';

  if (service !== 'topup') {
    return res.status(410).json({ error: 'Услуги оплачиваются мышками с баланса; пополнение — в лавке' });
  }

  if (b.accept !== true) return res.status(403).json({ error: 'Перед оплатой прими оферту и политику данных', needAccept: true });
  if (b.pd !== true) return res.status(403).json({ error: 'Отметь согласие на обработку данных', needAccept: true });
  if (!payAllowed()) return res.status(503).json({ error: 'Приём платежей ещё не включён: ждём включения эквайринга. Деньги не спишутся.', paymentsLive: false });

  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : (b.token || '');
  let email = null;
  if (tok) {
    const S = read('sessions.json', {});
    const U = read('users.json', {});
    email = S[tok] && S[tok].email;
    if (email && U[email]) {
      // Согласие фиксируем при каждом пополнении.
      U[email].consentAt = Date.now();
      write('users.json', U);
    }
  }
  if (!email) return res.status(401).json({ error: 'Войди в кабинет, чтобы пополнить баланс' });

  try {
    return res.json(await startTopup(email, b.pack, b.amount));
  } catch (e) {
    if (e && e.code === 'BAD_AMOUNT') return res.status(400).json({ error: e.message || 'Неверная сумма' });
    return res.status(502).json({ error: 'Банк не создал платёж: ' + (e.message || e) });
  }
}
