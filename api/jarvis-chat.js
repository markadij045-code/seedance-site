// api/jarvis-chat.js — приватный чат владельца, зона Фёдора 4 «Джарвис». v2
// Вход только по паролю (ADMIN_SECRET). Модели — CometAPI, файлы сайта — с диска,
// файлы и фото владельца — приложением с компьютера, интернет — Tavily (опционально).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.normalize(path.join(__dirname, '..'));

const COMET_BASE = (process.env.COMET_BASE || 'https://api.cometapi.com/v1').replace(/\/+$/, '');
const MAX_FILE_BYTES = 300 * 1024;
const MAX_CLIENT_TEXT = 300 * 1024;
const MAX_IMAGE_B64 = 11 * 1024 * 1024;
const ALLOW_EXT = new Set(['.html', '.js', '.css', '.md', '.json']);
const ALLOW_PREFIX = ['public/', 'api/', 'lib/', 'legal/'];
const ALLOW_EXACT = new Set(['server.js', 'package.json', 'JOURNAL.md', 'README.md', 'vercel.json']);
const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i];
  return diff === 0;
}

function authorized(req) {
  return safeEqual(req.headers['x-jarvis-pass'] || '', process.env.ADMIN_SECRET || '');
}

function isAllowed(rel) {
  if (!rel || rel.includes('..')) return false;
  const norm = path.normalize(rel).replace(/\\/g, '/');
  if (norm.startsWith('/') || path.isAbsolute(norm)) return false;
  if (!ALLOW_EXT.has(path.extname(norm).toLowerCase())) return false;
  if (ALLOW_EXACT.has(norm)) return true;
  return ALLOW_PREFIX.some((p) => norm.startsWith(p));
}

function readAttached(rel) {
  const full = path.normalize(path.join(ROOT, rel));
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return { ok: false, error: 'вне репо' };
  let st;
  try { st = fs.statSync(full); } catch { return { ok: false, error: 'не найден' }; }
  if (!st.isFile()) return { ok: false, error: 'не файл' };
  if (st.size > MAX_FILE_BYTES) return { ok: false, error: 'файл больше 300КБ, прикрепи частями' };
  return { ok: true, text: fs.readFileSync(full, 'utf8') };
}

function cleanName(n) {
  const s = String(n || '').replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim();
  return s.slice(0, 80) || 'файл';
}

function sanitizeMessages(raw) {
  const out = [];
  for (const m of raw) {
    if (!m || typeof m !== 'object') continue;
    const role = m.role === 'bot' ? 'assistant' : m.role;
    if (role !== 'user' && role !== 'assistant') continue;
    if (typeof m.content === 'string' || Array.isArray(m.content)) out.push({ role, content: m.content });
  }
  return out.slice(-40);
}

async function tavilySearch(query, key) {
  const r = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: 5, include_answer: true })
  });
  if (!r.ok) return { ok: false, error: 'tavily ' + r.status };
  const j = await r.json();
  const lines = (j.results || []).map((x, i) => `${i + 1}. ${x.title} — ${x.url}\n${(x.content || '').slice(0, 700)}`);
  return { ok: true, answer: j.answer || '', lines };
}

export default async function handler(req, res) {
  if (!authorized(req)) {
    res.status(401).json({ error: 'нет входа' });
    return;
  }
  const u = new URL(req.url, 'http://local');
  if (req.method === 'GET' && u.searchParams.get('action') === 'models') {
    try {
      const r = await fetch(COMET_BASE + '/models', {
        headers: { Authorization: `Bearer ${process.env.COMETAPI_KEY || ''}` }
      });
      if (!r.ok) { res.status(502).json({ error: 'models ' + r.status }); return; }
      const j = await r.json();
      const ids = (j.data || []).map((m) => m.id).sort();
      res.json({ models: ids });
    } catch (e) {
      res.status(502).json({ error: String(e.message || e) });
    }
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method' });
    return;
  }
  const body = req.body || {};
  const messages = sanitizeMessages(body.messages);
  if (!messages.length || !body.model) {
    res.status(400).json({ error: 'нет сообщения или модели' });
    return;
  }
  const system = ['Ты — Джарвис, технический напарник владельца сайта студии «Ёшкин кот». Отвечай по-русски, плотно, по делу. Если приложен код или файлы — опирайся на них, а не на догадки. Если приложены изображения — внимательно рассмотри их.'];
  if (body.useSearch) {
    const key = process.env.TAVILY_KEY || '';
    if (!key) {
      res.status(400).json({ error: 'в .env нет TAVILY_KEY — интернет ещё не подключён' });
      return;
    }
    const last = messages[messages.length - 1];
    const q = typeof last.content === 'string' ? last.content : JSON.stringify(last.content);
    const s = await tavilySearch(q, key);
    if (!s.ok) { res.status(502).json({ error: s.error }); return; }
    system.push('Свежие данные из интернета:\n' + (s.answer ? s.answer + '\n' : '') + s.lines.join('\n'));
  }
  const attach = Array.isArray(body.attach) ? body.attach.slice(0, 6) : [];
  for (const rel of attach) {
    if (!isAllowed(rel)) {
      res.status(400).json({ error: 'файл не разрешён: ' + rel });
      return;
    }
    const r = readAttached(rel);
    if (!r.ok) { res.status(400).json({ error: rel + ': ' + r.error }); return; }
    system.push(`--- файл ${rel} ---\n${r.text}`);
  }
  const clientFiles = Array.isArray(body.attachClient) ? body.attachClient.slice(0, 6) : [];
  for (const f of clientFiles) {
    if (!f || typeof f.text !== 'string') continue;
    if (f.text.length > MAX_CLIENT_TEXT) {
      res.status(400).json({ error: 'файл ' + cleanName(f.name) + ' больше 300КБ' });
      return;
    }
    system.push(`--- приложен файл ${cleanName(f.name)} ---\n${f.text}`);
  }
  const images = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
  const parts = [];
  for (const im of images) {
    if (!im || typeof im.dataUrl !== 'string' || !IMAGE_RE.test(im.dataUrl)) {
      res.status(400).json({ error: 'плохой формат изображения' });
      return;
    }
    if (im.dataUrl.length > MAX_IMAGE_B64) {
      res.status(400).json({ error: 'изображение ' + cleanName(im.name) + ' больше 8МБ' });
      return;
    }
    parts.push({ type: 'image_url', image_url: { url: im.dataUrl } });
  }
  if (parts.length) {
    const last = messages[messages.length - 1];
    if (last.role !== 'user') {
      res.status(400).json({ error: 'изображения без вопроса' });
      return;
    }
    const text = typeof last.content === 'string' ? last.content : '';
    last.content = [{ type: 'text', text: text || 'Посмотри на приложенные изображения и ответь на вопрос.' }, ...parts];
  }
  const full = [{ role: 'system', content: system.join('\n\n') }, ...messages];
  try {
    const r = await fetch(COMET_BASE + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.COMETAPI_KEY || ''}` },
      body: JSON.stringify({ model: body.model, messages: full })
    });
    const txt = await r.text();
    if (!r.ok) {
      res.status(502).json({ error: 'model ' + r.status, detail: txt.slice(0, 500) });
      return;
    }
    const j = JSON.parse(txt);
    const reply = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    res.json({ reply, usage: j.usage || null });
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
