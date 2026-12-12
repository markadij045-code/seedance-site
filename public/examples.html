/* Витрина работ: публикация результатов студий + модерация владельцем.
   Медиа копируется на нашу полку public/works/showcase (30 дней, как оферта).
   Публикация только с согласием по publish.html; снять может только ADMIN_SECRET. */
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

var DIR = fileURLToPath(new URL('../public/works/showcase/', import.meta.url));
var KEEP_MS = 30 * 24 * 60 * 60 * 1000;
var ORIGIN = 'https://www.yoshkin-kot.online';

async function readIndex() {
  try { var j = JSON.parse(await fsp.readFile(path.join(DIR, 'index.json'), 'utf8')); return Array.isArray(j) ? j : []; } catch (e) { return []; }
}
async function writeIndex(list) {
  await fsp.mkdir(DIR, { recursive: true });
  await fsp.writeFile(path.join(DIR, 'index.json'), JSON.stringify(list.slice(0, 200)));
}
async function pruneOld() {
  try {
    var names = await fsp.readdir(DIR); var now = Date.now();
    for (var i = 0; i < names.length; i++) {
      if (names[i] === 'index.json') continue;
      var fp = path.join(DIR, names[i]);
      try { var st = await fsp.stat(fp); if (st.isFile() && now - st.mtimeMs > KEEP_MS) await fsp.unlink(fp); } catch (e) {}
    }
  } catch (e) {}
}
function extOf(ct) {
  ct = String(ct || '');
  if (ct.indexOf('mp4') !== -1) return 'mp4';
  if (ct.indexOf('webm') !== -1) return 'webm';
  if (ct.indexOf('png') !== -1) return 'png';
  if (ct.indexOf('jpeg') !== -1 || ct.indexOf('jpg') !== -1) return 'jpg';
  if (ct.indexOf('mpeg') !== -1) return 'mp3';
  if (ct.indexOf('wav') !== -1) return 'wav';
  if (ct.indexOf('ogg') !== -1) return 'ogg';
  return 'mp4';
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    var list = await readIndex();
    res.status = 200;
    return res.json({ works: list.filter(function (w) { return w.status === 'published'; }).slice(0, 60) });
  }
  if (req.method !== 'POST') { res.status = 405; return res.json({ error: 'Метод не поддерживается' }); }
  var b = {};
  try { b = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (e) {}
  var isAdmin = !!process.env.ADMIN_SECRET && b.adminPassword === process.env.ADMIN_SECRET;

  if (b.action === 'remove') {
    if (!isAdmin) { res.status = 403; return res.json({ error: 'Снимать работы может только владелец' }); }
    var list2 = await readIndex();
    var hit = null;
    list2.forEach(function (w) { if (w.id === b.id) { w.status = 'removed'; hit = w; } });
    await writeIndex(list2);
    if (hit && hit.url) { try { await fsp.unlink(path.join(DIR, path.basename(hit.url))); } catch (e) {} }
    res.status = 200; return res.json({ ok: true });
  }

  if (!isAdmin && !(b.consent === true && b.consentDate)) {
    res.status = 403; return res.json({ error: 'Нужно согласие на публикацию по publish.html' });
  }
  var url = String(b.url || '');
  if (url.indexOf('/') === 0) url = ORIGIN + url;
  if (url.indexOf('http') !== 0) { res.status = 400; return res.json({ error: 'Нет ссылки на результат' }); }
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, 120000);
  try {
    var r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) { res.status = 502; return res.json({ error: 'Не удалось скачать результат: HTTP ' + r.status }); }
    var buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 500 || buf.length > 80 * 1024 * 1024) { res.status = 400; return res.json({ error: 'Файл пустой или больше 80 МБ' }); }
    var ext = extOf(r.headers.get('content-type'));
    var id = 's' + Date.now();
    await fsp.mkdir(DIR, { recursive: true });
    await pruneOld();
    var name = id + '.' + ext;
    await fsp.writeFile(path.join(DIR, name), buf);
    var meta = {
      id: id, url: '/works/showcase/' + name, kind: ext,
      title: String(b.title || '').slice(0, 80) || 'Работа студии',
      prompt: String(b.prompt || '').slice(0, 3000),
      script: String(b.script || '').slice(0, 4000),
      service: String(b.service || 'video').slice(0, 20),
      model: String(b.model || '').slice(0, 40),
      seconds: Number(b.seconds) || 0,
      aspect: String(b.aspect || '').slice(0, 10),
      created: Date.now(), status: 'published',
      consentDate: b.consentDate || new Date().toISOString(),
      by: isAdmin ? 'owner' : 'user'
    };
    var list3 = await readIndex();
    list3.unshift(meta);
    await writeIndex(list3);
    res.status = 200; return res.json(meta);
  } catch (e) {
    res.status = 502; return res.json({ error: 'Не удалось скопировать результат на полку: ' + (e && e.message ? e.message : 'ошибка') });
  } finally { clearTimeout(t); }
}
