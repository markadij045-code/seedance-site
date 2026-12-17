// Книга платежей: локальный файл data/ledger.json (Vercel-хранилище удалено владельцем).
// Интерфейс прежний: readLedger / writeLedger / getBalance / estimateCost.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(process.cwd(), 'data', 'ledger.json');

export async function readLedger() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!d || typeof d !== 'object' || !d.payments) return { payments: {} };
    return d;
  } catch (e) { return { payments: {} }; }
}

export async function writeLedger(data) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, FILE);
    return { ok: true };
  } catch (e) { return null; }
}

export async function getBalance() {
  try {
    const key = process.env.COMETAPI_KEY;
    if (!key) return null;
    const r = await fetch('https://query.cometapi.com/user/quota?key=' + encodeURIComponent(key));
    if (!r.ok) return null;
    const d = await r.json();
    return (d && typeof d.total_quota === 'number') ? d.total_quota : null;
  } catch (e) { return null; }
}

export function estimateCost(service, seconds, quality) {
  const s = seconds || 5;
  if (service === 'text2video' || service === 'animate') {
    let c = s * (quality === '480p' ? 0.11 : 0.24);
    if (quality === '1080p') c += 0.16;
    return c;
  }
  if (service === 'cartoon' || service === 'toon') {
    let c = 0.1 + s * 0.24;
    if (quality === '1080p') c += 0.16;
    return c;
  }
  if (service === 'avatar' || service === 'motion' || service === 'lipsync') return 0.9;
  return 1.0;
}
