// Görüşmeyi yapacak kişiler: davet, takvim bağlama, ortak müsaitlik ve iki tarafa WhatsApp. Sağlayıcılar yerel sahte sunucudur.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';

const { DB_HOST, DB_NAME, DATABASE_URL, POSTGRES_URL } = process.env;
assert.equal(DB_HOST, '127.0.0.1');
assert.match(DB_NAME, /^e4n_intro_hosts\w*$/);
assert.ok(!DATABASE_URL && !POSTGRES_URL);
const secret = 'intro-hosts-fixture-only';
process.env.JWT_SECRET = secret;

const { busyFromIcs, calendarLink, seal, unseal } = await import('../src/calendar-busy.js');
const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap(lines => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const read = (...events) => busyFromIcs(ics(...events), new Date('2027-01-04T00:00Z'), new Date('2027-01-19T00:00Z')).map(pair => pair.map(date => date.toISOString().slice(5, 16)).join('/')).sort();
assert.deepEqual(read(['UID:1', 'DTSTART:20270105T100000Z', 'DTEND:20270105T110000Z']), ['01-05T10:00/01-05T11:00']);
assert.deepEqual(read(['UID:1', 'DTSTART:20270105T100000', 'DTEND:20270105T110000']), ['01-05T07:00/01-05T08:00']);
assert.deepEqual(read(['UID:1', 'DTSTART;VALUE=DATE:20270106', 'DTEND;VALUE=DATE:20270107']), ['01-05T21:00/01-06T21:00']);
for (const free of ['TRANSP:TRANSPARENT', 'STATUS:CANCELLED', 'X-MICROSOFT-CDO-BUSYSTATUS:FREE']) assert.deepEqual(read(['UID:1', free, 'DTSTART:20270105T100000Z', 'DTEND:20270105T110000Z']), []);
// Haftalık tekrar: biri silinmiş, biri başka saate taşınmış
assert.deepEqual(read(['UID:2', 'DTSTART:20260105T090000Z', 'DTEND:20260105T093000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'EXDATE:20270106T090000Z'],
  ['UID:2', 'RECURRENCE-ID:20270111T090000Z', 'DTSTART:20270112T120000Z', 'DTEND:20270112T123000Z']),
['01-04T09:00/01-04T09:30', '01-12T12:00/01-12T12:30', '01-13T09:00/01-13T09:30', '01-18T09:00/01-18T09:30']);
assert.throws(() => busyFromIcs('<html>', new Date(), new Date()));
assert.ok(calendarLink('webcal://p12-caldav.icloud.com/published/2/abc')); assert.ok(calendarLink('https://calendar.google.com/calendar/ical/x/basic.ics'));
for (const bad of ['http://calendar.google.com/a', 'https://example.invalid/a.ics', 'https://calendar.google.com.example.invalid/a', 'https://127.0.0.1/a', 'https://a@calendar.google.com/x', 'https://calendar.google.com:8443/x', 'file:///etc/passwd', '']) assert.equal(calendarLink(bad), null, bad);
assert.equal(unseal(seal('deneme')), 'deneme'); assert.ok(!seal('deneme').includes('deneme'));

const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const range = (from, to) => ({ start: `${day}T${from}:00Z`, end: `${day}T${to}:00Z` });
let googleBusy = [], outlookBusy = [], googleMode = 'ok', linkBody = ics(), scope = 'https://www.googleapis.com/auth/calendar.freebusy', meetMode = 'ok', calendars = 0;
const events = new Map(), removedEvents = [];
const sent = [];
const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const [path] = req.url.split('?'), json = (value, status = 200) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(value)); };
  if (path === '/kapso/PHONE/messages') { sent.push(JSON.parse(raw)); return json({ messages: [{ id: 'wamid.' + sent.length }] }); }
  if (path === '/oauth2.googleapis.com/token') return googleMode === 'revoked' ? json({ error: 'invalid_grant' }, 400) : json({ access_token: 'a', scope, ...(raw.includes('authorization_code') ? { refresh_token: 'google-refresh' } : {}) });
  if (path === '/www.googleapis.com/calendar/v3/freeBusy') return googleMode === 'down' ? json({}, 500) : json({ calendars: { primary: { busy: googleBusy } } });
  // Google Takvim: E4N takvimi ve Meet linkli etkinlikler
  const calendarsPath = '/www.googleapis.com/calendar/v3/calendars';
  if (path === calendarsPath) return json({ id: 'e4n-' + ++calendars + '@group' });
  if (path.startsWith(calendarsPath + '/')) {
    const [calendar, , id] = path.slice(calendarsPath.length + 1).split('/').map(decodeURIComponent);
    if (calendar !== 'e4n-' + calendars + '@group') return json({}, 404);
    if (!path.includes('/events')) return json({ id: calendar });
    if (meetMode === 'down') return json({}, 500);
    if (req.method === 'DELETE') { removedEvents.push(id); res.statusCode = 204; return res.end(); }
    if (req.method === 'GET') return json(events.get(id) ?? {}, events.has(id) ? 200 : 404);
    const body = JSON.parse(raw);
    assert.match(body.id, /^[a-v0-9]{5,}$/); assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet'); assert.match(req.url, /conferenceDataVersion=1/);
    if (events.has(body.id)) return json({}, 409);
    const letters = 'abcdefghijklmnop';
    events.set(body.id, { ...body, hangoutLink: 'https://meet.google.com/' + [...body.id.slice(0, 10)].map(char => letters[parseInt(char, 16)]).join('').replace(/^(...)(....)(...)$/, '$1-$2-$3') });
    // İlk yanıtta link henüz hazır olmayabilir.
    return json(body);
  }
  if (path === '/login.microsoftonline.com/common/oauth2/v2.0/token') return json({ access_token: 'a', refresh_token: 'outlook-' + Math.random() });
  if (path === '/graph.microsoft.com/v1.0/me/calendarView') return json({ value: outlookBusy.map(item => ({ showAs: item.showAs ?? 'busy', isCancelled: false,
    start: { dateTime: item.start.slice(0, 19) + '.0000000', timeZone: 'UTC' }, end: { dateTime: item.end.slice(0, 19) + '.0000000', timeZone: 'UTC' } })) });
  if (path === '/calendar.google.com/gizli.ics') return res.end(linkBody);
  if (path === '/calendar.google.com/kacak.ics') { res.statusCode = 302; res.setHeader('location', 'http://169.254.169.254/'); return res.end(); }
  return json({}, 404);
}).listen(0, '127.0.0.1');
await once(provider, 'listening');
const fake = 'http://127.0.0.1:' + provider.address().port;
Object.assign(process.env, {
  INTRO_HOURS: 'off',
  NODE_ENV: 'test', VERCEL: '1', KABUMI_WEBHOOK_SECRET: '', E4N_INTRO_APPOINTMENTS: '', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', PUBLIC_SITE_URL: 'https://example.invalid',
  MEMBERSHIP_OFFER_CHECKOUT: 'paused', MEMBERSHIP_OFFER_VISITS_FROM: new Date(Date.now() - 3600000).toISOString(),
  CALENDAR_TEST_ORIGIN: fake, GOOGLE_CALENDAR_CLIENT_ID: 'g', GOOGLE_CALENDAR_CLIENT_SECRET: 'g', MICROSOFT_CALENDAR_CLIENT_ID: 'm', MICROSOFT_CALENDAR_CLIENT_SECRET: 'm',
  KAPSO_API_URL: fake + '/kapso', KAPSO_API_KEY: 'fixture', KAPSO_PHONE_NUMBER_ID: 'PHONE', KAPSO_BOOKED_TEMPLATE: 'onay', KAPSO_HOST_TEMPLATE: 'sorumlu', KAPSO_MEETING_TEMPLATE: 'hatirlatma',
});
const { default: pool } = await import('../src/config/db.js');
await (await import('../src/config/versioned-schema.js')).applyVersionedSchema();
const { default: app } = await import('../src/index.js');
const server = createServer(app).listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const user = role => one("INSERT INTO users(name,email,role,account_status,profession) VALUES ('Deneme',$1,$2,'ACTIVE','Test') RETURNING id,role", [role + '@example.invalid', role]);
const [admin, member] = [await user('ADMIN'), await user('MEMBER')];
async function call(method, path, body, actor, headers = {}) {
  const response = await fetch(base + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers,
    ...(actor ? { authorization: 'Bearer ' + jwt.sign({ id: actor.id, role: actor.role }, secret) } : {}) }, body: body && JSON.stringify(body) });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* düz metin */ }
  return { status: response.status, data, headers: response.headers };
}
const meet = n => 'https://meet.google.com/abc-defg-hi' + 'xab'[n];
const person = (name, n, phone) => ({ name, email: name.toLowerCase() + '@example.invalid', phone, meetUrl: meet(n) });
// Dönen bağlantının yerine bilinen bir bağlantı konur.
async function invite(id, letter) {
  const token = letter.repeat(32);
  await pool.query("UPDATE intro_hosts SET invite_hash=$2,invite_expires_at=now()+interval '1 day' WHERE id=$1", [id, createHash('sha256').update(token).digest('hex')]);
  return token;
}
const hostState = async id => (await call('GET', '/admin/intro/calendar', null, admin)).data.hosts.find(host => host.id === id)?.state;
// Beş dakikalık okuma aralığını testte beklememek için
const stale = () => pool.query("UPDATE intro_hosts SET checked_at=now()-interval '10 minutes'");
const lead = (name, phone) => one("INSERT INTO public_visitors(name,email,phone,status,source,booking_token) VALUES ($1,$2,$3,'CONTACTED','meta_ads',$4) RETURNING *", [name, name.toLowerCase() + '@aday.invalid', phone, name.padEnd(24, 'x')]);
const times = async who => { await stale(); return (await call('GET', '/gorusme/' + who.booking_token)).data.slots.map(slot => slot.startsAt.slice(11, 16)); };
const slotAt = async (who, time) => { await stale(); return (await call('GET', '/gorusme/' + who.booking_token)).data.slots.find(slot => slot.startsAt.slice(11, 16) === time); };
const book = (who, slot) => call('POST', `/gorusme/${who.booking_token}/book`, { slotId: slot.id });

