// api/upload.js — приём файлов на полку: цельным куском и кусочками (multipart).
import { putObject, createMultipartUpload, uploadPart, completeMultipartUpload, makeKey, mediaUrl, isConfigured } from '../lib/s3.js';

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const mpRaw = String(url.searchParams.get('mp') || '');
  const mp = mpRaw.split('?')[0];

  if (req.method === 'GET') {
    return res.json({ hasToken: isConfigured(), putMode: true, mpMode: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Только POST' });
  if (!isConfigured()) return res.status(503).json({ error: 'Полка не настроена' });

  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : null;

    if (url.searchParams.get('put') === '1' && !mp) {
      const buf = rawBody || Buffer.alloc(0);
      if (!buf.length) return res.status(400).json({ error: 'Пустой файл' });
      if (buf.length > 32 * 1024 * 1024) return res.status(413).json({ error: 'Файл больше 32 МБ — выбери поменьше' });
      const name = String(url.searchParams.get('name') || ('file-' + Date.now()));
      const type = String(url.searchParams.get('type') || 'application/octet-stream');
      const safe = name.replace(/[^\w.\-()]+/g, '_');
      const ext = (safe.match(/\.[a-z0-9]+$/i) || [''])[0];
      const key = makeKey('up-' + safe.replace(/\.[a-z0-9]+$/i, ''), ext);
      await putObject(key, buf, type);
      return res.status(200).json({ url: mediaUrl(key), pathname: key });
    }

    if (mp === 'create') {
      const name = String(url.searchParams.get('name') || ('file-' + Date.now())).replace(/[^\w.\-()]+/g, '_');
      const type = String(url.searchParams.get('type') || 'application/octet-stream');
      const ext = (name.match(/\.[a-z0-9]+$/i) || [''])[0];
      const key = makeKey('up-' + name.replace(/\.[a-z0-9]+$/i, ''), ext);
      const up = await createMultipartUpload(key, type);
      return res.status(200).json({ key: up.key, uploadId: up.uploadId });
    }

    if (mp === 'part') {
      let key = String(url.searchParams.get('key') || '');
      if (!key && mpRaw.indexOf('?key=') !== -1) {
        key = decodeURIComponent(mpRaw.slice(mpRaw.indexOf('?key=') + 5));
      }
      const uploadId = String(url.searchParams.get('uploadId') || '');
      const partNumber = parseInt(url.searchParams.get('partNumber') || '1', 10);
      const buf = rawBody || Buffer.alloc(0);
      if (!buf.length) return res.status(400).json({ error: 'Пустая часть' });
      if (!key || !uploadId) return res.status(400).json({ error: 'Нет key или uploadId' });
      const part = await uploadPart(key, uploadId, partNumber, buf);
      return res.status(200).json({ etag: part.etag, partNumber: part.partNumber });
    }

    if (mp === 'complete') {
      const b = (req.body && !Buffer.isBuffer(req.body)) ? req.body : {};
      const key = String(b.key || '');
      const uploadId = String(b.uploadId || '');
      const parts = Array.isArray(b.parts) ? b.parts : [];
      if (!key || !uploadId || !parts.length) return res.status(400).json({ error: 'Нет key/uploadId/parts' });
      await completeMultipartUpload(key, uploadId, parts);
      return res.status(200).json({ url: mediaUrl(key), pathname: key });
    }

    return res.status(400).json({ error: 'Неизвестный режим загрузки' });
  } catch (e) {
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}
