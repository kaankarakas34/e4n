// Geçici yerel PostgreSQL; üretim ayarı yok.
// Çalıştırma: DATABASE_URL=postgres://...@127.0.0.1:<port>/<boş test veritabanı> node server/test/member-forms-contract.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import express from 'express';
import pg from 'pg';
import { installMemberForms } from '../src/member-forms.js';

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
const pool = new pg.Pool({ connectionString: url.href });
await pool.query(`CREATE TABLE users(id uuid PRIMARY KEY, name text, email text, account_status text);
  CREATE TABLE membership_offers(user_id uuid, activation_status text, activated_at timestamptz)`);
await pool.query(readFileSync(new URL('../migrations/0054_member_forms.sql', import.meta.url), 'utf8'));
const member = '11111111-1111-4111-8111-111111111111';
const candidate = '22222222-2222-4222-8222-222222222222';
await pool.query("INSERT INTO users VALUES ($1,'Üye','uye@example.invalid','ACTIVE'),($2,'Aday','aday@example.invalid','ACTIVE')", [member, candidate]);
await pool.query("INSERT INTO membership_offers VALUES ($1,'NEW_MEMBER',now() - interval '10 days'),($2,NULL,NULL)", [member, candidate]);

const app = express();
app.use(express.json());
installMemberForms(app, {
  pool,
  authenticateToken: (req, res, next) => { req.user = { id: req.get('x-user') }; next(); },
  requireActiveAdmin: (req, res, next) => req.user.id === 'admin' ? next() : res.status(403).json({ error: 'admin' }),
});
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const call = async (method, path, user, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'x-user': user }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, body: await res.json() };
};

const questions = [
  { id: 'q1', type: 'SHORT', label: 'Şirket adı', required: true },
  { id: 'q2', type: 'MULTI', label: 'Pazarlar', required: false, options: ['Yurt içi', 'Yurt dışı'] },
  { id: 'q3', type: 'SCALE', label: 'Büyüme isteği', required: false },
];
const form = { title: 'Şirket bilgileri', description: '', questions, openAfterDays: 0, published: true };
assert.equal((await call('POST', '/admin/member-forms', member, form)).status, 403);
assert.equal((await call('POST', '/admin/member-forms', 'admin', { ...form, questions: [] })).status, 400);
const { body: { form: first } } = await call('POST', '/admin/member-forms', 'admin', form);
await call('POST', '/admin/member-forms', 'admin', { ...form, title: 'Bir ay sonra', openAfterDays: 30 });
await call('POST', '/admin/member-forms', 'admin', { ...form, title: 'Taslak', published: false });

// Aday görmez ve yazamaz; üye yalnız yayındaki ve zamanı gelen formu görür.
assert.deepEqual((await call('GET', '/member-forms', candidate)).body, { enabled: false });
assert.equal((await call('PUT', `/member-forms/${first.id}/response`, candidate, { answers: {} })).status, 403);
let mine = (await call('GET', '/member-forms', member)).body;
assert.deepEqual(mine.forms.map(item => item.title), ['Şirket bilgileri']);
assert.equal(mine.later, 1);

// Yarım kayıt, zorunlu alan, tamamlama.
const save = body => call('PUT', `/member-forms/${first.id}/response`, member, body);
assert.equal((await save({ answers: { q3: 4 } })).body.completedAt, null);
assert.equal((await save({ answers: { q3: 4 }, complete: true })).status, 400);
assert.equal((await save({ answers: { q3: 9 } })).status, 400);
assert.ok((await save({ answers: { q1: 'Örnek AŞ', q2: ['Yurt içi'], q3: 4, extra: 'x' }, complete: true })).body.completedAt);
assert.equal((await save({ answers: {} })).status, 400);
mine = (await call('GET', '/member-forms', member)).body;
assert.deepEqual(mine.forms[0].answers, { q1: 'Örnek AŞ', q2: ['Yurt içi'], q3: 4 });

const responses = (await call('GET', `/admin/member-forms/${first.id}/responses`, 'admin')).body.responses;
assert.equal(responses.length, 1);
assert.equal((await call('DELETE', `/admin/member-forms/${first.id}`, 'admin')).status, 409);
const list = (await call('GET', '/admin/member-forms', 'admin')).body.forms;
assert.equal(list.find(item => item.id === first.id).completed, 1);

server.close();
await pool.end();
console.log('Member forms contract PASS');
