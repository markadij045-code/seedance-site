/* Студия «Музыка»: генерация Suno v6 через Ranvik API + полка наших копий.
   ЦЕНЫ И МОДЕЛИ — правятся одним блоком здесь и в public/music.html (держать в синхроне).
   Рабочая дверь Ранвика: /v1/audio/speech (страница доков /v1/audio/music устарела и даёт 404).
   customMode посылаем всегда явно: false — Suno сочиняет текст сам, true — поёт твой текст.
   ЗАМОК ЗАПУСКА: пока оплаты нет, создаёт только владелец по ADMIN_SECRET (как в generate.js).
   ПОЛКА: готовые mp3 скачиваются с cdn провайдера и кладутся в public/works/music,
   лента ссылается на наш адрес; файлы старше 30 дней подчищаются при каждом сохранении. */
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

var MICE = { 'suno-v6': 30 };
var MODEL = 'suno-v6';
var BASE = 'https://api.ranvik.ru';
var WORKS_DIR = fileURLToPath(new URL('../public/works/music/', import.meta.url));
var KEEP_MS = 30 * 24 * 60 * 60 * 1000;

function key() { return process.env.RANVIK_KEY || ''; }
function str(v, max) { return String(v == null ? '' : v).replace(/\r/g, '').slice(0, max || 3000); }

async function ranvik(p, method, payload, ms) {
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, ms || 30000);
  try {
    var r = await fetch(BASE + p, {
      method: method,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key() },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: ctrl.signal
    });
    var d = null;
    try { d = await r.json(); } catch (e) { d = null; }
    return { code: r.status, ok: r.ok, data: d };
  } finally { clearTimeout(t); }
}

function errMsg(d, code) {
  if (d && d.error) {
    if (typeof d.error === 'string') return d.error;
    return d.error.message || d.error.type || ('HTTP ' + code);
  }
  return 'HTTP ' + code;
}

function pickTracks(d) {
  var src = null;
  if (d && Array.isArray(d.data)) src = d.data;
  else if (d && d.data && Array.isArray(d.data.clips)) src = d.data.clips;
  else if (d && Array.isArray(d.clips)) src = d.clips;
  else if (d && Array.isArray(d.audios)) src = d.audios;
  else if (d && Array.isArray(d.output)) src = d.output;
  else if (d && Array.isArray(d.result)) src = d.result;
  if (!src && d) {
    var one = (d.data && typeof d.data === 'object' && !Array.isArray(d.data)) ? d.data : d;
    if (one && (one.audio_url || one.audioUrl || one.url || one.audio || one.play_url)) src = [one];
  }
  if (!src) return [];
  var out = [];
  for (var i = 0; i < src.length; i++) {
    var it = src[i] || {};
    var url = it.audio_url || it.audioUrl || it.url || it.audio || it.play_url || '';
    if (typeof url === 'string' && (url.indexOf('http') === 0 || url.indexOf('data:audio') === 0)) {
      out.push({ url: url, title: String(it.title || it.name || ('Трек ' + (i + 1))).slice(0, 120), seconds: Number(it.duration || 0) || 0 });
    }
  }
  return out;
}

function rawStatus(d) {
  if (!d) return '';
  var s = d.status || d.state || (d.data && (d.data.status || d.data.state)) || '';
  return String(s).toLowerCase();
}

async function pruneOld() {
  try {
    var names = await fsp.readdir(WORKS_DIR);
    var now = Date.now();
    for (var i = 0; i < names.length; i++) {
      var fp = path.join(WORKS_DIR, names[i]);
      try {
        var st = await fsp.stat(fp);
        if (st.isFile() && now - st.mtimeMs > KEEP_MS) await fsp.unlink(fp);
      } catch (e) {}
    }
  } catch (e) {}
}

async function loadShelf(id) {
  try {
    var raw = await fsp.readFile(path.join(WORKS_DIR, id + '.json'), 'utf8');
    var j = JSON.parse(raw);
    if (j && Array.isArray(j.tracks) && j.tracks.length) return j.tracks;
  } catch (e) {}
  return null;
}

async function saveShelf(id, tracks) {
  await fsp.mkdir(WORKS_DIR, { recursive: true });
  await pruneOld();
  var out = [];
  for (var i = 0; i < tracks.length; i++) {
    var tr = tracks[i];
    if (tr.url.indexOf('http') !== 0) { out.push(tr); continue; }
    var name = id + '-' + (i + 1) + '.mp3';
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, 90000);
    try {
      var r = await fetch(tr.url, { signal: ctrl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 1000 || buf.length > 80 * 1024 * 1024) throw new Error('bad size');
      await fsp.writeFile(path.join(WORKS_DIR, name), buf);
      out.push({ url: '/works/music/' + name, title: tr.title, seconds: tr.seconds });
    } catch (e) {
      out.push(tr);
    } finally { clearTimeout(t); }
  }
  try {
    await fsp.writeFile(path.join(WORKS_DIR, id + '.json'), JSON.stringify({ tracks: out, savedAt: Date.now() }));
  } catch (e) {}
  return out;
}

