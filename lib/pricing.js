// Единые тарифы студии «Ёшкин кот» в мышках.
// Один источник цен для api/pay.js, api/generate.js, api/chat.js, api/music.js и витрин.
// Видео HappyWan: 39 + сек × 12/24/48 (480p/720p/1080p), до 45 сек.
// Seedance 2.0: 129 + (сек − 5) × 15 + надбавка 0/200/300 (480p/720p/1080p), до 15 сек.
// Seedance 2.5: 199 + (сек − 5) × 30 + надбавка 0/200/300 (480p/720p/1080p), до 30 сек.
// Картинки: цена модели × количество; пакет 4 картинки = ×3.
// Чат: по моделям (прежние MICE из api/chat.js). Музыка: 30.

export const VIDEO_MODELS = {
  'wan-3.0': { name: 'HappyWan', max: 45, fixed: 39, rates: { '480p': 12, '720p': 24, '1080p': 48 } },
  'seedance-2.0': { name: 'Seedance 2.0', max: 15, base: 129, per: 15, sur: { '480p': 0, '720p': 200, '1080p': 300 } },
  'seedance-2.5': { name: 'Seedance 2.5', max: 30, base: 199, per: 30, sur: { '480p': 0, '720p': 200, '1080p': 300 } }
};
export const VIDEO_DEFAULT_MODEL = 'seedance-2.5';

function normQuality(q) {
  return (q === '720p' || q === '1080p') ? q : '480p';
}

export function videoPrice(modelKey, seconds, quality) {
  const known = !!VIDEO_MODELS[modelKey];
  const key = known ? modelKey : VIDEO_DEFAULT_MODEL;
  const m = VIDEO_MODELS[key];
  let s = parseInt(seconds, 10);
  if (!s || s < 5) s = 5;
  if (s > m.max) s = m.max;
  const q = normQuality(quality);
  const amount = m.rates
    ? (m.fixed + s * m.rates[q])
    : (m.base + (s - 5) * m.per + m.sur[q]);
  return { model: key, name: m.name, amount: amount, seconds: s, quality: q, max: m.max };
}

// Прежние услуги animate/cartoon/toon: в кассе с прохода 1 не продаются,
// но API их ещё понимает — формула оставлена здесь, чтобы не держать цены в двух местах.
export const LEGACY_SERVICES = {
  animate: 'Мультфильм: оживление фото',
  cartoon: 'Мультфильм из фото',
  toon: 'Мультфильм из фото'
};
export const LEGACY_BASE = 299;
export const LEGACY_PER_SEC = 30;
const LEGACY_SUR = { '480p': 0, '720p': 200, '1080p': 300 };

export function legacyVideoPrice(service, seconds, quality) {
  if (!LEGACY_SERVICES[service]) return null;
  let s = parseInt(seconds, 10);
  if (!s || s < 5) s = 5;
  if (s > 30) s = 30;
  const q = normQuality(quality);
  return {
    name: LEGACY_SERVICES[service],
    amount: LEGACY_BASE + (s - 5) * LEGACY_PER_SEC + LEGACY_SUR[q],
    seconds: s,
    quality: q
  };
}

// Модели картинок, которые реально обслуживает api/generate.js (GEMINI_IMAGE_MODELS).
export const IMAGE_MODELS = {
  'nano-banana-2': { name: 'Nano Banana 2', price: 19 },
  'nano-banana-2.1': { name: 'Nano Banana 2.1', price: 19 },
  'nano-banana-3': { name: 'Nano Banana 3', price: 25 }
};
// Множитель количества: 1 → ×1, 2 → ×2, 4 («пакет») → ×3.
export const IMAGE_COUNTS = { 1: 1, 2: 2, 4: 3 };

export function normImageCount(count) {
  const c = parseInt(count, 10);
  return IMAGE_COUNTS[c] ? c : 1;
}

export function imagePrice(modelKey, count) {
  const m = IMAGE_MODELS[modelKey];
  if (!m) return null;
  const c = normImageCount(count);
  return { model: modelKey, name: m.name, count: c, amount: m.price * IMAGE_COUNTS[c] };
}

export const CHAT_MICE = {
  'claude-sonnet-5-5': 6,
  'claude-opus-5-5': 15,
  'gpt-5.1': 5,
  'gpt-5.4': 8,
  'qwen3.8-omni-flash': 3,
  'qwen4-max': 6
};
export const CHAT_DEFAULT_MODEL = 'claude-sonnet-5-5';

export function chatPrice(modelKey) {
  const k = CHAT_MICE[modelKey] ? modelKey : CHAT_DEFAULT_MODEL;
  return { model: k, amount: CHAT_MICE[k] };
}

export const MUSIC_MICE = 30;
export const MUSIC_MODELS = { 'suno-v6': MUSIC_MICE };

export function musicPrice(modelKey) {
  const k = MUSIC_MODELS[modelKey] ? modelKey : 'suno-v6';
  return { model: k, amount: MUSIC_MODELS[k] };
}
