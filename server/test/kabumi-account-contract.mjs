import assert from 'node:assert/strict';
import { linkUrl, signedLink, statusBody } from '../src/kabumi-account.js';

// Kabumi'nin (src/lib/ortakBaglanti.ts) ürettiği imzalarla birebir aynı olmalı.
const secret = 'deneme-sirri';
const uid = '11111111-2222-3333-4444-555555555555';
const payload = { v: 1, company: 'e4n', uid, email: 'baskan@example.test', name: 'Başkan Kişi', exp: 1800000000000, nonce: 'abc123' };
assert.equal(signedLink(secret, payload),
  'eyJ2IjoxLCJjb21wYW55IjoiZTRuIiwidWlkIjoiMTExMTExMTEtMjIyMi0zMzMzLTQ0NDQtNTU1NTU1NTU1NTU1IiwiZW1haWwiOiJiYXNrYW5AZXhhbXBsZS50ZXN0IiwibmFtZSI6IkJhxZ9rYW4gS2nFn2kiLCJleHAiOjE4MDAwMDAwMDAwMDAsIm5vbmNlIjoiYWJjMTIzIn0.22a0d134a28fc299c85b8426bffe4b9c0a5d40a29d5f0f9cb82c1ba557be1813');
assert.equal(statusBody(secret, uid, 1790000000000).sig, 'a8aa06aadcbe5bfc60a6608ade114b0c71887840b4fc61cf2c76dc77f2d1148c');

const url = new URL(linkUrl(secret, { id: uid, email: 'baskan@example.test', name: 'Başkan' }, 1_000, 'https://kabumi.example'));
assert.equal(url.origin + url.pathname, 'https://kabumi.example/api/baglanti/baslat');
const [body] = url.searchParams.get('t').split('.');
const sent = JSON.parse(Buffer.from(body, 'base64url'));
assert.equal(sent.exp, 1_000 + 10 * 60_000);
assert.equal(sent.company, 'e4n');
assert.match(sent.nonce, /^[0-9a-f]{32}$/);
console.log('kabumi-account contract: PASS');

// Rotalar: yalnızca uygun kişiye açılır, durum Kabumi'den imzalı sorguyla gelir.
const { default: express } = await import('express');
const { installKabumiAccount } = await import('../src/kabumi-account.js');
const { once } = await import('node:events');
const { createServer } = await import('node:http');
process.env.KABUMI_WEBHOOK_SECRET = secret;
process.env.KABUMI_URL = 'https://kabumi.example';
let eligible = true;
const asked = [];
const app = express();
installKabumiAccount(app, {
  pool: { query: async () => ({ rows: eligible ? [{ id: uid, name: 'Başkan', email: 'baskan@example.test' }] : [] }) },
  authenticateToken: (req, _res, next) => { req.user = { id: uid }; next(); },
  fetchImpl: async (url, init) => { asked.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ linked: true, calendar: false }) }; },
});
const server = createServer(app).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const state = await (await fetch(`${origin}/api/me/kabumi`)).json();
assert.deepEqual([state.enabled, state.eligible, state.status], [true, true, 'account']);
assert.equal(asked[0].url, 'https://kabumi.example/api/baglanti/durum');
assert.equal(asked[0].body.sig, statusBody(secret, uid, asked[0].body.ts).sig);
const link = await (await fetch(`${origin}/api/me/kabumi/link`, { method: 'POST' })).json();
assert.match(link.url, /^https:\/\/kabumi\.example\/api\/baglanti\/baslat\?t=/);
eligible = false;
assert.equal((await (await fetch(`${origin}/api/me/kabumi`)).json()).eligible, false);
assert.equal((await fetch(`${origin}/api/me/kabumi/link`, { method: 'POST' })).status, 403);
server.close();
console.log('kabumi-account routes: PASS');
