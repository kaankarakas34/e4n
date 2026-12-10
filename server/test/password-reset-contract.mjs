// Geçici yerel PostgreSQL + sahte posta; üretim ayarı veya gerçek e-posta yok.
// Çalıştırma: DATABASE_URL=postgres://...@127.0.0.1:<port>/<boş test veritabanı> node server/test/password-reset-contract.mjs
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { installPasswordReset } from '../src/password-reset.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
const pool = new pg.Pool({ connectionString: url.href });
await pool.query(`CREATE TEMP TABLE IF NOT EXISTS _x(i int);
  DROP TABLE IF EXISTS users;
  CREATE TABLE users(id serial PRIMARY KEY, email text, password_hash text, account_status text,
    reset_password_token varchar(255), reset_password_expires timestamptz)`);
const mails = [];
let mailOk = true;
const app = express();
app.use(express.json());
installPasswordReset(app, {
  pool,
  authLimiter: (_req, _res, next) => next(),
  sendEmail: async (to, subject, html) => { mails.push({ to, subject, html }); return { success: mailOk }; },
});
const server = app.listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const post = async (path, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};
const user = async email => (await pool.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
const tokenOf = mail => mail.html.match(/token=([0-9a-f]{64})/)[1];
const add = (email, hash, status) => pool.query('INSERT INTO users(email,password_hash,account_status) VALUES($1,$2,$3)', [email, hash, status]);

try {
  await add('Uye@example.invalid', await bcrypt.hash('eski-sifre-1', 4), 'UNSUBSCRIBED');
  await add('davetli@example.invalid', null, 'PENDING');

  for (const email of [undefined, '', 'x', 5, 'a b@c.de']) assert.equal((await post('forgot-password', { email })).status, 400);
  const unknown = await post('forgot-password', { email: 'yok@example.invalid' });
  assert.deepEqual([unknown.status, unknown.body, mails.length], [200, { success: true }, 0]);

  const known = await post('forgot-password', { email: ' uye@EXAMPLE.invalid ' });
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'Uye@example.invalid');
  assert.match(mails[0].html, /https:\/\/www\.event4network\.com\/create-password\?token=/);
  const token = tokenOf(mails[0]);
  const row = await user('Uye@example.invalid');
  assert.notEqual(row.reset_password_token, token);
  assert.ok(row.reset_password_expires - Date.now() <= 3600_000);

  await post('forgot-password', { email: 'uye@example.invalid' });
  assert.equal(mails.length, 1, 'beş dakika içinde ikinci e-posta gitmez');

  assert.equal((await post('create-password', { token: row.reset_password_token, password: 'yeni-sifre-1' })).status, 400);
  assert.equal((await post('create-password', { token: 'yanlis', password: 'yeni-sifre-1' })).status, 400);
  assert.equal((await post('create-password', { password: 'yeni-sifre-1' })).status, 400);
  assert.equal((await post('create-password', { token, password: 'kisa' })).status, 400);
  assert.equal((await post('create-password', { token, password: 'yeni-sifre-1' })).status, 200);
  const after = await user('Uye@example.invalid');
  assert.ok(await bcrypt.compare('yeni-sifre-1', after.password_hash));
  assert.deepEqual([after.account_status, after.reset_password_token], ['UNSUBSCRIBED', null]);
  assert.equal((await post('create-password', { token, password: 'baska-sifre-1' })).status, 400, 'tek kullanımlık');

  // Süresi dolmuş bağlantı çalışmaz.
  await post('forgot-password', { email: 'uye@example.invalid' });
  await pool.query("UPDATE users SET reset_password_expires = NOW() - INTERVAL '1 second'");
  assert.equal((await post('create-password', { token: tokenOf(mails.at(-1)), password: 'yeni-sifre-2' })).status, 400);

  // Yöneticinin gönderdiği eski tip davet bağlantısı çalışmaya devam eder.
  await pool.query("UPDATE users SET reset_password_token='davet-belirteci', reset_password_expires=NOW()+INTERVAL '1 day' WHERE email='davetli@example.invalid'");
  assert.equal((await post('create-password', { token: 'davet-belirteci', password: 'ilk-sifre-1' })).status, 200);
  assert.equal((await user('davetli@example.invalid')).account_status, 'ACTIVE');

  // E-posta gidemezse bağlantı silinir, kullanıcı hemen yeniden deneyebilir.
  mailOk = false;
  const before = mails.length;
  assert.equal((await post('forgot-password', { email: 'uye@example.invalid' })).status, 200);
  assert.equal((await user('Uye@example.invalid')).reset_password_token, null);
  mailOk = true;
  await post('forgot-password', { email: 'uye@example.invalid' });
  assert.equal(mails.length, before + 2);

  console.log('Password reset contract PASS');
} finally {
  server.close();
  await pool.end();
}
