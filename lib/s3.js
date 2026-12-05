// lib/s3.js — клиент полки Yandex Object Storage (SigV4, без внешних библиотек).
import crypto from 'node:crypto';
import https from 'node:https';

const REGION = 'ru-central1';
const SERVICE = 's3';

function cfg() {
  return {
    endpoint: process.env.S3_ENDPOINT || 'https://storage.yandexcloud.net',
    bucket: process.env.S3_BUCKET || '',
    access: process.env.S3_ACCESS_KEY || '',
    secret: process.env.S3_SECRET_KEY || ''
  };
}
export function isConfigured() {
  const c = cfg();
  return !!(c.bucket && c.access && c.secret);
}
function sha256hex(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function hmac(key, str) { return crypto.createHmac('sha256', key).update(str).digest(); }
function amzDate(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z'); }

function sign(method, path, query, rawHeaders, payloadHash) {
  const c = cfg();
  const d = new Date();
  const ad = amzDate(d);
  const ds = ad.slice(0, 8);
  const headers = {};
  for (const k of Object.keys(rawHeaders)) headers[k.toLowerCase()] = String(rawHeaders[k]).trim();
  headers['x-amz-date'] = ad;
  headers['x-amz-content-sha256'] = payloadHash;
  const names = Object.keys(headers).sort();
  const canonHeaders = names.map((n) => n + ':' + headers[n] + '\n').join('');
  const signedHeaders = names.join(';');
  const canonQuery = Object.keys(query).sort()
    .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(query[k])).join('&');
  const canonRequest = [method, path, canonQuery, canonHeaders, signedHeaders, payloadHash].join('\n');
  const scope = ds + '/' + REGION + '/' + SERVICE + '/aws4_request';
  const stringToSign = ['AWS4-HMAC-SHA256', ad, scope, sha256hex(Buffer.from(canonRequest))].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + c.secret, ds), REGION), SERVICE), 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  headers['authorization'] = 'AWS4-HMAC-SHA256 Credential=' + c.access + '/' + scope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
  return headers;
}

function requestOnce(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      method, hostname: u.hostname, port: u.port || 443,
      path: u.pathname + u.search, headers
    }, (res) => {
      const chunks = [];
      res.on('data', (ch) => chunks.push(ch));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body && body.length) req.write(body);
    req.end();
  });
}

async function request(method, key, query, body, contentType) {
  const c = cfg();
  if (!isConfigured()) throw new Error('S3 не настроен: проверь .env (S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY)');
  const path = '/' + c.bucket + '/' + String(key).split('/').map(encodeURIComponent).join('/');
  const q = query || {};
  const qs = Object.keys(q).length
    ? '?' + Object.keys(q).sort().map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&')
    : '';
  const headers = { host: new URL(c.endpoint).host };
  if (contentType) headers['content-type'] = contentType;
  const payload = body || Buffer.alloc(0);
  const signed = sign(method, path, q, headers, sha256hex(payload));
  return requestOnce(method, c.endpoint + path + qs, signed, payload);
}

export async function putObject(key, buf, contentType) {
  const r = await request('PUT', key, null, buf, contentType || 'application/octet-stream');
  if (r.status !== 200) throw new Error('S3 PUT ' + r.status + ': ' + r.buf.toString('utf8').slice(0, 300));
  return { key };
}

export async function getObject(key) {
  const r = await request('GET', key, null, null, null);
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error('S3 GET ' + r.status + ': ' + r.buf.toString('utf8').slice(0, 300));
  return { buf: r.buf, contentType: r.headers['content-type'] || 'application/octet-stream' };
}

export async function deleteObject(key) {
  const r = await request('DELETE', key, null, null, null);
  if (r.status !== 204 && r.status !== 404) throw new Error('S3 DELETE ' + r.status);
  return true;
}

export async function createMultipartUpload(key, contentType) {
  const r = await request('POST', key, { uploads: '' }, Buffer.alloc(0), contentType || 'application/octet-stream');
  if (r.status !== 200) throw new Error('S3 createMp ' + r.status + ': ' + r.buf.toString('utf8').slice(0, 300));
  const m = r.buf.toString('utf8').match(/<UploadId>([^<]+)<\/UploadId>/);
  if (!m) throw new Error('S3 createMp: полка не дала UploadId');
  return { key, uploadId: m[1] };
}

export async function uploadPart(key, uploadId, partNumber, buf) {
  const r = await request('PUT', key, { partNumber: String(partNumber), uploadId }, buf, 'application/octet-stream');
  if (r.status !== 200) throw new Error('S3 part ' + r.status + ': ' + r.buf.toString('utf8').slice(0, 300));
  return { etag: r.headers.etag || '', partNumber };
}

export async function completeMultipartUpload(key, uploadId, parts) {
  const xml = '<CompleteMultipartUpload>' + parts.slice()
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((p) => '<Part><PartNumber>' + p.partNumber + '</PartNumber><ETag>' + p.etag + '</ETag></Part>')
    .join('') + '</CompleteMultipartUpload>';
  const r = await request('POST', key, { uploadId }, Buffer.from(xml), 'application/xml');
  if (r.status !== 200) throw new Error('S3 completeMp ' + r.status + ': ' + r.buf.toString('utf8').slice(0, 300));
  return { key };
}

export function makeKey(prefix, ext) {
  const p = String(prefix || 'file').replace(/[^\w.\-]+/g, '_').slice(0, 40);
  const e = String(ext || '').replace(/[^\w.]+/g, '').slice(0, 10);
  return p + '-' + Date.now() + '-' + crypto.randomBytes(6).toString('hex') + e;
}

export function mediaUrl(key) {
  return '/api/media?key=' + encodeURIComponent(key);
}
