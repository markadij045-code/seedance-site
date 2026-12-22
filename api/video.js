import { refundMiceByTask } from '../lib/mice.js';

export default async function handler(req, res) {
  const key = process.env.COMETAPI_KEY;
  if (!key) {
    return res.status(500).json({ error: 'Не настроен ключ API' });
  }

  const taskId = req.query.taskId;
  if (!taskId) {
    return res.status(400).json({ error: 'Нет taskId' });
  }

  try {
    // Если задача провалилась у провайдера — возвращаем мышки владельцу задачи (идемпотентно).
    let failed = false;
    try {
      const sr = await fetch('https://api.cometapi.com/v1/videos/' + taskId, {
        headers: { 'Authorization': 'Bearer ' + key }
      });
      if (sr.ok) {
        const sd = await sr.json().catch(function () { return null; });
        const st = sd && (sd.status || sd.task_status || sd.state);
        if (st && /fail|error|cancel/i.test(String(st))) failed = true;
      }
    } catch (e) {
      // статус недоступен — работаем как раньше, по контенту
    }

    if (failed) {
      const r = await refundMiceByTask(taskId, 'Генерация видео не завершилась: возврат мышек');
      return res.status(502).json({
        error: r && r.ok
          ? (r.already ? 'Генерация не удалась. Мышки уже возвращены ранее.' : 'Генерация не удалась. Мышки возвращены на баланс.')
          : 'Генерация не удалась. Напиши в поддержку.'
      });
    }

    const r = await fetch('https://api.cometapi.com/v1/videos/' + taskId + '/content', {
      headers: { 'Authorization': 'Bearer ' + key }
    });

    if (!r.ok) {
      return res.status(502).json({ error: 'Не удалось получить видео' });
    }

    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', 'video/mp4');
    return res.status(200).send(buf);
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