try {
  // Ekleme ve yetki
  assert.equal((await call('POST', '/admin/intro/hosts', person('Mert', 1, ''), member)).status, 403);
  assert.equal((await call('POST', '/admin/intro/hosts', { email: 'x' }, admin)).status, 400);
  // Yalnız mail yeter
  const added = await call('POST', '/admin/intro/hosts', { email: 'mert@example.invalid' }, admin);
  assert.equal(added.status, 200); 
  // Mail gitmez; dönen bağlantı çalışır, yenisi alınınca eskisi ölür
  const path = url => { assert.match(url, /^https:\/\/example\.invalid\/takvim-bagla\/[\w-]{32}$/); return url.slice('https://example.invalid'.length); };
  assert.equal((await call('GET', path(added.data.url))).status, 200);
  assert.equal((await call('POST', `/admin/intro/hosts/${added.data.id}/invite`, {}, member)).status, 403);
  const renewed = await call('POST', `/admin/intro/hosts/${added.data.id}/invite`, {}, admin);
  assert.equal((await call('GET', path(renewed.data.url))).status, 200); assert.equal((await call('GET', path(added.data.url))).status, 404);
  assert.equal((await call('POST', '/admin/intro/hosts', person('Mert', 1, ''), admin)).status, 409);
  const mert = added.data.id, sena = (await call('POST', '/admin/intro/hosts', { email: 'sena@example.invalid' }, admin)).data.id;
  const hostSlots = { hostIds: [mert, sena], days: [day], from: '13:00', to: '15:00', minutes: 60 };
  assert.equal((await call('POST', '/admin/intro/slots', hostSlots, admin)).status, 400);
  assert.equal((await call('PUT', '/admin/intro/hosts/' + mert, { name: '', email: 'mert@example.invalid', phone: '', meetUrl: '' }, admin)).status, 200);
  const mertToken = await invite(mert, 'm'), senaToken = await invite(sena, 's');
  // Önce takvim bağlanır; bilgiler yazılana kadar kişi onaylı sayılmaz
  assert.equal((await call('GET', `/takvim-bagla/${mertToken}/google`)).status, 302);
  assert.equal((await call('POST', `/takvim-bagla/${mertToken}/link`, { url: 'https://calendar.google.com/gizli.ics' })).data.provider, 'link');
  assert.equal(await hostState(mert), 'INVITED');
  assert.equal((await call('POST', '/admin/intro/slots', hostSlots, admin)).status, 400);
  for (const wrong of [{ name: '' }, { phone: '' }, { phone: '123' }, { meetUrl: 'https://example.invalid' }, { meetUrl: '' }]) assert.equal((await call('POST', `/takvim-bagla/${mertToken}/details`, { ...person('Mert', 1, '05550000101'), ...wrong })).status, 400);
  assert.equal((await call('POST', `/takvim-bagla/${mertToken}/details`, person('Mert', 1, '0555 000 01 01'))).data.meetUrl, meet(1));
  assert.equal(await hostState(mert), 'CONNECTED');
  assert.equal((await call('POST', `/takvim-bagla/${mertToken}/disconnect`, {})).data.provider, null);
  assert.equal((await call('POST', `/takvim-bagla/${senaToken}/details`, person('Sena', 2, '05550000102'))).status, 200);
  assert.equal((await call('PUT', '/admin/intro/hosts/' + mert, { name: '', email: 'mert@example.invalid', phone: '', meetUrl: '' }, admin)).status, 400);
  assert.equal((await call('POST', '/admin/intro/slots', hostSlots, admin)).data.created, 4);

  // Takvimini bağlamayan kişinin saati adaya görünmez
  const [ayse, burak, ceren] = [await lead('Ayse', '05550000001'), await lead('Burak', '05550000002'), await lead('Ceren', '05550000003')];
  assert.deepEqual(await times(ayse), []);

  // Google ile bağlama
  assert.equal((await call('GET', '/takvim-bagla/' + 'x'.repeat(32))).status, 404);
  const start = await call('GET', `/takvim-bagla/${mertToken}/google`);
  assert.equal(start.status, 302);
  const target = new URL(start.headers.get('location'));
  assert.equal(target.hostname, 'accounts.google.com'); assert.equal(target.searchParams.get('redirect_uri'), 'https://example.invalid/api/takvim-donus/google');
  const jar = start.headers.get('set-cookie').split(';')[0], state = target.searchParams.get('state');
  assert.equal((await call('GET', `/takvim-donus/google?code=c&state=${state}`)).status, 400);
  assert.equal((await call('GET', '/takvim-donus/google?code=c&state=yanlis', null, null, { cookie: jar })).status, 400);
  scope = 'openid';
  const back = () => call('GET', `/takvim-donus/google?code=c&state=${state}`, null, null, { cookie: jar });
  assert.match((await back()).headers.get('location'), /sonuc=izin$/); assert.equal(await hostState(mert), 'INVITED');
  scope = 'https://www.googleapis.com/auth/calendar.freebusy';
  assert.match((await back()).headers.get('location'), /sonuc=izin$/); assert.equal(calendars, 0);
  scope += ' https://www.googleapis.com/auth/calendar.app.created';
  assert.match((await back()).headers.get('location'), /sonuc=tamam$/); assert.equal(await hostState(mert), 'CONNECTED'); assert.equal(calendars, 1);
  // Google ile bağlanan kişi Meet linki yazmaz; ad ve numara yeter
  await pool.query("UPDATE intro_hosts SET name='',phone='',meet_url='' WHERE id=$1", [mert]); assert.equal(await hostState(mert), 'INVITED');
  assert.equal((await call('POST', `/takvim-bagla/${mertToken}/details`, { name: 'Mert', phone: '05550000101', meetUrl: '' })).data.meetUrl, '');
  assert.equal(await hostState(mert), 'CONNECTED');
  assert.equal((await one("SELECT count(*)::int AS n FROM intro_slots WHERE host_id=$1 AND meet_url<>''", [mert])).n, 0);
  assert.equal((await call('POST', `/takvim-bagla/${mertToken}/details`, person('Mert', 1, '05550000109'))).status, 409);
  assert.ok(!(await one('SELECT calendar_secret FROM intro_hosts WHERE id=$1', [mert])).calendar_secret.includes('refresh'));
  assert.deepEqual(await times(ayse), ['10:00', '11:00']);

  // Link ile bağlama; başka sunucuya yönlendirme izlenmez
  assert.equal((await call('POST', `/takvim-bagla/${senaToken}/link`, { url: 'https://example.invalid/a.ics' })).status, 400);
  assert.equal((await call('POST', `/takvim-bagla/${senaToken}/link`, { url: 'https://calendar.google.com/kacak.ics' })).status, 400);
  assert.equal((await call('POST', `/takvim-bagla/${senaToken}/link`, { url: 'https://calendar.google.com/yok.ics' })).status, 400);
  assert.equal((await call('POST', `/takvim-bagla/${senaToken}/link`, { url: 'https://calendar.google.com/gizli.ics' })).data.provider, 'link');

  // 13.00'te biri doluysa saat açık kalır, ikisi de doluysa kapanır
  googleBusy = [range('10:15', '10:30')];
  assert.deepEqual(await times(ayse), ['10:00', '11:00']);
  linkBody = ics(['UID:9', `DTSTART:${day.replaceAll('-', '')}T095000Z`, `DTEND:${day.replaceAll('-', '')}T101000Z`]);
  assert.deepEqual(await times(ayse), ['11:00']);
  const calendar = (await call('GET', '/admin/intro/calendar', null, admin)).data;
  assert.deepEqual(calendar.slots.map(slot => slot.hidden), [true, true, false, false]);
  assert.ok(!JSON.stringify(calendar).includes('secret') && !JSON.stringify(calendar).includes('gizli.ics'));

  // Biten saat boş kişiye verilir; adaya ve o kişiye WhatsApp gider
  linkBody = ics();
  const ten = await slotAt(ayse, '10:00');
  const first = await book(ayse, ten);
  assert.equal(first.status, 201); assert.equal(first.data.booking.host, 'Sena'); assert.equal(first.data.booking.meetUrl, meet(2));
  assert.deepEqual(sent.map(item => [item.template.name, item.to]).sort(), [['onay', '905550000001'], ['sorumlu', '905550000102']]);
  const confirmation = sent.find(item => item.template.name === 'onay').template.components[0].parameters;
  assert.equal(confirmation.length, 2); assert.equal(confirmation[1].text, meet(2));
  const toHost = sent.find(item => item.template.name === 'sorumlu').template.components;
  assert.equal(toHost.length, 1); assert.deepEqual(toHost[0].parameters.slice(0, 3).map(item => item.text), ['Sena', 'planlandı', 'Ayse']);
  assert.equal((await book(ayse, ten)).status, 201); assert.equal(sent.length, 2);

  // Aynı saate iki aday: ikisi de farklı kişiye düşer, üçüncüye yer kalmaz
  const eleven = await slotAt(burak, '11:00');
  const race = await Promise.all([burak, ceren].map(who => book(who, eleven)));
  assert.deepEqual(race.map(item => item.status), [201, 201]);
  assert.deepEqual(race.map(item => item.data.booking.host).sort(), ['Mert', 'Sena']);
  assert.equal((await book(await lead('Deniz', '05550000004'), eleven)).status, 409);
  const ofMert = race.find(item => item.data.booking.host === 'Mert').data.booking;
  assert.match(ofMert.meetUrl, /^https:\/\/meet\.google\.com\/[a-p]{3}-[a-p]{4}-[a-p]{3}$/); assert.equal(events.size, 1);
  assert.equal(race.find(item => item.data.booking.host === 'Sena').data.booking.meetUrl, meet(2));

  // Sayfa açıkken takvim dolarsa onay anında yakalanır
  googleBusy = [];
  const free = await slotAt(ceren, '10:00');
  googleBusy = [range('10:00', '11:00')];
  assert.equal((await book(ceren, free)).status, 409);
  googleBusy = [];

  // Saat değişince eski kişiye iptal, yeni kişiye plan bilgisi gider
  const count = sent.length;
  const old = race[1].data.booking.host;
  // Google link vermezse görüşme yine kurulur; link sayfa açılınca tamamlanır ve öncekilerden farklıdır
  meetMode = 'down';
  const late = (await book(ceren, free)).data.booking;
  assert.equal(late.host, 'Mert'); assert.equal(late.meetUrl, null);
  meetMode = 'ok';
  // Kişi E4N takvimini sildiyse yenisi açılır
  calendars++;
  const opened1 = (await call('GET', '/gorusme/' + ceren.booking_token)).data.booking.meetUrl;
  assert.ok(opened1); assert.notEqual(opened1, ofMert.meetUrl);
  assert.equal((await call('GET', '/gorusme/' + ceren.booking_token)).data.booking.meetUrl, opened1);
  assert.equal((await call('GET', '/admin/intro/calendar', null, admin)).data.slots.find(slot => slot.visitorId === ceren.id).meetUrl, opened1);
  const cerenEvent = (await one("SELECT id FROM intro_bookings WHERE visitor_id=$1 AND state='confirmed'", [ceren.id])).id.replaceAll('-', '');
  assert.deepEqual(sent.slice(count).filter(item => item.template.name === 'sorumlu').map(item => item.template.components[0].parameters.slice(0, 2).map(value => value.text).join(' ')).sort(), ['Mert planlandı', old + ' iptal edildi'].sort());

  // Outlook ile bağlama ve boş işaretli etkinlik
  const outlook = await call('GET', `/takvim-bagla/${senaToken}/outlook`);
  const outlookState = new URL(outlook.headers.get('location')).searchParams.get('state');
  outlookBusy = [{ ...range('10:00', '10:30'), showAs: 'free' }, range('11:00', '11:30')];
  assert.match((await call('GET', `/takvim-donus/outlook?code=c&state=${outlookState}`, null, null, { cookie: outlook.headers.get('set-cookie').split(';')[0] })).headers.get('location'), /tamam$/);
  assert.equal((await one("SELECT busy::text AS b FROM intro_hosts WHERE id=$1", [sena])).b.split('),').length, 1);

  // Geçici hata bağlantıyı koparmaz, geri alınan izin koparır
  googleMode = 'down'; await stale(); assert.equal(await hostState(mert), 'CONNECTED');
  await pool.query("UPDATE intro_hosts SET busy_at=now()-interval '25 hours' WHERE id=$1", [mert]); await stale(); assert.equal(await hostState(mert), 'BROKEN');
  googleMode = 'ok'; await stale(); assert.equal(await hostState(mert), 'CONNECTED');
  googleMode = 'revoked'; await stale(); assert.equal(await hostState(mert), 'BROKEN');
  assert.equal((await call('GET', '/takvim-bagla/' + mertToken)).data.provider, null);

  // Hatırlatma ikisine de bir kez gider
  await pool.query("UPDATE intro_slots s SET starts_at=now()+interval '3 hours',ends_at=now()+interval '4 hours' FROM intro_bookings b WHERE b.slot_id=s.id AND b.state='confirmed' AND b.visitor_id=$1", [ayse.id]);
  const { runCrmReminders } = await import('../src/crm-reminders.js');
  const before = sent.length;
  await Promise.all([runCrmReminders(pool), runCrmReminders(pool)]);
  assert.deepEqual(sent.slice(before).map(item => [item.template.name, item.to]).sort(), [['hatirlatma', '905550000001'], ['sorumlu', '905550000102']]);

  googleMode = 'ok';
  // Kaldırma: görüşmesi olan kalır; mail değişince eski bağlantı ölür
  assert.equal((await call('DELETE', '/admin/intro/hosts/' + sena, null, admin)).status, 409);
  assert.equal((await call('PUT', '/admin/intro/hosts/' + sena, { ...person('Sena', 2, '05550000102'), email: 'yeni@example.invalid' }, admin)).status, 200);
  assert.equal((await call('GET', '/takvim-bagla/' + senaToken)).status, 404);
  assert.equal((await call('POST', `/gorusme/${ceren.booking_token}/cancel`)).status, 200);
  assert.ok(removedEvents.includes(cerenEvent));
  await pool.query("UPDATE intro_bookings SET state='cancelled' WHERE slot_id IN (SELECT id FROM intro_slots WHERE host_id=$1)", [mert]);
  assert.equal((await call('DELETE', '/admin/intro/hosts/' + mert, null, admin)).status, 200);
  assert.equal(await hostState(mert), undefined);
  assert.equal((await one('SELECT calendar_secret FROM intro_hosts WHERE id=$1', [mert])).calendar_secret, null);

  // Sabit saatler: takvimi bağlı kişi için her gün 10.00-19.00 (UTC 07.00-16.00); kapatılan saat geri açılmaz
  delete process.env.INTRO_HOURS;
  const far = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
  const fixed = async () => (await call('GET', '/gorusme/' + ceren.booking_token)).data.slots.filter(slot => slot.startsAt.startsWith(far));
  await Promise.all([fixed(), fixed(), fixed()]);
  const opened = await fixed();
  assert.equal(opened.length, 16); assert.ok(!opened.some(slot => slot.startsAt.slice(11, 13) === '09')); assert.equal(opened[0].startsAt, far + 'T07:00:00.000Z'); assert.equal(opened.at(-1).endsAt, far + 'T16:00:00.000Z');
  const calendar14 = (await call('GET', '/admin/intro/calendar', null, admin)).data.slots.filter(slot => !slot.bookingId);
  assert.equal(new Set(calendar14.map(slot => slot.startsAt.slice(0, 10))).size >= 13, true);
  assert.ok(calendar14.every(slot => slot.hostId === sena));
  assert.equal((await call('DELETE', '/admin/intro/slots/' + opened[3].id, null, admin)).status, 200);
  assert.deepEqual((await fixed()).map(slot => slot.id), opened.filter((_, index) => index !== 3).map(slot => slot.id));
  assert.equal((await call('POST', `/gorusme/${ceren.booking_token}/book`, { slotId: opened[0].id })).status, 201);
  assert.equal((await fixed()).length, 14);
  // Elle açarken de öğle arası atlanır
  const lunch = { hostIds: [sena], days: [new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10)], from: '11:00', to: '14:00', minutes: 45 };
  assert.equal((await call('POST', '/admin/intro/slots', lunch, admin)).data.created, 2);
  console.log('Intro hosts contract PASS');
} finally {
  server.closeAllConnections(); server.close(); provider.close(); await pool.end();
}
