import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';

const { DB_HOST, DB_USER, DB_NAME, DATABASE_URL, POSTGRES_URL } = process.env;
assert.equal(DB_HOST, '127.0.0.1');
assert.equal(DB_USER, 'e4n_test');
assert.match(DB_NAME, /^e4n_kabumi_contract\w*$/);
assert.ok(!DATABASE_URL && !POSTGRES_URL);
const secret = 'kabumi-contract-fixture-only';
const now = Date.now();
Object.assign(process.env, {
  NODE_ENV: 'test', VERCEL: '1', JWT_SECRET: secret, KABUMI_WEBHOOK_SECRET: secret,
  MEMBERSHIP_OFFER_CHECKOUT: 'paused', MEMBERSHIP_OFFER_VISITS_FROM: new Date(now - 3600000).toISOString(),
  KABUMI_INTRO_TYPE_ID: '3', E4N_INTRO_APPOINTMENTS: '',
});

const { default: pool } = await import('../src/config/db.js');
const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
const initial = await applyVersionedSchema();
assert.equal(initial.totalVersions, 53);
assert.deepEqual((await applyVersionedSchema()).applied, []);
const { default: app } = await import('../src/index.js');
const server = createServer(app);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const knownEmail = 'known@example.invalid';
const leadEmail = 'legacy@example.invalid';
const freshEmail = 'new@example.invalid';
const meetUrl = 'https://meet.google.com/abc-defg-hij';
const dates = [new Date(now + 86400000).toISOString(), new Date(now + 88200000).toISOString()];

function snapshot(id, offset, event, email, bookingId = 17, overrides = {}) {
  return {
    id: String(id), event, sent_at: new Date(now + offset).toISOString(),
    company: { slug: 'e4n', name: 'E4N' },
    booking: {
      id: bookingId, status: event === 'booking.cancelled' ? 'cancelled' : 'confirmed',
      starts_at: dates[0], ends_at: dates[1], timezone: 'Europe/Istanbul',
      type: { id: 3, name: 'Tanışma görüşmesi', duration_min: 30 },
      location: { kind: 'meet', meet_url: meetUrl },
      guest: { name: 'Ayşe Yılmaz', email, phone: '05550102030', note: 'Türkçe not.', organization: 'Örnek' },
      hosts: [{ name: 'Sunucu', email: 'host@example.invalid' }], marketing_consent: false, ...overrides,
    },
  };
}

function deliver(payload, { timestamp = String(Math.floor(Date.now() / 1000)), extra = {}, delivery = payload.id } = {}) {
  const raw = JSON.stringify(payload, null, 2) + '\n';
  const signature = 'sha256=' + createHmac('sha256', secret).update(timestamp + '.').update(raw).digest('hex');
  return fetch(base + '/kabumi/webhook', {
    method: 'POST', body: raw,
    headers: { 'content-type': 'application/json', 'x-kabumi-event': payload.event,
      'x-kabumi-delivery': delivery, 'x-kabumi-timestamp': timestamp, 'x-kabumi-signature': signature, ...extra },
  });
}

const get = (path, user) => fetch(base + path, { headers: {
  authorization: 'Bearer ' + jwt.sign({ id: user.id, role: user.role }, secret),
} });
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const booking = id => one('SELECT * FROM kabumi_bookings WHERE kabumi_booking_id=$1', [id]);
const count = async (query, params) => (await one(query, params)).count;
const deliveries = () => count('SELECT count(*)::int AS count FROM kabumi_webhook_deliveries');
const createActor = (email, role, accountStatus) => one(`INSERT INTO users(name,email,role,account_status,profession)
  VALUES ('Fixture',$1,$2,$3,'Test') RETURNING id,role`, [email, role, accountStatus]);

