import { readLedger, writeLedger, getBalance, estimateCost } from '../lib/ledger.js';
import { refundFull } from '../lib/refund.js';

// Сбой после оплаты: автоматически возвращаем деньги на карту (оферта, раздел 7).
async function failPaid(res, status, msg, paymentId, isAdmin) {
  if (!isAdmin && paymentId) {
    const r = await refundFull(paymentId, msg);
    if (r && r.ok) msg += ' Оплата возвращена автоматически на карту.';
    else if (r && r.error === 'возврат уже выполнен') msg += ' Оплата уже возвращена ранее.';
    else msg += ' Оплата сохранена: напиши в поддержку, вернём вручную.';
  }
  return res.status(status).json({ error: msg });
}

// === МАППИНГ ВИДЕО-МОДЕЛЕЙ ===
// HappyWan (Alibaba Wan) живёт на Ranvik: принимает всю лестницу размеров включая 480p и до 45 сек.
// Seedance остаётся на CometAPI.
const MODELS = {
  'wan-3.0': { name: 'HappyWan', basePrice: 99, perSecond: 10, maxDuration: 45, apiModel: 'happywan', provider: 'ranvik' },
  'seedance-2.0': { name: 'Seedance 2.0', basePrice: 129, perSecond: 15, maxDuration: 15, apiModel: 'doubao-seedance-2-0', provider: 'cometapi' },
  'seedance-2.5': { name: 'Seedance 2.5', basePrice: 199, perSecond: 30, maxDuration: 30, apiModel: 'seedance-2-5', provider: 'cometapi' }
};

// === TTS ГОЛОСА: Gemini нативно (OpenAI tts-1 на CometAPI отдаёт 503) ===
const TTS_VOICES = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];
const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const GEMINI_VOICE_MAP = { alloy: 'Kore', echo: 'Puck', fable: 'Charon', onyx: 'Fenrir', nova: 'Aoede', shimmer: 'Leda' };
const MAX_TEXT_CHARS = 480;

// === МОДЕЛИ КАРТИНОК ===
const GEMINI_IMAGE_MODELS = {
  'nano-banana': 'gemini-3.1-flash-image-preview',
  'nano-banana-2': 'gemini-3.1-flash-image-preview',
  'nano-banana-2.1': 'gemini-nano-banana-2.1'
};
const GEMINI_IMAGE_MODELS = {
  'nano-banana': 'gemini-3.1-flash-image-preview',
  'nano-banana-2': 'gemini-3.1-flash-image-preview',
  'nano-banana-2.1': 'gemini-nano-banana-2.1',
  'nano-banana-3': 'gemini-nano-banana-3'
};
const IMAGE_ASPECTS = { '1:1': '1:1', '16:9': '16:9', '9:16': '9:16', '4:3': '4:3', '3:4': '3:4' };
const SIZE_BY_ASPECT = { '1:1': '1024x1024', '16:9': '1024x576', '9:16': '576x1024', '4:3': '1024x768', '3:4': '768x1024' };

const ORIGIN = 'https://www.yoshkin-kot.online';
const RANVIK_BASE = 'https://api.ranvik.ru';

// Родные пары HappyWan по качеству (480p/720p/1080p), включая настоящие 1080p.
const RANVIK_SIZE_BY_QUALITY = {
  '480p': { '21:9': '992x432', '16:9': '854x480', '4:3': '752x560', '1:1': '640x640', '3:4': '560x752', '9:16': '480x854' },
  '720p': { '21:9': '1470x630', '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280' },
  '1080p': { '21:9': '2206x946', '16:9': '1920x1080', '4:3': '1664x1248', '1:1': '1440x1440', '3:4': '1248x1664', '9:16': '1080x1920' }
};

