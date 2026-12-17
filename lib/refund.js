// Возврат оплаты через Т-Банк (метод Cancel). Вызывается из generate.js при сбое генерации.
import * as tb from '../lib/tbank.js';
import { readLedger } from '../lib/ledger.js';
import { findRec } from '../api/wallet.js';

export async function refundFull(paymentId, reason) {
  if (!paymentId) return { ok: false, error: 'нет paymentId' };
  if (!tb.configured()) return { ok: false, error: 'платёжный провайдер не настроен' };
  try {
    const st = await tb.getState(paymentId);
    const status = String(st.Status || '');
    if (status === 'REFUNDED' || status === 'REVERSED' || status === 'PARTIAL_REFUNDED') {
      return { ok: false, error: 'возврат уже выполнен' };
    }
    if (status !== 'CONFIRMED' && status !== 'AUTHORIZED') {
      return { ok: false, error: 'платёж не завершён, возвращать нечего' };
    }
    const led = await readLedger();
    const rec = findRec(led, paymentId);
    const rub = rec ? rec.amountRub : (Number(st.Amount || 0) / 100);
    const email = rec ? rec.email : null;
    const d = await tb.cancel(paymentId, rub, reason || 'Технический сбой генерации: возврат по оферте', email);
    if (rec) {
      rec.status = String(d.Status || 'REFUNDED');
      rec.refundedAt = Date.now();
      const { writeLedger } = await import('../lib/ledger.js');
      await writeLedger(led);
    }
    return { ok: true, data: d };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'сетевая ошибка' };
  }
}
