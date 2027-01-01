import crypto from 'node:crypto';
import { getBalance, estimateCost } from '../lib/ledger.js';
import { videoPrice, legacyVideoPrice, imagePrice, normImageCount } from '../lib/pricing.js';
import { spendMice, refundMice, attachSpendTask, findSpendByRequest } from '../lib/mice.js';

function tokenOf(req, body) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return typeof body.token === 'string' ? body.token : '';
}
function sessionHash(tok) {
  return crypto.createHash('sha256').update(String(tok)).digest('hex').slice(0, 32);
}

// Защита от двойного списания при повторном запросе с тем же requestId в этом процессе.
const inflight = new Map();

// Сбой после списания мышек: возврат ровно один раз на запрос (refundMice сам идемпотентен).
function failAfterSpend(res, spendId, isAdmin) {
  let refunded = false;
  return async function fail(status, msg) {
    if (!isAdmin && spendId && !refunded) {
      refunded = true;
      try {
        const r = await refundMice(spendId, msg);
        if (r && r.ok && !r.already) msg += ' Мышки возвращены на баланс.';
        else if (r && r.ok && r.already) msg += ' Мышки уже возвращены ранее.';
        else msg += ' Мышки не удалось вернуть автоматически — напиши в поддержку, вернём вручную.';
      } catch (e) {
        msg += ' Мышки не удалось вернуть автоматически — напиши в поддержку, вернём вручную.';
      }
    }
    return res.status(status).json({ error: msg });
  };
}

// Повторный запрос с тем же requestId: отдаём кэш taskId из записи списания
// или просим подождать, чтобы не списать мышки второй раз.
async function checkRepeat(res, tok, requestId) {
  if (!requestId) return { key: null };
  const prev = await findSpendByRequest(tok, requestId);
  if (prev && !prev.refunded) {
    if (prev.taskId) {
      res.json({ taskId: prev.taskId, provider: prev.provider || 'cometapi', upscale: !!prev.upscale, cached: true });
      return { done: true };
    }
    res.status(409).json({ error: 'Этот запрос уже выполняется или выполнен — не отправляй его повторно' });
    return { done: true };
  }
  const key = sessionHash(tok).slice(0, 16) + ':' + requestId;
  if (inflight.has(key)) {
    res.status(409).json({ error: 'Генерация уже запущена — дождись ответа' });
    return { done: true };
  }
  inflight.set(key, Date.now());
  return { key: key };
}

function spendError(res, sp) {
  const status = sp.needLogin ? 401 : (sp.needTopup ? 402 : 400);
  return res.status(status).json({
    error: sp.error,
    needLogin: !!sp.needLogin,
    needTopup: !!sp.needTopup,
    balance: sp.balance,
    need: sp.need
  });
}

// === МАППИНГ ВИДЕО-МОДЕЛЕЙ ===
// Тарифы — в lib/pricing.js; здесь только провайдер, id модели и потолок длительности.
// HappyWan (Alibaba Wan) живёт на Ranvik: принимает всю лестницу размеров включая 480p и до 45 сек.
// Seedance остаётся на CometAPI.
const MODELS = {
  'wan-3.0': { name: 'HappyWan', maxDuration: 45, apiModel: 'happywan', provider: 'cometapi' },
  'seedance-2.0': { name: 'Seedance 2.0', maxDuration: 15, apiModel: 'doubao-seedance-2-0', provider: 'cometapi' },
  'seedance-2.5': { name: 'Seedance 2.5', maxDuration: 30, apiModel: 'seedance-2-5', provider: 'cometapi' }
};