// Кладём буфер на нашу полку и возвращаем полную публичную ссылку (Ranvik принимает URL/UUID/base64).
async function shelfPut(buf, mime, name) {
  const r = await fetch('http://127.0.0.1:3000/api/upload?put=1&name=' + encodeURIComponent(name) + '&type=' + encodeURIComponent(mime), {
    method: 'POST',
    headers: { 'Content-Type': mime },
    body: buf
  });
  const d = await r.json();
  if (!r.ok || !d.url) throw new Error('полка не приняла файл');
  return d.url.indexOf('http') === 0 ? d.url : ORIGIN + d.url;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Метод не поддерживается' });
  }

  const key = process.env.COMETAPI_KEY;
  if (!key) return res.status(500).json({ error: 'Не настроен ключ API (COMETAPI_KEY)' });

  const body = req.body || {};
  const isAdmin = !!process.env.ADMIN_SECRET && body.adminPassword === process.env.ADMIN_SECRET;

  let service = body.service || 'text2video';
  if (service === 'text30') service = 'text2video';

  // ============================================================
  // === TEXT2IMAGE — ГЕНЕРАЦИЯ И ПРАВКА КАРТИНОК (СИНХРОННО) ===
  // ============================================================
  if (service === 'text2image') {
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Нужен промпт' });

    const modelKey = body.model || 'gpt-image-1.5';
    const aspect = IMAGE_ASPECTS[body.aspect] || '1:1';
    let count = parseInt(body.count, 10);
    if (!(count >= 1) || count > 4) count = 1;

    const paymentId = body.paymentId;
    if (!isAdmin) {
      if (!paymentId) return res.status(403).json({ error: 'Генерация доступна только после оплаты' });
      const shopId = process.env.YOOKASSA_SHOP_ID;
      const secret = process.env.YOOKASSA_SECRET_KEY;
      if (!shopId || !secret) return res.status(500).json({ error: 'ЮKassa не настроена' });
      const auth = 'Basic ' + Buffer.from(shopId + ':' + secret).toString('base64');
      const pr = await fetch('https://api.yookassa.ru/v3/payments/' + paymentId, { headers: { 'Authorization': auth } });
      const pdata = await pr.json();
      if (!pr.ok || pdata.status !== 'succeeded') {
        return res.status(403).json({ error: 'Оплата не найдена или не завершена' });
      }
    }

    const bal = await getBalance();
    if (bal !== null && bal < 0.06 * count) {
      return failPaid(res, 503, 'Сервис временно недоступен: недостаточно ресурсов генерации', paymentId, isAdmin);
    }

    let ref = null;
    if (typeof body.refImage === 'string' && body.refImage.length > 100) {
      let b64 = body.refImage, mime = 'image/jpeg';
      if (b64.startsWith('data:')) {
        const comma = b64.indexOf(',');
        const header = b64.slice(0, comma);
        b64 = b64.slice(comma + 1);
        if (header.indexOf('image/png') !== -1) mime = 'image/png';
        else if (header.indexOf('image/webp') !== -1) mime = 'image/webp';
      }
      const buf = Buffer.from(b64, 'base64');
      if (buf.length < 100) return res.status(400).json({ error: 'Не удалось прочитать картинку' });
      if (buf.length > 20 * 1024 * 1024) return res.status(400).json({ error: 'Файл слишком большой (максимум 20 МБ)' });
      ref = { mime, buffer: buf };
    }

    try {
      if (GEMINI_IMAGE_MODELS[modelKey]) {
        const modelId = GEMINI_IMAGE_MODELS[modelKey];
        const baseParts = [{ text: prompt }];
        if (ref) baseParts.push({ inlineData: { mimeType: ref.mime, data: ref.buffer.toString('base64') } });

        const runOne = async () => {
          const r = await fetch('https://api.cometapi.com/v1beta/models/' + modelId + ':generateContent', {
            method: 'POST',
            headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: baseParts }],
              generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } }
            })
          });
          const data = await r.json();
          if (!r.ok) throw new Error((data && data.error && data.error.message) || 'модель отказала');
          const op = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
          let fi = null;
          if (op) {
            for (let i = op.length - 1; i >= 0; i--) {
              if (op[i].thought) continue;
              if (op[i].inlineData && op[i].inlineData.data) { fi = op[i].inlineData; break; }
            }
          }
          if (!fi) throw new Error('модель не вернула картинку, попробуй другой промпт');
          return { data: fi.data, mime: fi.mimeType || 'image/png' };
        };

        const results = await Promise.all(Array.from({ length: count }, runOne));
        if (count === 1) return res.json({ image: results[0].data, mime: results[0].mime, model: modelKey });
        return res.json({ images: results.map(x => x.data), mime: results[0].mime, model: modelKey });
      }

      if (!OPENAI_IMAGE_MODELS[modelKey]) return res.status(400).json({ error: 'Неизвестная модель картинки' });
      const apiModel = OPENAI_IMAGE_MODELS[modelKey];
      const sizeStr = SIZE_BY_ASPECT[aspect] || '1024x1024';

      if (ref) {
        const fd = new FormData();
        fd.append('model', apiModel);
        fd.append('image', new Blob([ref.buffer], { type: ref.mime }), 'image.' + (ref.mime.indexOf('png') !== -1 ? 'png' : (ref.mime.indexOf('webp') !== -1 ? 'webp' : 'jpg')));
        fd.append('prompt', prompt);
        fd.append('n', String(count));
        fd.append('size', sizeStr);
        const r = await fetch('https://api.cometapi.com/v1/images/edits', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key },
          body: fd
        });
        const data = await r.json();
        if (!r.ok) return failPaid(res, 502, 'Модель отказала править картинку: ' + ((data && data.error && data.error.message) || 'попробуй другой промпт или другую модель'), paymentId, isAdmin);
        const imgs = (data && data.data) || [];
        if (!imgs.length) return failPaid(res, 502, 'Модель не вернула результат правки', paymentId, isAdmin);
        if (count === 1) return res.json({ image: imgs[0].b64_json, mime: 'image/png', model: modelKey });
        return res.json({ images: imgs.map(x => x.b64_json), mime: 'image/png', model: modelKey });
      }

      const r = await fetch('https://api.cometapi.com/v1/images/generations', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: apiModel, prompt: prompt, n: count, size: sizeStr })
      });
      const data = await r.json();
      if (!r.ok) return failPaid(res, 502, 'Модель отказала: ' + ((data && data.error && data.error.message) || 'попробуй ещё раз'), paymentId, isAdmin);
      const imgs = (data && data.data) || [];
      if (!imgs.length) return failPaid(res, 502, 'Модель не вернула картинки', paymentId, isAdmin);
      if (count === 1) return res.json({ image: imgs[0].b64_json, mime: 'image/png', model: modelKey });
      return res.json({ images: imgs.map(x => x.b64_json), mime: 'image/png', model: modelKey });
    } catch (e) {
      return failPaid(res, 502, 'Не удалось связаться с моделью: ' + (e && e.message ? e.message : 'ошибка'), paymentId, isAdmin);
    }
  }

  // ============================================================
  // === ВИДЕО-УСЛУГИ ===
  // ============================================================
  const modelKey = body.model || 'seedance-2.5';
  const enhancePrompt = body.enhancePrompt !== false;
  const selectedModel = MODELS[modelKey] || MODELS['seedance-2.5'];

  const voiceMode = body.voiceMode || 'audio';
  const voiceText = typeof body.text === 'string' ? body.text.trim() : '';
  const voicePick = typeof body.voice === 'string' ? body.voice : 'nova';

  const BASE = { cartoon: 299, animate: 299 };
  const PER_SEC = 30;
  const QUALITY_SURCHARGE = { '480p': 0, '720p': 200, '1080p': 300 };
  const SEEDANCE_SERVICES = { text2video: true, animate: true, cartoon: true };

  const SIZE_BY_QUALITY = {
    '480p': { '21:9': '992x432', '16:9': '854x480', '4:3': '752x560', '1:1': '640x640', '3:4': '560x752', '9:16': '480x854' },
    '720p': { '21:9': '1470x630', '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280' },
    '1080p': { '21:9': '1470x630', '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280' }
  };

  const NEEDS = {
    text2video: {},
    animate: { image: true },
    toon: { image: true },
    cartoon: { image: true },
    avatar: { image: true, audio: true }
  };

  const needs = NEEDS[service];
  if (!needs) return res.status(400).json({ error: 'Неизвестная услуга' });

  let quality = (body.quality === '720p' || body.quality === '1080p') ? body.quality : '480p';
  if (!SEEDANCE_SERVICES[service]) quality = '480p';
  const surcharge = SEEDANCE_SERVICES[service] ? QUALITY_SURCHARGE[quality] : 0;

  let seconds = parseInt(body.seconds, 10);
  let expectedPrice;

  if (service === 'avatar') {
    expectedPrice = 499;
    if (!seconds || seconds < 1) seconds = 1;
    if (seconds > 30) seconds = 30;
  } else if (service === 'text2video') {
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > selectedModel.maxDuration) seconds = selectedModel.maxDuration;
    expectedPrice = selectedModel.basePrice + (seconds - 5) * selectedModel.perSecond + surcharge;
  } else if (BASE[service]) {
    if (!seconds || seconds < 5) seconds = 5;
    if (seconds > 30) seconds = 30;
    expectedPrice = BASE[service] + (seconds - 5) * PER_SEC + surcharge;
  } else {
    seconds = 5;
    expectedPrice = 199;
  }

  let paidAmount = null;
  const paymentId = body.paymentId;

  if (!isAdmin) {
    if (!paymentId) return res.status(403).json({ error: 'Генерация доступна только после оплаты' });

    const shopId = process.env.YOOKASSA_SHOP_ID;
    const secret = process.env.YOOKASSA_SECRET_KEY;
    if (!shopId || !secret) return res.status(500).json({ error: 'ЮKassa не настроена' });

    const auth = 'Basic ' + Buffer.from(shopId + ':' + secret).toString('base64');
    const pr = await fetch('https://api.yookassa.ru/v3/payments/' + paymentId, { headers: { 'Authorization': auth } });
    const pdata = await pr.json();
    if (!pr.ok || pdata.status !== 'succeeded') {
      return res.status(403).json({ error: 'Оплата не найдена или не завершена' });
    }
    const paid = parseFloat(pdata.amount && pdata.amount.value);
    if (pdata.currency !== 'RUB' || !(paid >= expectedPrice)) {
      return res.status(403).json({ error: 'Сумма оплаты не соответствует выбранной услуге' });
    }
    paidAmount = paid;
  }

  const ledger = await readLedger();
  if (!ledger.payments) ledger.payments = {};
  const rec = paymentId ? (ledger.payments[paymentId] || null) : null;

  if (!isAdmin && paymentId) {
    const TASK_SERVICES = { text2video: true, animate: true, avatar: true };
    if (TASK_SERVICES[service] && rec && rec.taskId) {
      return res.json({ taskId: rec.taskId, upscale: !!rec.upscale, cached: true, provider: rec.provider || 'cometapi' });
    }
    if ((service === 'toon' || service === 'cartoon') && rec && (rec.toonCalls || 0) >= 3) {
      return res.status(403).json({ error: 'Лимит попыток создания арта для этой оплаты исчерпан — напиши в поддержку, поможем' });
    }
    const est = estimateCost(service, seconds, quality);
    const bal = await getBalance();
    if (bal !== null && bal < est * 1.15) {
      return failPaid(res, 503, 'Сервис временно недоступен: недостаточно ресурсов генерации', paymentId, isAdmin);
    }
  }

  const prompt = String(body.prompt || '').trim();
  const aspect = body.aspect || '16:9';
  const size = (SIZE_BY_QUALITY[quality] && SIZE_BY_QUALITY[quality][aspect]) || SIZE_BY_QUALITY[quality]['16:9'];
  const model = process.env.SEEDANCE_MODEL || 'seedance-2-5';

  if (service === 'text2video' && !prompt) {
    return res.status(400).json({ error: 'Нужен промпт' });
  }

  let img = null, vid = null, aud = null;
  if (needs.image) {
    if (!body.image) return res.status(400).json({ error: 'Нужно загрузить картинку' });
    img = await resolveMedia(body.image, 'image');
    if (img.error) return res.status(400).json({ error: img.error });
  }
  if (needs.video) {
    if (!body.video) return res.status(400).json({ error: 'Нужно загрузить видео' });
    vid = await resolveMedia(body.video, 'video');
    if (vid.error) return res.status(400).json({ error: vid.error });
  }

  if (needs.audio) {
    const isAvatarWithText = service === 'avatar' && voiceMode === 'text';
    if (!isAvatarWithText) {
      if (!body.audio) return res.status(400).json({ error: 'Нужно загрузить аудио' });
      aud = await resolveMedia(body.audio, 'audio');
      if (aud.error) return res.status(400).json({ error: aud.error });
    }
  }

  if (service === 'avatar' && voiceMode === 'text') {
    if (!voiceText) return res.status(400).json({ error: 'Нужен текст для озвучки' });
    if (voiceText.length > MAX_TEXT_CHARS) {
      return res.status(400).json({ error: 'Текст длиннее ' + MAX_TEXT_CHARS + ' символов — сократи до 30 секунд речи' });
    }
    if (TTS_VOICES.indexOf(voicePick) === -1) {
      return res.status(400).json({ error: 'Неизвестный голос. Доступны: ' + TTS_VOICES.join(', ') });
    }
    try {
      const ttsRes = await fetch('https://api.cometapi.com/v1beta/models/' + GEMINI_TTS_MODEL + ':generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Say naturally: ' + voiceText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_VOICE_MAP[voicePick] || 'Kore' } } }
          }
        })
      });
      const td = await ttsRes.json();
      if (!ttsRes.ok) {
        return failPaid(res, 502, 'Не удалось озвучить текст: ' + ((td && td.error && td.error.message) || 'ошибка API'), paymentId, isAdmin);
      }
      const parts = td.candidates && td.candidates[0] && td.candidates[0].content && td.candidates[0].content.parts;
      let inline = null;
      if (parts) for (let i = 0; i < parts.length; i++) if (parts[i].inlineData && parts[i].inlineData.data) { inline = parts[i].inlineData; break; }
      if (!inline) return failPaid(res, 502, 'Не удалось озвучить текст: пустой ответ', paymentId, isAdmin);
      const audioBuf = Buffer.from(inline.data, 'base64');
      if (audioBuf.length < 500) return failPaid(res, 502, 'Не удалось озвучить текст: пустой ответ', paymentId, isAdmin);
      aud = { mime: inline.mimeType || 'audio/wav', buffer: audioBuf };
    } catch (e) {
      return failPaid(res, 502, 'Не удалось озвучить текст: ' + (e && e.message ? e.message : 'сетевая ошибка'), paymentId, isAdmin);
    }
    seconds = 30;
  }

  var refs = [];
  var refsIn = Array.isArray(body.refs) ? body.refs.slice(0, 10) : (body.refImage ? [body.refImage] : []);
  for (var ri = 0; ri < refsIn.length; ri++) {
    var rr = await resolveMedia(refsIn[ri], 'image');
    if (rr.error) return res.status(400).json({ error: 'Референс ' + (ri + 1) + ': ' + rr.error });
    refs.push(rr);
  }

  var refVid = null;
  if (body.refVideo && SEEDANCE_SERVICES[service]) {
    refVid = await resolveMedia(body.refVideo, 'video');
    if (refVid.error) return res.status(400).json({ error: 'Видео-референс: ' + refVid.error });
  }

  var refAud = null;
  if (body.refAudio && SEEDANCE_SERVICES[service]) {
    if (refs.length === 0 && !refVid && !img) {
      return res.status(400).json({ error: 'Звук-референс работает только вместе с картинкой или видео' });
    }
    refAud = await resolveMedia(body.refAudio, 'audio');
    if (refAud.error) return res.status(400).json({ error: 'Звук-референс: ' + refAud.error });
  }

  async function enhancePromptText(text, nImages, hasVideo, hasAudio) {
    const hasCyrillic = /[а-яА-ЯёЁ]/.test(text);

    if (!enhancePrompt) {
      let result = text;
      if (hasCyrillic) {
        const translatePrompt = 'Translate this video generation prompt to English, keep it concise:\n\n' + text;
        try {
          const r = await fetch('https://api.cometapi.com/v1beta/models/gemini-2.0-flash:generateContent', {
            method: 'POST',
            headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: translatePrompt }] }],
              generationConfig: { responseModalities: ['TEXT'] }
            })
          });
          const data = await r.json();
          if (r.ok && data.candidates && data.candidates[0]) {
            const parts = data.candidates[0].content && data.candidates[0].content.parts;
            if (parts && parts[0] && parts[0].text) {
              result = parts[0].text.trim();
            }
          }
        } catch (e) {
        }
      }
      return withRoles(result, nImages, hasVideo, hasAudio);
    }

    const enhanceSystemPrompt = `You are a professional video generation prompt engineer. Transform the user's simple description into a detailed cinematic English prompt. Add: camera movement, lighting, atmosphere, visual details. Keep it under 100 words. Output ONLY the enhanced prompt, no explanations.

User's description: ${text}

References available: ${nImages} image(s)${hasVideo ? ', 1 video reference' : ''}${hasAudio ? ', 1 audio reference' : ''}`;

    try {
      const r = await fetch('https://api.cometapi.com/v1beta/models/gemini-2.0-flash:generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: enhanceSystemPrompt }] }],
          generationConfig: { responseModalities: ['TEXT'] }
        })
      });
      const data = await r.json();
      if (r.ok && data.candidates && data.candidates[0]) {
        const parts = data.candidates[0].content && data.candidates[0].content.parts;
        if (parts && parts[0] && parts[0].text) {
          return withRoles(parts[0].text.trim(), nImages, hasVideo, hasAudio);
        }
      }
    } catch (e) {
    }

    return withRoles(text, nImages, hasVideo, hasAudio);
  }

  function withRoles(p, nImages, hasVideo, hasAudio) {
    if (p.indexOf('@Image') !== -1 || p.indexOf('@Video') !== -1 || p.indexOf('@Audio') !== -1) return p;
    var parts = [];
    if (nImages > 0) parts.push(nImages === 1 ? '@Image1 as the visual reference' : '@Image1-@Image' + nImages + ' as visual references');
    if (hasVideo) parts.push('@Video1 as the camera and motion guide');
    if (hasAudio) parts.push('@Audio1 as the sound and rhythm guide');
    if (!parts.length) return p;
    return p + ' Use ' + parts.join(', ') + '.';
  }

  try {
    if (service === 'toon' || service === 'cartoon') {
      if (!isAdmin && paymentId) {
        const r2 = ledger.payments[paymentId] || (ledger.payments[paymentId] = {});
        r2.toonCalls = (r2.toonCalls || 0) + 1;
        r2.service = service;
        if (paidAmount !== null) r2.amount = paidAmount;
        await writeLedger(ledger);
      }
      const userScene = String(body.prompt || '').trim();
      const stylePrompt = 'Transform this photo into a 3D animated movie character in Pixar style. Keep the person recognizable but clearly cartoonish. Bright friendly colors, clean simple background.' + (userScene ? ' Scene and action: ' + userScene : '');
      const geminiAspect = (['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'].indexOf(aspect) !== -1) ? aspect : '1:1';
      const r = await fetch('https://api.cometapi.com/v1beta/models/gemini-3.1-flash-image-preview:generateContent', {
        method: 'POST',
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: stylePrompt }, { inlineData: { mimeType: img.mime, data: img.buffer.toString('base64') } }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: geminiAspect } }
        })
      });
      const data = await r.json();
      if (!r.ok) return failPaid(res, 502, 'Не удалось создать арт, попробуйте ещё раз', paymentId, isAdmin);
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      let finalImage = null;
      if (parts) {
        for (let i = parts.length - 1; i >= 0; i--) {
          if (parts[i].thought) continue;
          if (parts[i].inlineData && parts[i].inlineData.data) { finalImage = parts[i].inlineData; break; }
        }
      }
      if (!finalImage) return failPaid(res, 502, 'Не удалось создать арт, попробуйте ещё раз', paymentId, isAdmin);
      return res.json({ image: finalImage.data, mime: finalImage.mimeType || 'image/png' });
    }

    // === АВАТАР: Ranvik kling-avatar-20 ===
    if (service === 'avatar') {
      const rk = process.env.RANVIK_KEY;
      if (!rk) return failPaid(res, 500, 'Не настроен ключ RANVIK_KEY для аватара', paymentId, isAdmin);
      const ts = Date.now();
      let imgUrl, audUrl;
      try {
        imgUrl = await shelfPut(img.buffer, img.mime, 'avatar-img-' + ts + '.jpg');
        audUrl = await shelfPut(aud.buffer, aud.mime, 'avatar-aud-' + ts + '.wav');
      } catch (e) {
        return failPaid(res, 502, 'Не удалось подготовить файлы аватара: ' + (e && e.message ? e.message : 'ошибка'), paymentId, isAdmin);
      }
      const rr = await fetch(RANVIK_BASE + '/v1/videos/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rk },
        body: JSON.stringify({
          model: 'kling-avatar-20',
          positivePrompt: prompt || 'The character on the image speaks naturally with living facial expressions and gentle head movements',
          numberResults: 1,
          outputFormat: 'MP4',
          outputQuality: 95,
          inputs: { image: imgUrl, audio: audUrl },
          safety: { checkContent: false }
        })
      });
      const rd = await rr.json().catch(function () { return null; });
      if (!rr.ok || !rd || !rd.id) {
        const em = (rd && rd.error && (rd.error.message || rd.error)) || ('HTTP ' + rr.status);
        return failPaid(res, 502, 'Аватар не создан: ' + em, paymentId, isAdmin);
      }
      if (!isAdmin && paymentId) {
        const r2 = ledger.payments[paymentId] || (ledger.payments[paymentId] = {});
        r2.taskId = String(rd.id);
        r2.service = service;
        r2.provider = 'ranvik';
        r2.seconds = seconds;
        r2.voiceMode = voiceMode;
        if (voiceMode === 'text') { r2.voice = voicePick; r2.textLen = voiceText.length; }
        if (paidAmount !== null) r2.amount = paidAmount;
        r2.createdAt = Date.now();
        await writeLedger(ledger);
      }
      return res.json({ taskId: String(rd.id), provider: 'ranvik', upscale: false });
    }

    // === HAPPYWAN: Ranvik happywan, размеры парами width×height, до 45 сек, родные 1080p ===
    // inputs — только непустые массивы (доки: min 1); operation reference — только когда референсы есть.
    if (selectedModel.provider === 'ranvik' && (service === 'text2video' || service === 'animate')) {
      const rk = process.env.RANVIK_KEY;
      if (!rk) return failPaid(res, 500, 'Не настроен ключ RANVIK_KEY для HappyWan', paymentId, isAdmin);
      const ts = Date.now();
      const pair = (RANVIK_SIZE_BY_QUALITY[quality] && RANVIK_SIZE_BY_QUALITY[quality][aspect]) || RANVIK_SIZE_BY_QUALITY[quality]['16:9'];
      const wh = pair.split('x');
      const imagesIn = service === 'animate' ? [img].concat(refs) : refs;
      let refImages = [], refVideos = [], refAudios = [];
      try {
        for (var ii = 0; ii < imagesIn.length; ii++) {
          refImages.push(await shelfPut(imagesIn[ii].buffer, imagesIn[ii].mime, 'hw-img-' + ts + '-' + ii + '.jpg'));
        }
        if (refVid) refVideos.push(await shelfPut(refVid.buffer, refVid.mime, 'hw-vid-' + ts + '.mp4'));
        if (refAud) refAudios.push(await shelfPut(refAud.buffer, refAud.mime, 'hw-aud-' + ts + '.mp3'));
      } catch (e) {
        return failPaid(res, 502, 'Не удалось подготовить референсы: ' + (e && e.message ? e.message : 'ошибка'), paymentId, isAdmin);
      }
      const enhanced = await enhancePromptText(prompt || 'The scene comes alive: natural smooth motion, gentle camera movement', imagesIn.length, !!refVid, !!refAud);
      const inputs = {};
      if (refImages.length) inputs.referenceImages = refImages;
      if (refVideos.length) inputs.referenceVideos = refVideos;
      if (refAudios.length) inputs.referenceAudios = refAudios;
      const hasRefs = Object.keys(inputs).length > 0;
      const settings = { audio: true };
      if (hasRefs) settings.operation = 'reference';
      const payload = {
        model: 'happywan',
        positivePrompt: enhanced,
        width: parseInt(wh[0], 10),
        height: parseInt(wh[1], 10),
        duration: seconds,
        numberResults: 1,
        outputType: 'URL',
        outputFormat: 'MP4',
        outputQuality: 95,
        settings: settings,
        safety: { blockContent: false }
      };
      if (hasRefs) payload.inputs = inputs;
      const rr = await fetch(RANVIK_BASE + '/v1/videos/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + rk },
        body: JSON.stringify(payload)
      });
      const rd = await rr.json().catch(function () { return null; });
      if (!rr.ok || !rd || !rd.id) {
        const em = (rd && rd.error && (rd.error.message || rd.error)) || ('HTTP ' + rr.status);
        return failPaid(res, 502, 'HappyWan не создал видео: ' + em, paymentId, isAdmin);
      }
      if (!isAdmin && paymentId) {
        const r2 = ledger.payments[paymentId] || (ledger.payments[paymentId] = {});
        r2.taskId = String(rd.id);
        r2.service = service;
        r2.provider = 'ranvik';
        r2.seconds = seconds;
        r2.quality = quality;
        r2.model = modelKey;
        r2.enhancePrompt = enhancePrompt;
        if (paidAmount !== null) r2.amount = paidAmount;
        r2.upscale = false;
        r2.createdAt = Date.now();
        await writeLedger(ledger);
      }
      return res.json({ taskId: String(rd.id), provider: 'ranvik', upscale: false });
    }

    // === SEEDANCE: CometAPI unified /v1/videos ===
    const form = new FormData();
    form.append('seconds', String(seconds));
    form.append('size', size);

    if (service === 'animate') {
      var images2 = [img].concat(refs);
      form.append('model', model);
      const enhancedPrompt = await enhancePromptText(prompt || 'The scene comes alive: natural smooth motion, gentle camera movement', images2.length, !!refVid, !!refAud);
      form.append('prompt', enhancedPrompt);
      for (var ai = 0; ai < images2.length; ai++) {
        form.append('input_reference', new Blob([images2[ai].buffer], { type: images2[ai].mime }), 'ref' + ai + '.jpg');
      }
      if (refVid) form.append('reference_videos', new Blob([refVid.buffer], { type: refVid.mime }), 'motionref.mp4');
      if (refAud) form.append('reference_audios', new Blob([refAud.buffer], { type: refAud.mime }), 'soundref.mp3');
    } else {
      form.append('model', selectedModel.apiModel);
      const enhancedPrompt = await enhancePromptText(prompt, refs.length, !!refVid, !!refAud);
      form.append('prompt', enhancedPrompt);
      for (var ti = 0; ti < refs.length; ti++) {
        form.append('input_reference', new Blob([refs[ti].buffer], { type: refs[ti].mime }), 'ref' + ti + '.jpg');
      }
      if (refVid) form.append('reference_videos', new Blob([refVid.buffer], { type: refVid.mime }), 'motionref.mp4');
      if (refAud) form.append('reference_audios', new Blob([refAud.buffer], { type: refAud.mime }), 'soundref.mp3');
    }

    const r = await fetch('https://api.cometapi.com/v1/videos', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + key },
      body: form
    });
    const data = await r.json();
    if (!r.ok) return failPaid(res, 502, 'Не удалось создать видео, попробуйте ещё раз', paymentId, isAdmin);
    const taskId = data.id || data.task_id;
    if (!taskId) return failPaid(res, 502, 'Не удалось создать видео, попробуйте ещё раз', paymentId, isAdmin);

    if (!isAdmin && paymentId) {
      const r2 = ledger.payments[paymentId] || (ledger.payments[paymentId] = {});
      r2.taskId = taskId;
      r2.service = service;
      r2.seconds = seconds;
      r2.quality = quality;
      r2.model = modelKey;
      r2.enhancePrompt = enhancePrompt;
      r2.provider = 'cometapi';
      if (paidAmount !== null) r2.amount = paidAmount;
      r2.upscale = quality === '1080p';
      r2.createdAt = Date.now();
      await writeLedger(ledger);
    }

    return res.json({ taskId: taskId, provider: 'cometapi', upscale: quality === '1080p' });
  } catch (e) {
    return failPaid(res, 500, 'Не удалось создать видео, попробуйте ещё раз', paymentId, isAdmin);
  }
}

