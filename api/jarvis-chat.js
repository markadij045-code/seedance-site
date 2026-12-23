// api/jarvis-chat.js — приватный чат владельца, зона Фёдора 4 «Джарвис». v10
// Стрим + max_tokens 32000 (целые большие файлы в ответе), пустой ответ = честная 502.
// Поле preset (строка) — пресет-инструкция диалога, добавляется в system.
// Keyless-поиск (Bing через прокси → Wikipedia → DDG IA), чтение сайтов по ссылкам,
// файлы с диска, фото владельца. Вход только по паролю (ADMIN_SECRET).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.normalize(path.join(__dirname, '..'));

async function readJournalSnippet() {
  try {
    const jp = path.join(ROOT, "JOURNAL.md");
    const st = fs.statSync(jp);
    if (st.isFile() === false) return null;
    const txt = fs.readFileSync(jp, "utf8");
    return txt.split("\n").slice(0, 60).join("\n");
  } catch (e) {
    return null;
  }
}


const COMET_BASE = (process.env.COMET_BASE || 'https://api.cometapi.com/v1').replace(/\/+$/, '');
const MAX_TOKENS = 64000;
const PRESET_MAX = 4000;
const MAX_FILE_BYTES = 300 * 1024;
const MAX_CLIENT_TEXT = 300 * 1024;
const MAX_IMAGE_B64 = 11 * 1024 * 1024;
const ALLOW_EXT = new Set(['.html', '.js', '.css', '.md', '.json']);
const ALLOW_PREFIX = ['public/', 'api/', 'lib/', 'legal/'];
const ALLOW_EXACT = new Set(['server.js', 'package.json', 'JOURNAL.md', 'README.md', 'vercel.json']);
const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const URL_MAX = 3;
const PAGE_MAX_BYTES = 1000000;
const PAGE_TEXT_MAX = 6000;
const PAGE_TIMEOUT = 15000;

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
function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}
function stripTags(s) {
  return decodeEntities(String(s).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function cleanUrl(u) {
  u = decodeEntities(u);
  try {
    const url = new URL(u);
    if (url.hostname.endsWith('bing.com') && url.pathname.startsWith('/ck/')) {
      const raw = url.searchParams.get('u') || '';
      if (raw.startsWith('a1')) {
        const b64 = raw.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const dec = Buffer.from(b64, 'base64').toString('utf8');
        if (/^https?:\/\//.test(dec)) return dec;
      }
    }
    if (url.hostname.endsWith('duckduckgo.com') && url.pathname.startsWith('/l/')) {
      const uddg = url.searchParams.get('uddg');
      if (uddg) return decodeURIComponent(uddg);
    }
  } catch (e) { /* leave as-is */ }
  return u;
}
function cleanQuery(q) {
  return String(q).replace(/https?:\/\/\S+/g, ' ').replace(/[#@*`_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
}
function isSafeUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'http:' && x.protocol !== 'https:') return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
      const p = h.split('.').map(Number);
      if (p[0] === 10 || p[0] === 127 || p[0] === 0) return false;
      if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
      if (p[0] === 192 && p[1] === 168) return false;
      if (h === '169.254.169.254' || h.startsWith('169.254.')) return false;
    }
    return true;
  } catch (e) { return false; }
}
async function fetchText(url, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms || 12000);
  try {
    const r = await fetch(url, {
      signal: ac.signal,
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8' }
    });
    const txt = await r.text();
    return { ok: r.ok, status: r.status, txt };
  } catch (e) {
    return { ok: false, status: 0, txt: String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}
async function fetchPage(u) {
  const r = await fetchText(u, PAGE_TIMEOUT);
  if (!r.ok) return null;
  let html = r.txt;
  if (html.length > PAGE_MAX_BYTES) html = html.slice(0, PAGE_MAX_BYTES);
  const title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '';
  const desc = (/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html) || [])[1] || '';
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ');
  const text = stripTags(body).slice(0, PAGE_TEXT_MAX);
  if (!text) return null;
  return { url: u, title: stripTags(title), desc: stripTags(desc), text };
}
function proxyUrlFromEnv() {
  const srv = process.env.PROXY_SERVER;
  if (!srv) return null;
  const user = process.env.PROXY_USER;
  const pass = process.env.PROXY_PASS;
  const auth = user ? encodeURIComponent(user) + (pass ? ':' + encodeURIComponent(pass) : '') + '@' : '';
  return 'http://' + auth + srv;
}
async function fetchViaProxy(url, ms) {
  const p = proxyUrlFromEnv();
  if (!p) return { ok: false, status: 0, txt: 'no proxy in env' };
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms || 15000);
  try {
    const { HttpsProxyAgent } = await import('https-proxy-agent');
    const agent = new HttpsProxyAgent(p);
    const txt = await new Promise(async (resolve, reject) => {
      const mod = url.startsWith('https') ? await import('node:https') : await import('node:http');
      const req = mod.request(url, { agent, headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, method: 'GET' }, (res) => {
        let data = '';
        res.on('data', (c) => data += c);
        res.on('end', () => resolve(data));
      });
      req.on('error', reject);
      req.end();
    });
    return { ok: true, status: 200, txt };
  } catch (e) {
    return { ok: false, status: 0, txt: String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}
async function bingViaProxy(q) {
  const url = 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=en&mkt=en-US&cc=US&count=10';
  const r = await fetchViaProxy(url, 15000);
  if (!r.ok) return [];
  const out = [];
  const seen = new Set();
  const re = /<li class="b_algo"[\s\S]*?<\/li>/g;
  let m;
  while ((m = re.exec(r.txt)) && out.length < 6) {
    const block = m[0];
    const a = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!a) continue;
    const u2 = cleanUrl(a[1]);
    if (seen.has(u2)) continue;
    seen.add(u2);
    const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(block);
    out.push({ title: stripTags(a[2]), url: u2, snippet: p ? stripTags(p[1]) : '' });
  }
  return out;
}
async function ddgIA(q) {
  const r = await fetchText('https://api.duckduckgo.com/?q=' + encodeURIComponent(q) + '&format=json&no_html=1&skip_disambig=1');
  if (!r.ok) return [];
  let j; try { j = JSON.parse(r.txt); } catch { return []; }
  const out = [];
  if (j.AbstractText && j.AbstractURL) out.push({ title: j.Heading || q, url: cleanUrl(j.AbstractURL), snippet: j.AbstractText });
  for (const t of (j.RelatedTopics || [])) {
    if (t.FirstURL && t.Text) out.push({ title: stripTags(t.Text).slice(0, 90), url: cleanUrl(t.FirstURL), snippet: t.Text });
    else if (Array.isArray(t.Topics)) for (const x of t.Topics) if (x.FirstURL && x.Text) out.push({ title: stripTags(x.Text).slice(0, 90), url: cleanUrl(x.FirstURL), snippet: x.Text });
  }
  return out.slice(0, 6);
}
async function wiki(q) {
  const r = await fetchText('https://ru.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&srlimit=5&format=json');
  if (!r.ok) return [];
  let j; try { j = JSON.parse(r.txt); } catch { return []; }
  return ((j.query && j.query.search) || []).map((s) => ({
    title: s.title,
    url: 'https://ru.wikipedia.org/wiki/' + encodeURIComponent(String(s.title).replace(/ /g, '_')),
    snippet: stripTags(s.snippet)
  }));
}
async function webSearch(rawQ) {
  const q = cleanQuery(rawQ);
  if (!q) return { engine: null, results: [] };
  let res = await bingViaProxy(q);
  if (res.length) return { engine: 'bing+proxy', results: res };
  res = await wiki(q);
  if (res.length) return { engine: 'wikipedia', results: res };
  res = await ddgIA(q);
  if (res.length) return { engine: 'duckduckgo-ia', results: res };
  return { engine: null, results: [] };
}
async function callModel(model, messages) {
  const r = await fetch(COMET_BASE + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.COMETAPI_KEY || ''}`, 'Accept': 'text/event-stream' },
    body: JSON.stringify({ model, messages, stream: true, max_tokens: MAX_TOKENS })
  });
  if (!r.ok) {
    const t = await r.text();
    return { ok: false, status: r.status, detail: t.slice(0, 500) };
  }
  const raw = await r.text();
  if (raw.includes('data:')) {
    let content = '';
    let finish = null;
    let usage = null;
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s.startsWith('data:')) continue;
      const payload = s.slice(5).trim();
      if (payload === '[DONE]') break;
      try {
        const j = JSON.parse(payload);
        if (j.error) return { ok: false, status: 502, detail: JSON.stringify(j.error).slice(0, 500) };
        const ch = j.choices && j.choices[0];
        if (ch) {
          const d = ch.delta && ch.delta.content;
          if (typeof d === 'string') content += d;
          if (ch.finish_reason) finish = ch.finish_reason;
        }
        if (j.usage) usage = j.usage;
      } catch (e) { /* keepalive или мусор — пропускаем */ }
    }
    return { ok: true, content, finish, usage };
  }
  try {
    const j = JSON.parse(raw);
    if (j.error) return { ok: false, status: 502, detail: JSON.stringify(j.error).slice(0, 500) };
    const ch = j.choices && j.choices[0];
    return {
      ok: true,
      content: (ch && ch.message && ch.message.content) || '',
      finish: (ch && ch.finish_reason) || null,
      usage: j.usage || null
    };
  } catch (e) {
    return { ok: false, status: 502, detail: raw.slice(0, 500) };
  }
}

export default async function handler(req, res) {
  if (!authorized(req)) { res.status(401).json({ error: 'нет входа' }); return; }
  const u = new URL(req.url, 'http://local');
  if (req.method === 'GET' && u.searchParams.get('action') === 'models') {
    try {
      const r = await fetch(COMET_BASE + '/models', { headers: { Authorization: `Bearer ${process.env.COMETAPI_KEY || ''}` } });
      if (!r.ok) { res.status(502).json({ error: 'models ' + r.status }); return; }
      const j = await r.json();
      res.json({ models: (j.data || []).map((m) => m.id).sort() });
    } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
    return;
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  const body = req.body || {};
  const messages = sanitizeMessages(body.messages);
  if (!messages.length || !body.model) { res.status(400).json({ error: 'нет сообщения или модели' }); return; }

  const journalSnippet = await readJournalSnippet();


  const system = ['Ты — Джарвис, технический напарник владельца сайта студии «Ёшкин кот». Отвечай по-русски, плотно, по делу. Если приложен код, файлы или содержимое страниц — опирайся на них, а не на догадки. Если приложены изображения — внимательно рассмотри их. Если просят переделать или починить файл — возвращай ВЕСЬ файл целиком одним блоком кода, готовым к замене, а не куски и не пояснения.'];
  if (typeof body.preset === 'string' && body.preset.trim()) {
    system.push('Пресет-инструкция этого диалога, следуй ей на протяжении всего диалога:\n' + body.preset.trim().slice(0, PRESET_MAX));
  }
  let sources = [];
  let engine = null;
  let searchEmpty = false;
  if (body.useSearch) {
    const last = messages[messages.length - 1];
    const q = typeof last.content === 'string' ? last.content : JSON.stringify(last.content);
    const s = await webSearch(q);
    if (s.results.length) {
      engine = s.engine;
      sources = s.results.slice();
      system.push('У тебя ЕСТЬ свежие данные из интернета (движок ' + engine + '), приведены ниже. Опирайся на них и указывай источники; НЕ заявляй об отсутствии доступа и не выдумывай факты.\n' + s.results.map((r, i) => `${i + 1}. ${r.title} — ${r.url}\n${r.snippet}`).join('\n'));
    } else {
      searchEmpty = true;
      system.push('Поиск по запросу не дал результатов. Отвечай без внешних данных и честно помечай, что свежих данных из сети нет.');
    }
  }
  const urls = (Array.isArray(body.urls) ? body.urls : []).filter(isSafeUrl).slice(0, URL_MAX);
  const pages = [];
  for (const url of urls) {
    const p = await fetchPage(url);
    if (p) pages.push(p);
  }
  if (pages.length) {
    system.push('Страницы из интернета, прочитанные целиком (опирайся на их содержимое):\n' + pages.map((p) => `--- ${p.title || p.url} (${p.url}) ---\n${p.desc ? p.desc + '\n' : ''}${p.text}`).join('\n\n'));
    sources = sources.concat(pages.map((p) => ({ url: p.url, title: p.title || p.url })));
  }

  const attach = Array.isArray(body.attach) ? body.attach.slice(0, 6) : [];
  for (const rel of attach) {
    if (!isAllowed(rel)) { res.status(400).json({ error: 'файл не разрешён: ' + rel }); return; }
    const r = readAttached(rel);
    if (!r.ok) { res.status(400).json({ error: rel + ': ' + r.error }); return; }
    system.push(`--- файл ${rel} ---\n${r.text}`);
  }
  const clientFiles = Array.isArray(body.attachClient) ? body.attachClient.slice(0, 6) : [];
  for (const f of clientFiles) {
    if (!f || typeof f.text !== 'string') continue;
    if (f.text.length > MAX_CLIENT_TEXT) { res.status(400).json({ error: 'файл ' + cleanName(f.name) + ' больше 300КБ' }); return; }
    system.push(`--- приложен файл ${cleanName(f.name)} ---\n${f.text}`);
  }
  const images = Array.isArray(body.images) ? body.images.slice(0, 4) : [];
  const parts = [];
  for (const im of images) {
    if (!im || typeof im.dataUrl !== 'string' || !IMAGE_RE.test(im.dataUrl)) { res.status(400).json({ error: 'плохой формат изображения' }); return; }
    if (im.dataUrl.length > MAX_IMAGE_B64) { res.status(400).json({ error: 'изображение ' + cleanName(im.name) + ' больше 8МБ' }); return; }
    parts.push({ type: 'image_url', image_url: { url: im.dataUrl } });
  }
  if (parts.length) {
    const last = messages[messages.length - 1];
    if (last.role !== 'user') { res.status(400).json({ error: 'изображения без вопроса' }); return; }
    const text = typeof last.content === 'string' ? last.content : '';
    last.content = [{ type: 'text', text: text || 'Посмотри на приложенные изображения и ответь на вопрос.' }, ...parts];
  }

  if (journalSnippet) system.unshift("--- КОНТЕКСТ ПРОЕКТА (JOURNAL.md первые 60 строк) ---\n" + journalSnippet);

  const full = [{ role: 'system', content: system.join('\n\n') }, ...messages];
  const m = await callModel(body.model, full);
  if (!m.ok) { res.status(502).json({ error: 'model ' + m.status, detail: m.detail }); return; }
  const reply = (m.content || '').trim();
  if (!reply) {
    res.status(502).json({
      error: 'модель вернула пустой ответ (оплаченная пустота)',
      detail: 'finish_reason=' + (m.finish || 'null') + '; usage=' + JSON.stringify(m.usage || {})
    });
    return;
  }
  res.json({ reply: m.content, usage: m.usage || null, sources, engine, searchEmpty });
}
