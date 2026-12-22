/* Чат с моделями через CometAPI (OpenAI-совместимый).
   ЦЕНЫ И МОДЕЛИ — в lib/pricing.js (CHAT_MICE) и в public/chat.html.
   ЗАМОК ЗАПУСКА: пока оплаты нет, пишет только владелец по ADMIN_SECRET. */
import { CHAT_MICE, CHAT_DEFAULT_MODEL, chatPrice } from '../lib/pricing.js';
import { spendMice, refundMice } from '../lib/mice.js';

var MICE = CHAT_MICE;
var SYSTEM = 'Ты — помощник студии «Ёшкин кот». Помогаешь писать промты и сценарии для генерации видео, картинок, аватаров и музыки, разбираешь прикреплённые картинки и описания референсов, отвечаешь на общие вопросы. Отвечай по-русски, кратко и по делу, без воды. Если просят промт — давай готовый промт блоком без лишних пояснений.';

function key() {
  return process.env.COMETAPI_KEY || process.env.COMET_API_KEY || process.env.COMET_KEY || process.env.API_KEY || process.env.COMETAPI_TOKEN || '';
}

function toContent(m) {
  if (Array.isArray(m.content)) {
    var parts = [], imgs = 0;
    for (var i = 0; i < m.content.length && parts.length < 10; i++) {
      var p = m.content[i] || {};
      if (p.type === 'text') {
        var t = String(p.text || '').slice(0, 8000);
        if (t) parts.push({ type: 'text', text: t });
      } else if (p.type === 'image_url' && imgs < 4) {
        var u = String((p.image_url && p.image_url.url) || p.url || '');
        if (u.indexOf('http') === 0 || u.indexOf('data:image') === 0) { parts.push({ type: 'image_url', image_url: { url: u } }); imgs++; }
      }
    }
    return parts.length ? parts : '';
  }
  return String(m.content || '').slice(0, 8000);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  var K = key();
  if (!K) return res.status(500).json({ error: 'На сервере нет ключа CometAPI — добавь COMETAPI_KEY в .env' });
  var body = {};
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (e) {}
  var isAdmin = !!process.env.ADMIN_SECRET && body.adminPassword === process.env.ADMIN_SECRET;
  if (!isAdmin) {
    return res.status(403).json({ code: 'owner-only', error: 'Чат пока в тестовом режиме: пишет только владелец. Запуск совсем скоро — тогда оплата откроется для всех.' });
  }
  var model = MICE[body.model] ? body.model : CHAT_DEFAULT_MODEL;
  var raw = Array.isArray(body.messages) ? body.messages : [];
  var msgs = [];
  for (var i = Math.max(0, raw.length - 24); i < raw.length; i++) {
    var c = toContent(raw[i]);
    if (!c || (Array.isArray(c) && !c.length)) continue;
    msgs.push({ role: raw[i].role === 'user' ? 'user' : 'assistant', content: c });
  }
  if (!msgs.length) return res.status(400).json({ error: 'Пустой запрос' });

  var price = chatPrice(model).amount;
  var spendId = null;
  if (!isAdmin) {
    var h = req.headers.authorization || '';
    var tok = h.indexOf('Bearer ') === 0 ? h.slice(7) : (body.token || '');
    var sp = await spendMice(tok, price, 'chat:' + model);
    if (!sp.ok) {
      return res.status(sp.needLogin ? 401 : 402).json({ error: sp.error, needLogin: !!sp.needLogin, needTopup: !!sp.needTopup, balance: sp.balance });
    }
    spendId = sp.spendId;
  }

  var payload = { model: model, messages: [{ role: 'system', content: SYSTEM }].concat(msgs), max_tokens: 1200 };
  if (model !== 'claude-opus-5-5') payload.temperature = 0.8;
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, 60000);
  try {
    var r = await fetch('https://api.cometapi.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + K },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    var d = await r.json();
    if (!r.ok || d.error) { throw new Error((d.error && (d.error.message || d.error)) || ('HTTP ' + r.status)); }
    var reply = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '';
    if (!reply) throw new Error('Пустой ответ модели');
    return res.status(200).json({ reply: reply, model: model, mice: price });
  } catch (e) {
    if (spendId) await refundMice(spendId, 'ошибка чата: ' + String(e.message || e));
    return res.status(502).json({ error: String(e.message || e) });
  } finally {
    clearTimeout(t);
  }
}
