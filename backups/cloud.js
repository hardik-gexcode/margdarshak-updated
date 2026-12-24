'use strict';
const crypto = require('node:crypto');
const {gzipSync, gunzipSync} = require('node:zlib');
const {productionSnapshot, verify} = require('./sqlite');

const prefix = 'margdarshak/turso/v1/';
const owned = /^margdarshak\/turso\/v1\/\d{4}-\d\d-\d\d\.mdbak$/;
const maxBytes = 150_000_000;
const retainBytes = 550_000_000;
const maxFiles = 30;
const magic = Buffer.from('MGC1');

function pathFor(day) {
  const path = prefix + day + '.mdbak';
  if (!owned.test(path) || new Date(day).toISOString().slice(0,10) !== day) throw Error('Invalid date');
  return path;
}

function masterKey() {
  const key = process.env.MG_BACKUP_KEY_V1 || '';
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Missing production secret');
  return Buffer.from(key, 'hex');
}

function seal(data, key, path) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(path));
  const body = Buffer.concat([cipher.update(gzipSync(data)), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), body]);
}

function open(bytes, key, path) {
  if (!bytes.subarray(0,4).equals(magic)) throw Error('Unknown format');
  const dec = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(4,16));
  dec.setAAD(Buffer.from(path));
  dec.setAuthTag(bytes.subarray(16,32));
  return gunzipSync(Buffer.concat([dec.update(bytes.subarray(32)), dec.final()]), {maxOutputLength:450_000_000});
}

async function read(store, path) {
  const response = await store.get(path, {access:'private', useCache:false});
  if (response?.statusCode !== 200 || response.blob.size > maxBytes + 1024) throw Error('Readback failed');
  return Buffer.from(await new Response(response.stream).arrayBuffer());
}

const writeOptions = {access:'private', addRandomSuffix:false, allowOverwrite:false, contentType:'application/octet-stream'};

function excess(blobs) {
  const sorted = blobs.filter(b => owned.test(b.pathname)).sort((a,b) => b.pathname.localeCompare(a.pathname));
  let total = 0;
  return sorted.filter((b,i) => {
    total += b.size;
    return i >= maxFiles || (i >= 2 && total > retainBytes);
  });
}

async function run({store, key, day, capture = productionSnapshot}) {
  const path = pathFor(day);
  const {blobs, hasMore} = await store.list({prefix});
  if (hasMore) throw Error('Unexpected backup inventory');
  const existing = blobs.some(b => b.pathname === path);
  let original;
  if (!existing) {
    original = await capture();
    verify(original);
    const encrypted = seal(original, key, path);
    const used = blobs.reduce((n,b) => n + b.size, 0);
    if (encrypted.length > maxBytes || used + encrypted.length > 750_000_000) throw Error('Backup budget');
    await store.put(path, encrypted, writeOptions);
    blobs.push({pathname:path, size:encrypted.length});
  }
  // Verify the actual private object before pruning anything. Duplicate cron
  // invocations just validate today's copy. Failed runs keep all older copies.
  const recovered = open(await read(store, path), key, path);
  if (original && !original.equals(recovered)) throw Error('Readback mismatch');
  const tables = verify(recovered);
  const stale = excess(blobs).filter(b => b.pathname < path);
  if (stale.length) await store.del(stale.map(b => b.pathname));
  return {day, tables, existing, pruned:stale.length};
}

async function backup() {
  const store = require('@vercel/blob');
  return run({store, key:masterKey(), day:new Date().toISOString().slice(0,10)});
}

function handler(job = backup, env = process.env) {
  return async (req, res) => {
    res.set('Cache-Control','private, no-store');
    const secret = env.CRON_SECRET;
    const expected = Buffer.from('Bearer ' + secret);
    const given = Buffer.from(req.headers.authorization || '');
    if (env.VERCEL_ENV !== 'production' || req.method !== 'GET' || !secret || secret.length < 32 ||
        given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
      return res.status(401).end();
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await job();
        console.info('Cloud backup verified', result.day, result.tables, result.pruned);
        return res.status(200).json(result);
      } catch (e) {
        // Do not log database statements, row values, request headers or tokens.
        const known = ['Missing production secret','Database unavailable','Backup budget','Readback failed',
          'Invalid database','Empty production database','Readback mismatch','Row count mismatch'];
        console.error('Cloud backup failed', known.includes(e.message) ? e.message : e.name, attempt + 1);
        if (!attempt) await new Promise(resolve => setTimeout(resolve, 1200));
      }
    }
    res.status(503).end();
  };
}
module.exports = {handler, run, pathFor, masterKey, read, writeOptions, seal, open, excess};