// === МОДЕЛИ КАРТИНОК ===
// Реально работают только модели Gemini-ветки; остальные пять (gen4-image, gpt-image-1.5,
// grok-image, kling-image, qwen-image) убраны из витрины images.html до появления реальных id.
const GEMINI_IMAGE_MODELS = {
  'nano-banana': 'gemini-3.1-flash-image-preview',
  'nano-banana-2': 'gemini-3.1-flash-image-preview',
  'nano-banana-2.1': 'gemini-nano-banana-2.1',
  'nano-banana-3': 'gemini-nano-banana-3'
};
const IMAGE_ASPECTS = { '1:1': '1:1', '16:9': '16:9', '9:16': '9:16', '4:3': '4:3', '3:4': '3:4' };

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
  const tok = tokenOf(req, body);
  const requestId = (typeof body.requestId === 'string' && body.requestId.trim()) ? body.requestId.trim().slice(0, 80) : '';

  let service = body.service || 'text2video';
  if (service === 'text30') service = 'text2video';

  // ============================================================
  // === TEXT2IMAGE — ГЕНЕРАЦИЯ И ПРАВКА КАРТИНОК (СИНХРОННО) ===
  // ============================================================
  if (service === 'text2image') {
    const prompt = String(body.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'Нужен промпт' });

    const modelKey = body.model || 'nano-banana-2';
    const aspect = IMAGE_ASPECTS[body.aspect] || '1:1';
    if (!GEMINI_IMAGE_MODELS[modelKey]) return res.status(400).json({ error: 'Неизвестная модель картинки' });
    const imgPr = imagePrice(modelKey, normImageCount(body.count));
    if (!imgPr) return res.status(400).json({ error: 'Неизвестная модель картинки' });
    const count = imgPr.count;
    const expectedPrice = imgPr.amount;

    let ref = null;
    if (typeof body.refImage === 'string' && body.refImage.length > 100) {
      let b64 = body.refImage, mime = 'image/jpeg';
      if (b64.startsWith('data:')) {
        const comma = b64.indexOf(',');
        if (comma === -1) return res.status(400).json({ error: 'Не удалось прочитать картинку' });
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

    // Материалы (референсы, маска, конфиг) собираем ДО списания мышек.
    const XMODE={create:'',edit:'Измени приложенное изображение по описанию, остальное сохрани без изменений. ',style:'Первое изображение — источник стиля, второе — содержание. Перенеси стиль первого на второе, сохранив композицию второго. ',inpaint:'Приложены фото и маска: белое на маске = область правки, чёрное — не трогать. Измени только белую область по описанию. ',outpaint:'Расширь сцену за пределы исходного кадра: серые поля дорисуй естественно в том же стиле и освещении, исходную часть не меняй. ',upscale:'Повтори это изображение в максимальном качестве и детализации, композицию не меняй. ',nobg:'Удали фон: оставь только главный объект на чисто белом фоне, без теней и артефактов. '};
    const xMode = XMODE[body.mode] !== undefined ? body.mode : 'create';
    const xRefs = [];
    if (Array.isArray(body.refs)) {
      for (const xr of body.refs.slice(0, 5)) {
        try { const rr = await resolveMedia(xr, 'image'); if (rr) xRefs.push(rr); } catch (e) {}
      }
    }
    let xMask = null;
    if (body.mask) {
      try { xMask = await resolveMedia(body.mask, 'image'); } catch (e) {}
    }
    const IMG_CFG = { aspectRatio: aspect };
    if (['nano-banana-2', 'nano-banana-2.1', 'nano-banana-3'].indexOf(modelKey) !== -1 && ['1K', '2K', '4K'].indexOf(body.resolution) !== -1) IMG_CFG.imageSize = body.resolution;
    const baseParts = [{ text: prompt }];
    if (ref) baseParts.push({ inlineData: { mimeType: ref.mime, data: ref.buffer.toString('base64') } });
    xRefs.forEach(function (rr) { baseParts.push({ inlineData: { mimeType: rr.mime, data: rr.buffer.toString('base64') } }); });
    if (xMask && xMode === 'inpaint') baseParts.push({ inlineData: { mimeType: xMask.mime, data: xMask.buffer.toString('base64') } });
    if (baseParts[0] && baseParts[0].text) baseParts[0].text = (XMODE[xMode] || '') + baseParts[0].text;

    // Ресурсы проверяем до списания, чтобы не гонять возврат.
    const bal = await getBalance();
    if (bal !== null && bal < 0.06 * count) {
      return res.status(503).json({ error: 'Сервис временно недоступен: недостаточно ресурсов генерации' });
    }

    let spendId = null;
    let inflightKey = null;
    if (!isAdmin) {
      const rep = await checkRepeat(res, tok, requestId);
      if (rep.done) return;
      inflightKey = rep.key;
      const sp = await spendMice(tok, expectedPrice, 'картинка: ' + modelKey + ' ×' + count, {
        sessionId: sessionHash(tok), requestId: requestId, service: 'text2image'
      });
      if (!sp.ok) {
        if (inflightKey) inflight.delete(inflightKey);
        return spendError(res, sp);
      }
      spendId = sp.spendId;
    }

    const fail = failAfterSpend(res, spendId, isAdmin);
    try {
      const modelId = GEMINI_IMAGE_MODELS[modelKey];
      const runOne = async () => {
        const r = await fetch('https://api.cometapi.com/v1beta/models/' + modelId + ':generateContent', {
          method: 'POST',
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: baseParts }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: IMG_CFG }
          })
        });
        const raw = await r.text(); let data = null; try { data = JSON.parse(raw); } catch (e) {}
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
    } catch (e) {
      return fail(502, 'Не удалось связаться с моделью: ' + (e && e.message ? e.message : 'ошибка'));
    } finally {
      if (inflightKey) inflight.delete(inflightKey);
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

  const SEEDANCE_SERVICES = { text2video: true, animate: true, cartoon: true };

  const HAPPYWAN_SIZE_FALLBACK = {
    "480p": {
      "16:9": ["854x480", "832x480", "480x480"],
      "9:16": ["480x854", "480x832", "480x480"],
      "1:1": ["480x480"]
    },
    "720p": {
      "16:9": ["1280x720", "854x480"],
      "9:16": ["720x1280", "480x854"],
      "1:1": ["720x720", "480x480"]
    },
    "1080p": {
      "16:9": ["1920x1080", "1280x720"],
      "9:16": ["1080x1920", "720x1280"],
      "1:1": ["1080x1080", "720x720"]
    }
  };

  
function getHappyWanSizes(quality, aspect) {
  const fallback = SIZE_BY_QUALITY[quality];
  if (!fallback) return ["832x480"];
  return fallback[aspect] || fallback["16:9"] || "832x480";
}

const HW_PAIR = { '480p': { land: '832x480', port: '480x832', sq: '640x640' }, '720p': { land: '1280x720', port: '720x1280', sq: '960x960' }, '1080p': { land: '1920x1080', port: '1080x1920', sq: '1440x1440' } };
function hwCandList(quality, aspect) { const t = HW_PAIR[quality] || HW_PAIR['480p']; if (aspect === '9:16' || aspect === '3:4') return [t.port, t.land]; if (aspect === '1:1') return [t.sq, t.land]; return [t.land, t.port]; }
const SIZE_BY_QUALITY = {
    '480p': { '21:9': '992x432', '16:9': '854x480', '4:3': '752x560', '1:1': '640x640', '3:4': '560x752', '9:16': '480x854' },
    '720p': { '21:9': '1470x630', '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280' },
    '1080p': { '21:9': '1470x630', '16:9': '1280x720', '4:3': '1112x834', '1:1': '960x960', '3:4': '834x1112', '9:16': '720x1280' }
  };

  const NEEDS = {
    text2video: {},
    animate: { image: true },
    toon: { image: true },
    cartoon: { image: true }
  };

  const needs = NEEDS[service];
  if (!needs) return res.status(400).json({ error: 'Неизвестная услуга' });

  let quality = (body.quality === '720p' || body.quality === '1080p') ? body.quality : '480p';
  if (!SEEDANCE_SERVICES[service]) quality = '480p';

  let seconds = parseInt(body.seconds, 10);
  let expectedPrice;

  if (service === 'text2video') {
    const pr = videoPrice(modelKey, body.seconds, quality);
    seconds = pr.seconds;
    quality = pr.quality;
    expectedPrice = pr.amount;
  } else {
    const pr = legacyVideoPrice(service, body.seconds, quality) || legacyVideoPrice('cartoon', 5, '480p');
    seconds = pr.seconds;
    quality = pr.quality;
    expectedPrice = pr.amount;
  }

  const prompt = String(body.prompt || '').trim();
  const aspect = body.aspect || '16:9';
  const size = (SIZE_BY_QUALITY[quality] && SIZE_BY_QUALITY[quality][aspect]) || SIZE_BY_QUALITY[quality]['16:9'];
  const model = process.env.SEEDANCE_MODEL || 'seedance-2-5';

  // Валидация запроса и материалов — ДО списания мышек.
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
    if (!body.audio) return res.status(400).json({ error: 'Нужно загрузить аудио' });
    aud = await resolveMedia(body.audio, 'audio');
    if (aud.error) return res.status(400).json({ error: aud.error });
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

  // Ресурсы проверяем ДО списания мышек.
  if (!isAdmin) {
    const est = estimateCost(service, seconds, quality);
    const bal = await getBalance();
    if (bal !== null && bal < est * 1.15) {
      return res.status(503).json({ error: 'Сервис временно недоступен: недостаточно ресурсов генерации' });
    }
  }

  let spendId = null;
  let inflightKey = null;
  if (!isAdmin) {
    const rep = await checkRepeat(res, tok, requestId);
    if (rep.done) return;
    inflightKey = rep.key;
    const reason = 'видео: ' + service + ', ' + selectedModel.name + ', ' + seconds + ' с, ' + quality;
    const sp = await spendMice(tok, expectedPrice, reason, {
      sessionId: sessionHash(tok), requestId: requestId, service: service
    });
    if (!sp.ok) {
      if (inflightKey) inflight.delete(inflightKey);
      return spendError(res, sp);
    }
    spendId = sp.spendId;
  }

  const fail = failAfterSpend(res, spendId, isAdmin);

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
      if (!r.ok) return fail(502, 'Не удалось создать арт, попробуйте ещё раз');
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      let finalImage = null;
      if (parts) {
        for (let i = parts.length - 1; i >= 0; i--) {
          if (parts[i].thought) continue;
          if (parts[i].inlineData && parts[i].inlineData.data) { finalImage = parts[i].inlineData; break; }
        }
      }
      if (!finalImage) return fail(502, 'Не удалось создать арт, попробуйте ещё раз');
      return res.json({ image: finalImage.data, mime: finalImage.mimeType || 'image/png' });
    }

    // === HAPPYWAN: Ranvik happywan, размеры парами width×height, до 45 сек, родные 1080p ===
    // inputs — только непустые массивы (доки: min 1); operation reference — только когда референсы есть.
    if (selectedModel.provider === 'ranvik' && (service === 'text2video' || service === 'animate')) {
      const rk = process.env.RANVIK_KEY;
      if (!rk) return fail(500, 'Не настроен ключ RANVIK_KEY для HappyWan');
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
        return fail(502, 'Не удалось подготовить референсы: ' + (e && e.message ? e.message : 'ошибка'));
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
        return fail(502, 'HappyWan не создал видео: ' + em);
      }
      if (spendId) {
        const att = await attachSpendTask(spendId, String(rd.id), {
          sessionId: sessionHash(tok), provider: 'ranvik', service: service,
          seconds: seconds, quality: quality, model: modelKey, upscale: false, requestId: requestId
        });
        if (!att || !att.ok) return fail(500, 'Не удалось сохранить задачу — попробуйте ещё раз');
      }
      return res.json({ taskId: String(rd.id), provider: 'ranvik', upscale: false });
    }

    // === SEEDANCE: CometAPI unified /v1/videos ===
    const form = new FormData();
    form.append('seconds', String(seconds));
    const isHW = selectedModel.apiModel === 'happywan';
    const hwCands = isHW ? hwCandList(quality, aspect) : [size];
    form.append('size', hwCands[0]);
    if (isHW) { form.append('aspect_ratio', aspect); form.append('audio', 'true'); }

    if (service === 'animate') {
      var images2 = [img].concat(refs);
      form.append('model', selectedModel.apiModel);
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

    let r = null, raw = '', data = null;
    for (let ci = 0; ci < hwCands.length; ci++) {
      form.set('size', hwCands[ci]);
      r = await fetch('https://api.cometapi.com/v1/videos', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + key },
        body: form
      });
      raw = await r.text(); try { data = JSON.parse(raw); } catch (e) {}
      if (r.ok) { console.error('[comet-video-ok] size=' + hwCands[ci]); break; }
      console.error('[comet-video-error] try=' + ci + ' size=' + hwCands[ci], r.status, raw.slice(0,300));
      if (!(r.status === 400 && raw.indexOf('model_price_error') !== -1)) break;
    }
    if (!r.ok) { return fail(502, 'Не удалось создать видео, попробуйте ещё раз'); }
    const taskId = data.id || data.task_id;
    if (!taskId) return fail(502, 'Не удалось создать видео, попробуйте ещё раз');

    if (spendId) {
      const att = await attachSpendTask(spendId, taskId, {
        sessionId: sessionHash(tok), provider: 'cometapi', service: service,
        seconds: seconds, quality: quality, model: modelKey, upscale: quality === '1080p' && selectedModel.apiModel !== 'happywan', requestId: requestId
      });
      if (!att || !att.ok) return fail(500, 'Не удалось сохранить задачу — попробуйте ещё раз');
    }

    return res.json({ taskId: taskId, provider: 'cometapi', upscale: quality === '1080p' && selectedModel.apiModel !== 'happywan' });
  } catch (e) {
    return fail(500, 'Не удалось создать видео, попробуйте ещё раз');
  } finally {
    if (inflightKey) inflight.delete(inflightKey);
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
