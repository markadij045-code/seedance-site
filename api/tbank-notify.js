import * as tb from '../lib/tbank.js';
import { readLedger } from '../lib/ledger.js';
import { creditTopup, markPaid, findRec } from './wallet.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).send('METHOD NOT ALLOWED');
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  b = b || {};
  if (!tb.verifyNotify(b)) return res.status(400).send('BAD TOKEN');
  const led = await readLedger();
  const rec = findRec(led, b.OrderId) || findRec(led, b.PaymentId);
  const st = String(b.Status || '');
  const ok = b.Success === true && st === 'CONFIRMED';
  if (rec) {
    if (ok && rec.kind === 'topup') await creditTopup(rec.orderId, b.PaymentId, st);
    else if (ok) await markPaid(rec.orderId, b.PaymentId, st);
    else {
      const l2 = await readLedger();
      const r2 = findRec(l2, b.OrderId) || findRec(l2, b.PaymentId);
      if (r2) { r2.status = st; await (await import('../lib/ledger.js')).writeLedger(l2); }
    }
  }
  return res.status(200).send('OK');
}