export default async function handler(req, res) {
  if (!key()) { res.status = 500; return res.json({ error: 'На сервере нет RANVIK_KEY — добавь строку в .env' }); }

  if (req.method === 'POST') {
    var b = {};
    try { b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (e) {}
    var isAdmin = !!process.env.ADMIN_SECRET && b.adminPassword === process.env.ADMIN_SECRET;
    if (!isAdmin) {
      res.status = 403;
      return res.json({ code: 'owner-only', error: 'Музыка пока в тестовом режиме: песни создаёт только владелец. Запуск совсем скоро — тогда оплата откроется для всех.' });
    }
    var custom = b.mode === 'custom';
    var prompt = str(b.prompt, 3000).trim();
    var style = str(b.style, 1000).trim();
    var lyrics = str(b.lyrics, 5000).trim();
    var instrumental = b.instrumental === true;
    if (custom) {
      if (!lyrics && !style) { res.status = 400; return res.json({ error: 'В режиме «спой мой текст» укажи текст песни или стиль' }); }
    } else {
      if (!prompt) { res.status = 400; return res.json({ error: 'Напиши пару слов о будущей песне' }); }
    }
    var payload = { model: MODEL, instrumental: instrumental, customMode: custom };
    if (prompt) payload.prompt = prompt;
    if (style) payload.style = style;
    if (custom) {
      if (lyrics) payload.lyrics = lyrics;
      var dur = Number(b.duration) || 120;
      if (dur < 30) dur = 30;
      if (dur > 240) dur = 240;
      payload.duration = dur;
    }
    var r = await ranvik('/v1/audio/speech', 'POST', payload, 240000);
    if (!r.ok) { res.status = 502; return res.json({ error: errMsg(r.data, r.code) }); }
    var tracks = pickTracks(r.data);
    if (tracks.length) {
      var sid = 'm' + Date.now();
      var saved = await saveShelf(sid, tracks);
      res.status = 200; return res.json({ status: 'done', tracks: saved, mice: MICE[MODEL] || 0 });
    }
    if (r.data && r.data.id) { res.status = 200; return res.json({ taskId: String(r.data.id), status: String(r.data.status || 'queued'), mice: MICE[MODEL] || 0 }); }
    console.log('[music] неожиданный ответ создания Ranvik:', JSON.stringify(r.data).slice(0, 500));
    res.status = 200;
    return res.json({ status: 'unknown', note: 'Провайдер ответил неожиданно — смотри журнал сервера', debug: { keys: Object.keys(r.data || {}) } });
  }

  if (req.method === 'GET') {
    var id = String((req.query && req.query.taskId) || '').trim();
    if (!/^[\w.-]+$/.test(id)) { res.status = 400; return res.json({ error: 'Нет taskId' }); }
    var shelf = await loadShelf(id);
    if (shelf) { res.status = 200; return res.json({ status: 'done', tracks: shelf, fromShelf: true }); }
    var tries = ['/v1/audio/speech/' + id, '/v1/tasks/' + id, '/v1/audio/music/' + id];
    var debug = [];
    for (var i = 0; i < tries.length; i++) {
      var q = await ranvik(tries[i], 'GET', null);
      debug.push({ path: tries[i], code: q.code });
      if (q.ok && q.data) {
        var st = rawStatus(q.data);
        var tr = pickTracks(q.data);
        if (/fail|error|reject/.test(st)) { res.status = 200; return res.json({ status: 'error', error: errMsg(q.data, q.code) || 'Генерация не удалась', rawStatus: st }); }
        if (tr.length) {
          var saved2 = await saveShelf(id, tr);
          res.status = 200; return res.json({ status: 'done', tracks: saved2, rawStatus: st });
        }
        if (/succeed|complet|done|finish/.test(st)) { res.status = 200; return res.json({ status: 'done', tracks: [], rawStatus: st, note: 'Провайдер сказал готово, но ссылок не дал', debug: debug }); }
        res.status = 200; return res.json({ status: 'working', rawStatus: st || 'queued' });
      }
    }
    res.status = 200;
    return res.json({ status: 'unknown', debug: debug, note: 'Не распознали адрес статуса — пришли этот ответ ассистенту' });
  }

  res.status = 405; return res.json({ error: 'Метод не поддерживается' });
}
