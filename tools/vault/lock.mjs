#!/usr/bin/env node
/* Lock a client project folder for the website.
   Usage:  node tools/vault/lock.mjs <private-folder> <site-folder> <CLIENT-CODE>
   <private-folder> holds page.html (the full project page) and every private file it uses.
   <site-folder>/v/ is rebuilt with encrypted copies only. Keep <private-folder> OFF GitHub.
   Re-running with the same code keeps unchanged files byte-identical (small git updates). */
import { webcrypto as C } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [src, out, code] = process.argv.slice(2);
if (!src || !out || !code) { console.error('Usage: node lock.mjs <private-folder> <site-folder> <CLIENT-CODE>'); process.exit(1); }
const norm = c => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
if (norm(code).length !== 8) { console.error('Client code must have 8 letters/digits'); process.exit(1); }
const S = C.subtle, te = new TextEncoder();
const b64 = u => Buffer.from(u).toString('base64');
const ITER = 250000;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.pdf': 'application/pdf', '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml' };

async function kekFor(salt) {
  const base = await S.importKey('raw', te.encode(norm(code)), 'PBKDF2', false, ['deriveKey']);
  return S.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const vdir = path.join(out, 'v');
const kfile = path.join(vdir, 'k.json');
let raw = null, kj = null;
if (fs.existsSync(kfile)) {           // keep the same content key if this code already opens it
  const k = JSON.parse(fs.readFileSync(kfile, 'utf8'));
  try {
    const kek = await kekFor(Buffer.from(k.salt, 'base64'));
    raw = new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: Buffer.from(k.iv, 'base64') }, kek, Buffer.from(k.wk, 'base64')));
    kj = k;
  } catch (e) { raw = null; }
}
if (!raw) {
  raw = C.getRandomValues(new Uint8Array(32));
  const salt = C.getRandomValues(new Uint8Array(16)), iv = C.getRandomValues(new Uint8Array(12));
  const wk = await S.encrypt({ name: 'AES-GCM', iv }, await kekFor(salt), raw);
  kj = { v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), wk: b64(new Uint8Array(wk)) };
}
const key = await S.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
const mac = await S.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const hm = async (...parts) => new Uint8Array(await S.sign('HMAC', mac, Buffer.concat(parts.map(p => Buffer.from(p)))));

async function seal(data, name) {
  const iv = (await hm('iv\0', name, '\0', await S.digest('SHA-256', data))).slice(0, 12); // same file -> same bytes
  const ct = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, data));
  return Buffer.concat([Buffer.from(iv), Buffer.from(ct)]);
}

function walk(d, rel = '') {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => {
    const r = rel ? rel + '/' + e.name : e.name;
    return e.isDirectory() ? walk(path.join(d, e.name), r) : [r];
  });
}

fs.rmSync(vdir, { recursive: true, force: true });
fs.mkdirSync(vdir, { recursive: true });
const files = {};
let total = 0;
for (const rel of walk(src)) {
  const data = fs.readFileSync(path.join(src, rel));
  const name = rel === 'page.html' ? '__page__' : rel;
  const id = Buffer.from(await hm('name\0', name)).toString('hex').slice(0, 24) + '.bin';
  fs.writeFileSync(path.join(vdir, id), await seal(data, name));
  files[name] = { f: id, t: MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream', n: data.length };
  total += data.length;
}
if (!files.__page__) { console.error('page.html missing in ' + src); process.exit(1); }
fs.writeFileSync(path.join(vdir, 'm.bin'), await seal(te.encode(JSON.stringify({ v: 1, files })), '__manifest__'));
fs.writeFileSync(kfile, JSON.stringify(kj));
console.log(`Locked ${Object.keys(files).length} files (${(total / 1048576).toFixed(1)} MB) into ${vdir}`);
