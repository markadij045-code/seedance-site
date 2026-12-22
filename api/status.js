import { refundMiceByTask } from '../lib/mice.js';

export default async function handler(req, res) {
  const taskId = req.query.taskId;
  if (!taskId) {
    return res.status(400).json({ error: 'Нет taskId' });
  }

  // === АВАТАР НА RANVIK: опрос /v1/tasks/{id}, готовый ролик в data[0].url ===
  if (req.query.provider === 'ranvik') {
    const rk = process.env.RANVIK_KEY;
    if (!rk) return res.status(500).json({ error: 'Не настроен ключ RANVIK_KEY' });
    try {
      const r = await fetch('https://api.ranvik.ru/v1/tasks/' + taskId, {
        headers: { 'Authorization': 'Bearer ' + rk }
      });
      const d = await r.json().catch(function () { return null; });
      if (!r.ok || !d) {
        const msg = (d && d.error && (d.error.message || d.error)) || 'Ошибка API Ranvik';
        return res.status(502).json({ error: msg });
      }
      const st = String(d.status || '').toLowerCase();
      if (st === 'completed' || st === 'succeeded') {
        const url = d.data && d.data[0] && d.data[0].url;
        if (!url) return res.json({ status: 'processing' });
        return res.json({ status: 'succeeded', videoUrl: url });
      }
      if (st === 'failed' || st === 'error' || st === 'canceled') {
        await refundMiceByTask(taskId, 'Генерация видео не завершилась: возврат мышек');
        return res.json({ status: 'failed', error: (d.error && (d.error.message || d.error)) || 'генерация не удалась' });
      }
      return res.json({ status: 'processing' });
    } catch (e) {
      return res.status(500).json({ error: 'Не удалось связаться с Ranvik: ' + e.message });
    }
  }

  // === ОСТАЛЬНЫЕ УСЛУГИ: CometAPI ===
  const key = process.env.COMETAPI_KEY;
  if (!key) {
    return res.status(500).json({ error: 'Не настроен ключ API' });
  }

  try {
    const r = await fetch('https://api.cometapi.com/v1/videos/' + taskId, {
      headers: { 'Authorization': 'Bearer ' + key }
    });

    const data = await r.json();

    if (!r.ok) {
      const msg = (data.error && (data.error.message || data.error)) || data.message || 'Ошибка API';
      return res.status(502).json({ error: msg });
    }

    const st = data.status;

    if (st === 'completed' || st === 'succeeded') {
      const videoUrl = data.url || data.video_url ||
        (data.content && data.content.url) ||
        ('/api/video?taskId=' + taskId);
      return res.json({ status: 'succeeded', videoUrl: videoUrl });
    }

    if (st === 'failed' || st === 'error') {
      await refundMiceByTask(taskId, 'Генерация видео не завершилась: возврат мышек');
      return res.json({ status: 'failed', error: data.error || data.last_error || 'генерация не удалась' });
    }

    return res.json({ status: 'processing' });
  } catch (e) {
    return res.status(500).json({ error: 'Не удалось связаться с API: ' + e.message });
  }
}
