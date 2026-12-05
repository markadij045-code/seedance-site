// api/media.js — окно-раздатчик: отдаёт файл с полки по ключу.
import { getObject, isConfigured } from '../lib/s3.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Только GET' });
  }
  if (!isConfigured()) return res.status(503).json({ error: 'Полка не настроена' });
  const key = String((req.query && req.query.key) || '');
  if (!key || key.includes('..') || !/^[\w.\-\/]+$/.test(key)) {
    return res.status(400).json({ error: 'Неверный ключ' });
  }
  try {
    const obj = await getObject(key);
    if (!obj) return res.status(404).json({ error: 'Файла нет на полке' });
    res.writeHead(200, {
      'Content-Type': obj.contentType,
      'Content-Length': obj.buf.length,
      'Cache-Control': 'private, max-age=86400'
    });
    if (req.method === 'HEAD') return res.end();
    res.end(obj.buf);
  } catch (e) {
    return res.status(500).json({ error: 'Ошибка чтения полки: ' + String((e && e.message) || e) });
  }
}
