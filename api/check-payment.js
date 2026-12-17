import { readLedger } from '../lib/ledger.js';
import * as tb from '../lib/tbank.js';
import { creditTopup, markPaid, findRec } from './wallet.js';

export default async function handler(req, res) {
  const id = req.query.paymentId || req.query.order;
  if (!id) return res.status(400).json({ error: 'Нет paymentId' });
  const led = await readLedger();
  const rec = findRec(led, id);
  if (rec && rec.paid) {
    return res.json({ paid: true, status: rec.status, mice: rec.kind === 'topup' ? rec.mice + rec.gift : undefined, credited: !!rec.credited });
  }
  // синтетика режима разработчика в тестовом контуре
  if (/^(dev|syn)/i.test(String(id)) && tb.isTest()) return res.json({ paid: true, status: 'CONFIRMED', synthetic: true });
  const paymentId = rec ? rec.paymentId : id;
  try {
    const d = await tb.getState(paymentId);
    const st = String(d.Status || '');
    const ok = d.Success === true && (st === 'CONFIRMED' || st === 'AUTHORIZED');
    if (!ok) return res.json({ paid: false, status: st });
    if (rec && rec.kind === 'topup') {
      const c = await creditTopup(rec.orderId, paymentId, st);
      return res.json({ paid: true, status: st, mice: c.mice, credited: true });
    }
    await markPaid(rec ? rec.orderId : paymentId, paymentId, st);
    return res.json({ paid: true, status: st });
  } catch (e) {
    return res.status(502).json({ error: 'Не удалось проверить платёж: ' + (e.message || e) });
  }
}