try {
  const candidate = await createActor(knownEmail, 'MEMBER', 'UNSUBSCRIBED');
  const other = await createActor('other@example.invalid', 'MEMBER', 'UNSUBSCRIBED');
  const admin = await createActor('admin@example.invalid', 'ADMIN', 'ACTIVE');
  const formerAdmin = await createActor('former@example.invalid', 'ADMIN', 'UNSUBSCRIBED');
  const request = await one('INSERT INTO membership_intro_requests(user_id) VALUES ($1) RETURNING id', [candidate.id]);
  const lead = await one(`INSERT INTO public_visitors(name,email,source,status,kvkk_accepted)
    VALUES ('Existing lead',$1,'legacy_data','CONTACTED',false) RETURNING id`, [leadEmail.toUpperCase()]);
  const created = snapshot(41, 0, 'booking.created', knownEmail.toUpperCase());

  assert.equal((await deliver(created, { extra: { 'x-kabumi-signature': 'invalid' } })).status, 401);
  assert.equal((await deliver(created, { extra: { 'x-kabumi-signature': 'sha256=' + '0'.repeat(64) } })).status, 401);
  assert.equal((await deliver(created, { extra: { 'x-kabumi-signature': '' } })).status, 401);
  for (const timestamp of ['not-a-number', String(Math.floor(Date.now() / 1000) - 360), String(Math.ceil(Date.now() / 1000) + 360)]) {
    assert.equal((await deliver(created, { timestamp })).status, 401);
  }
  assert.equal((await deliver({ ...created, company: { slug: 'other-company' } })).status, 400);
  assert.equal((await deliver({ id: 'ping', event: 'ping' })).status, 200);
  assert.equal(await deliveries(), 0);
  assert.equal(await booking(17), undefined);

  for (const response of await Promise.all([deliver(created), deliver(created)])) assert.equal(response.status, 200);
  assert.equal(await deliveries(), 1);
  const first = await booking(17);
  assert.equal(first.user_id, candidate.id);
  assert.equal(first.crm_id, null);
  assert.equal(first.guest_note, 'Türkçe not.');
  assert.equal(first.meet_url, meetUrl);
  assert.equal(await count('SELECT count(*)::int AS count FROM public_visitors WHERE lower(email)=$1', [knownEmail]), 0);
  const candidateOffer = await (await get('/membership/offer', candidate)).json();
  assert.equal(candidateOffer.checkoutPaused, true);
  assert.equal(candidateOffer.introRequest.kabumiAppointment.meetUrl, meetUrl);
  assert.deepEqual(candidateOffer.introRequest.kabumiAppointment.hosts, ['Sunucu']);
  const otherOffer = await (await get('/membership/offer', other)).json();
  assert.equal(otherOffer.introRequest.kabumiAppointment, undefined);
  const card = await (await get('/admin/membership/intro-requests?request=' + request.id, admin)).json();
  assert.equal(card.requests[0].kabumiAppointment.status, 'confirmed');
  assert.equal((await get('/admin/kabumi/bookings', candidate)).status, 403);
  assert.equal((await get('/admin/kabumi/bookings', formerAdmin)).status, 403);

  const moved = [new Date(now + 172800000).toISOString(), new Date(now + 174600000).toISOString()];
  const rescheduled = snapshot(42, 2000, 'booking.rescheduled', knownEmail, 17, { starts_at: moved[0], ends_at: moved[1] });
  assert.equal((await deliver(rescheduled)).status, 200);
  assert.equal((await booking(17)).starts_at.toISOString(), moved[0]);
  const cancelled = snapshot(43, 4000, 'booking.cancelled', knownEmail, 17, {
    starts_at: moved[0], ends_at: moved[1], location: { kind: 'meet', meet_url: null },
  });
  assert.equal((await deliver(cancelled)).status, 200);
  assert.equal((await deliver(snapshot(44, 3000, 'booking.rescheduled', knownEmail))).status, 200);
  assert.equal((await deliver(snapshot(45, 5000, 'booking.created', knownEmail), { delivery: '41' })).status, 200);
  assert.equal((await booking(17)).status, 'cancelled');
  assert.equal((await booking(17)).starts_at.toISOString(), moved[0]);
  const cancelledOffer = await (await get('/membership/offer', candidate)).json();
  assert.equal(cancelledOffer.introRequest.kabumiAppointment.status, 'cancelled');
  assert.equal(cancelledOffer.introRequest.kabumiAppointment.meetUrl, null);

  assert.equal((await deliver(snapshot(46, 5000, 'booking.created', leadEmail, 18))).status, 200);
  assert.equal((await booking(18)).crm_id, lead.id);
  assert.equal((await one('SELECT status FROM public_visitors WHERE id=$1', [lead.id])).status, 'CONTACTED');
  await pool.query(`CREATE FUNCTION kabumi_fixture_error() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN IF NEW.email='new@example.invalid' THEN RAISE EXCEPTION 'fixture interruption'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER kabumi_fixture_error BEFORE INSERT ON public_visitors FOR EACH ROW EXECUTE FUNCTION kabumi_fixture_error()`);
  const fresh = snapshot(47, 5000, 'booking.created', freshEmail, 19);
  assert.equal((await deliver(fresh)).status, 503);
  assert.equal(await booking(19), undefined);
  assert.equal(await count("SELECT count(*)::int AS count FROM kabumi_webhook_deliveries WHERE delivery_id='47'"), 0);
  await pool.query('DROP TRIGGER kabumi_fixture_error ON public_visitors');
  for (const response of await Promise.all([deliver(fresh), deliver(snapshot(48, 6000, 'booking.created', freshEmail.toUpperCase(), 20))])) {
    assert.equal(response.status, 200);
  }
  assert.equal((await booking(19)).crm_id, (await booking(20)).crm_id);
  assert.equal(await count('SELECT count(*)::int AS count FROM public_visitors WHERE lower(email)=$1', [freshEmail]), 1);
  const contact = await one('SELECT kvkk_accepted,source FROM public_visitors WHERE email=$1', [freshEmail]);
  assert.deepEqual(contact, { kvkk_accepted: false, source: 'kabumi' });
  const list = await (await get('/admin/kabumi/bookings?before=20', admin)).json();
  assert.deepEqual(list.bookings.map(row => row.id), ['19', '18', '17']);
  assert.deepEqual(list.bookings.at(-1).hosts, [{ name: 'Sunucu', email: 'host@example.invalid' }]);
  assert.equal(list.bookings.at(-1).status, 'cancelled');
  console.log('Kabumi webhook contract PASS: raw HMAC, ping, replay, reorder, retries, CRM, candidate privacy and paused checkout.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await new Promise(resolve => server.close(resolve));
  await pool.end();
}
