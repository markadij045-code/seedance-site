// lib/journal.js — журнал работ: кто, что, ключ на полке, промпт, дата.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'tape.json');
const MAX_ENTRIES = 2000;

async function read() {
  try {
    const raw = await fs.promises.readFile(FILE, 'utf8');
    const j = JSON.parse(raw);
    return Array.isArray(j.entries) ? j : { entries: [] };
  } catch (e) {
    return { entries: [] };
  }
}

async function write(j) {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  await fs.promises.writeFile(tmp, JSON.stringify(j, null, 2), 'utf8');
  await fs.promises.rename(tmp, FILE);
}

export async function addEntry(data) {
  const j = await read();
  const entry = {
    id: crypto.randomBytes(8).toString('hex'),
    owner: String(data.owner || 'guest'),
    service: String(data.service || 'images'),
    key: String(data.key || ''),
    contentType: String(data.contentType || 'image/png'),
    prompt: String(data.prompt || '').slice(0, 500),
    model: String(data.model || ''),
    aspect: String(data.aspect || ''),
    ts: Date.now()
  };
  j.entries.unshift(entry);
  if (j.entries.length > MAX_ENTRIES) j.entries = j.entries.slice(0, MAX_ENTRIES);
  await write(j);
  return entry;
}

export async function listEntries(owner) {
  const j = await read();
  const o = String(owner || 'guest');
  return j.entries.filter((e) => e.owner === o);
}

export async function removeEntry(id, owner) {
  const j = await read();
  const o = String(owner || 'guest');
  const before = j.entries.length;
  j.entries = j.entries.filter((e) => !(e.id === id && e.owner === o));
  if (j.entries.length === before) return false;
  await write(j);
  return true;
}
