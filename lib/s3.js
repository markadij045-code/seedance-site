// lib/s3.js — клиент полки Yandex Object Storage через стандартный S3-совместимый SDK.
import {
  S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
  CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand
} from '@aws-sdk/client-s3';
import crypto from 'node:crypto';

let client = null;
function getClient() {
  if (!client) {
    client = new S3Client({
      region: 'ru-central1',
      endpoint: process.env.S3_ENDPOINT || 'https://storage.yandexcloud.net',
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY || '',
        secretAccessKey: process.env.S3_SECRET_KEY || ''
      },
      forcePathStyle: true
    });
  }
  return client;
}
function bucket() { return process.env.S3_BUCKET || ''; }

export function isConfigured() {
  return !!(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY);
}

export async function putObject(key, buf, contentType) {
  await getClient().send(new PutObjectCommand({
    Bucket: bucket(), Key: key, Body: buf,
    ContentType: contentType || 'application/octet-stream'
  }));
  return { key };
}

export async function getObject(key) {
  try {
    const r = await getClient().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    const chunks = [];
    for await (const ch of r.Body) chunks.push(ch);
    return { buf: Buffer.concat(chunks), contentType: r.ContentType || 'application/octet-stream' };
  } catch (e) {
    const code = e && e.$metadata && e.$metadata.httpStatusCode;
    if ((e && e.name === 'NoSuchKey') || code === 404) return null;
    throw e;
  }
}

export async function deleteObject(key) {
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
  return true;
}

export async function createMultipartUpload(key, contentType) {
  const r = await getClient().send(new CreateMultipartUploadCommand({
    Bucket: bucket(), Key: key, ContentType: contentType || 'application/octet-stream'
  }));
  return { key, uploadId: r.UploadId };
}

export async function uploadPart(key, uploadId, partNumber, buf) {
  const r = await getClient().send(new UploadPartCommand({
    Bucket: bucket(), Key: key, UploadId: uploadId, PartNumber: partNumber, Body: buf
  }));
  return { etag: r.ETag, partNumber };
}

export async function completeMultipartUpload(key, uploadId, parts) {
  await getClient().send(new CompleteMultipartUploadCommand({
    Bucket: bucket(), Key: key, UploadId: uploadId,
    MultipartUpload: {
      Parts: parts.slice().sort((a, b) => a.partNumber - b.partNumber)
        .map((p) => ({ ETag: p.etag, PartNumber: p.partNumber }))
    }
  }));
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
