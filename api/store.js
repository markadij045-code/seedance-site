// api/store.js — кладёт результат на полку и пишет строку в журнал; снаружи отдаёт постоянную ссылку.
import { putObject, makeKey, mediaUrl, isConfigured } from '../lib/s3.js';
import { addEntry } from '../lib/journal.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Метод не поддерживается' });
  if (!isConfigured()) return res.status(503).json({ error: 'Полка не настроена' });
  try {
    const b = req.body || {};
    const name = String(b.name || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 80);
    const base64 = String(b.base64 || '');
    const contentType = String(b.contentType || 'application/octet-stream');
    if (!name || !base64) return res.status(400).json({ error: 'Нет данных' });
    let b64 = base64;
    if (b64.startsWith('data:')) b64 = b64.slice(b64.indexOf(',') + 1);
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) return res.status(400).json({ error: 'Пустые данные' });
    if (buf.length > 8 * 1024 * 1024) return res.status(413).json({ error: 'Файл больше 8 МБ — выбери поменьше' });
    const ext = (name.match(/\.[a-z0-9]+$/i) || [''])[0] ||
      (contentType === 'image/png' ? '.png' : contentType === 'image/webp' ? '.webp' : '.jpg');
    const key = makeKey('img-' + name.replace(/\.[a-z0-9]+$/i, ''), ext);
    await putObject(key, buf, contentType);
    const entry = await addEntry({
      owner: 'guest',
      service: String(b.service || 'images'),
      key: key,
      contentType: contentType,
      prompt: b.prompt || '',
      model: b.model || '',
      aspect: b.aspect || ''
    });
    return res.json({ url: mediaUrl(key), key: key, id: entry.id });
  } catch (e) {
    return res.status(500).json({ error: 'Ошибка загрузки: ' + String((e && e.message) || e) });
  }
}