async function resolveMedia(value, kind) {
  const limits = { image: 20 * 1024 * 1024, video: 50 * 1024 * 1024, audio: 15 * 1024 * 1024 };
  try {
    if (typeof value === 'string' && value.startsWith('data:')) {
      const comma = value.indexOf(',');
      if (comma === -1) return { error: 'Не удалось прочитать файл' };
      const header = value.slice(0, comma);
      let mime;
      if (kind === 'image') {
        if (header.indexOf('image/png') !== -1) mime = 'image/png';
        else if (header.indexOf('image/jpeg') !== -1 || header.indexOf('image/jpg') !== -1) mime = 'image/jpeg';
        else if (header.indexOf('image/webp') !== -1) mime = 'image/webp';
        else return { error: 'Поддерживаются только JPG, PNG и WebP' };
      } else if (kind === 'video') {
        if (header.indexOf('video/webm') !== -1) mime = 'video/webm';
        else if (header.indexOf('video/mp4') !== -1) mime = 'video/mp4';
        else return { error: 'Видео должно быть в формате MP4' };
      } else {
        if (header.indexOf('audio/') === -1) return { error: 'Поддерживаются аудио MP3/WAV' };
        mime = header.slice(5).split(';')[0];
      }
      const base64 = value.slice(comma + 1);
      if (base64.length < 100) return { error: 'Не удалось прочитать файл' };
      const buf = Buffer.from(base64, 'base64');
      if (buf.length > limits[kind]) return { error: tooBigMsg(kind) };
      return { mime: mime, buffer: buf };
    }
    if (typeof value === 'string' && value.startsWith('http')) {
      const r = await fetch(value);
      if (!r.ok) return { error: 'Не удалось загрузить файл' };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > limits[kind]) return { error: tooBigMsg(kind) };
      const ct = r.headers.get('content-type') || (kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : 'audio/mpeg');
      return { mime: ct.split(';')[0], buffer: buf };
    }
    if (typeof value === 'string' && value.startsWith('/')) {
      const r = await fetch(ORIGIN + value);
      if (!r.ok) return { error: 'Не удалось загрузить файл' };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > limits[kind]) return { error: tooBigMsg(kind) };
      const ct = r.headers.get('content-type') || (kind === 'image' ? 'image/jpeg' : kind === 'video' ? 'video/mp4' : 'audio/mpeg');
      return { mime: ct.split(';')[0], buffer: buf };
    }
    return { error: 'Не удалось прочитать файл' };
  } catch (e) {
    return { error: 'Не удалось прочитать файл' };
  }
}

function tooBigMsg(kind) {
  if (kind === 'video') return 'Видео слишком большое (максимум 50 МБ)';
  if (kind === 'audio') return 'Аудио слишком большое (максимум 15 МБ)';
  return 'Файл слишком большой (максимум 20 МБ)';
}
