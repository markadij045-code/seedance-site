// Автоматический возврат оплаты через платёжного агента при техническом сбое генерации.
// Вызывается из api/generate.js и api/video.js. Деньги возвращаются на ту же карту.

async function yookassa(path, options) {
  const shopId = process.env.YOOKASSA_SHOP_ID;
  const secret = process.env.YOOKASSA_SECRET_KEY;
  if (!shopId || !secret) return { ok: false, error: 'платёжный агент не настроен' };
  const auth = 'Basic ' + Buffer.from(shopId + ':' + secret).toString('base64');
  try {
    const r = await fetch('https://api.yookassa.ru/v3/' + path, Object.assign({
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    }, options));
    const data = await r.json().catch(function () { return {}; });
    if (!r.ok) return { ok: false, error: (data && data.description) || 'платёжный агент отказал' };
    return { ok: true, data: data };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : 'сетевая ошибка' };
  }
}

// Полной суммой: сначала смотрим платёж, потом возвращаем всю списанную сумму.
export async function refundFull(paymentId, reason) {
  if (!paymentId) return { ok: false, error: 'нет paymentId' };
  const p = await yookassa('payments/' + paymentId);
  if (!p.ok) return p;
  const st = p.data && p.data.status;
  if (st !== 'succeeded') return { ok: false, error: 'платёж не завершён, возвращать нечего' };
  if (p.data && p.data.refunded && p.data.refunded.value && parseFloat(p.data.refunded.value) > 0) {
    return { ok: false, error: 'возврат уже выполнен' };
  }
  const value = p.data && p.data.amount && p.data.amount.value;
  if (!value) return { ok: false, error: 'неизвестна сумма платежа' };
  return yookassa('refunds', {
    method: 'POST',
    headers: { 'Idempotence-Key': 'refund-' + paymentId },
    body: JSON.stringify({
      payment_id: paymentId,
      amount: { value: value, currency: 'RUB' },
      description: reason || 'Технический сбой генерации: возврат по оферте'
    })
  });
}
