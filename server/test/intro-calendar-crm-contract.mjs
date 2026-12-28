// Meta başvurusu → CRM → WhatsApp → saat seçimi akışı. Meta ve Kapso yerel sahte sunuculardır.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';

const { DB_HOST, DB_NAME, DATABASE_URL, POSTGRES_URL } = process.env;
assert.equal(DB_HOST, '127.0.0.1');
assert.match(DB_NAME, /^e4n_intro_contract\w*$/);
assert.ok(!DATABASE_URL && !POSTGRES_URL);

const { serviceArea } = await import('../src/service-area.js');
for (const [city, area] of [['İstanbul', 'IN'], ['ISTANBUL', 'IN'], ['Izmir', 'IN'], ['Keçiören', 'IN'], ['Kadıkoy', 'IN'], ['KADIKÖY / İSTANBUL', 'IN'],
  ['Büyük Çekmece', 'IN'], ['istabul', 'IN'], ['Bornova', 'IN'], ['Ankara Gölbaşı', 'IN'], ['Adıyaman Gölbaşı', 'OUT'], ['Bursa', 'OUT'], ['Şanlıurfa', 'OUT'],
  ['Van', 'OUT'], ['Aydın', 'OUT'], ['Antalya', 'OUT'], ['Eskişehr', 'OUT'], ['', 'CHECK'], [undefined, 'CHECK'], ['evet', 'CHECK'], ['Berlin', 'CHECK']]) {
  assert.equal(serviceArea(city).area, area, String(city));
}
const { whatsappNumber } = await import('../src/crm-store.js');
for (const [phone, expected] of [['+905550000001', '905550000001'], ['0555 000 00 01', '905550000001'], ['5550000001', '905550000001'], ['02120000000', null], ['test', null], ['+4915100000000', '4915100000000']]) {
  assert.equal(whatsappNumber(phone), expected, phone);
}

const leads = new Map();
const sent = [];
let kapsoMode = 'ok', metaDown = false;
const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/graph/')) {
    const lead = leads.get(new URL(req.url, 'http://x').pathname.split('/').pop());
    if (metaDown || !lead) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'Session has expired' } })); }
    if (req.url.includes('ad_name')) return res.end(JSON.stringify({ ad_name: 'Reklam A', campaign_name: 'Kampanya' }));
    return res.end(JSON.stringify(lead));
  }
  assert.equal(req.url, '/kapso/PHONE/messages');
  assert.equal(req.headers['x-api-key'], 'fixture');
  if (kapsoMode === 'reject') { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'Template not found' } })); }
  if (kapsoMode === 'broken') { res.statusCode = 502; return res.end('{}'); }
  sent.push(JSON.parse(raw));
  res.end(JSON.stringify({ messages: [{ id: 'wamid.' + sent.length }] }));
}).listen(0, '127.0.0.1');
await once(provider, 'listening');
const fake = 'http://127.0.0.1:' + provider.address().port;
const secret = 'intro-contract-fixture-only';
Object.assign(process.env, {
  INTRO_HOURS: 'off',
  NODE_ENV: 'test', VERCEL: '1', JWT_SECRET: secret, KABUMI_WEBHOOK_SECRET: '', E4N_INTRO_APPOINTMENTS: '', SMTP_HOST: '127.0.0.1', SMTP_PORT: '1',
  MEMBERSHIP_OFFER_CHECKOUT: 'paused', MEMBERSHIP_OFFER_VISITS_FROM: new Date(Date.now() - 3600000).toISOString(), PUBLIC_SITE_URL: 'https://example.invalid',
  META_APP_SECRET: secret, META_VERIFY_TOKEN: secret, META_PAGE_ACCESS_TOKEN: 'fixture', META_GRAPH_URL: fake + '/graph',
  KAPSO_API_URL: fake + '/kapso', KAPSO_API_KEY: 'fixture', KAPSO_PHONE_NUMBER_ID: 'PHONE', KAPSO_WELCOME_TEMPLATE: 'e4n_tanitim',
  KAPSO_WELCOME_VIDEO_URL: 'https://example.invalid/e4n.mp4', KAPSO_WEBHOOK_SECRET: secret,
});
const { default: pool } = await import('../src/config/db.js');
const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
await applyVersionedSchema();
const { default: app } = await import('../src/index.js');
const server = createServer(app).listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const user = (email, role) => one("INSERT INTO users(name,email,role,account_status,profession) VALUES ('Deneme Kişi',$1,$2,'ACTIVE','Test') RETURNING id,role", [email, role]);
const [admin, member] = [await user('admin@example.invalid', 'ADMIN'), await user('uye@example.invalid', 'MEMBER')];
async function call(method, path, body, actor) {
  const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json',
    ...(actor ? { authorization: 'Bearer ' + jwt.sign({ id: actor.id, role: actor.role }, secret) } : {}) }, body: body && JSON.stringify(body) });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* düz metin */ }
  return { status: response.status, data };
}
const sign = raw => createHmac('sha256', secret).update(raw).digest('hex');
const field = (name, value) => ({ name, values: [value] });
function addLead(id, { name = 'Aday', email = `aday${id}@example.invalid`, phone, city }) {
  leads.set(String(id), { id: String(id), created_time: '2026-12-28T10:00:00+0000', form_id: '1', ad_id: '2', field_data: [
    field('kendi_işinizin_sahibi_misiniz?', 'evet'), field('faaliyet_gösterdiğiniz_sektör', 'Mali müşavir'),
    field('email', email), field('first_name', name), field('phone_number', phone), field('city', city)] });
}
async function notifyMeta(ids, signature, formId = 1) {
  // Büyük kimlikler bilerek sayı olarak gönderilir.
  const raw = '{"object":"page","entry":[{"id":1,"changes":[' + ids.map(id => `{"field":"leadgen","value":{"leadgen_id":${id},"form_id":${formId}}}`).join() + ']}]}';
  return (await fetch(base + '/meta/leads', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + (signature ?? sign(raw)) } })).status;
}
const byMeta = id => one('SELECT * FROM public_visitors WHERE meta_lead_id=$1', [String(id)]);
const total = async () => (await one('SELECT count(*)::int AS n FROM public_visitors')).n;

try {
  // Meta doğrulaması ve imza
  assert.equal((await call('GET', `/meta/leads?hub.mode=subscribe&hub.challenge=123&hub.verify_token=${secret}`)).data, 123);
  assert.equal((await call('GET', '/meta/leads?hub.challenge=123&hub.verify_token=yanlis')).status, 403);
  assert.equal(await notifyMeta(['1'], '0'.repeat(64)), 401);

  // Hizmet alanındaki aday: alanlar doğru yere düşer, tek mesaj gider
  const big = '12345678901234567891';
  addLead(big, { name: 'Ayşe', phone: '+905550000001', city: 'Kadıkoy' });
  assert.equal(await notifyMeta([big]), 200);
  assert.deepEqual(await Promise.all([notifyMeta([big]), notifyMeta([big])]), [200, 200]);
  let lead = await byMeta(big);
  assert.equal(lead.name, 'Ayşe'); assert.equal(lead.profession, 'Mali müşavir'); assert.equal(lead.form_data.city, 'Kadıkoy');
  assert.equal(lead.form_data.own_business, 'evet'); assert.equal(lead.status, 'CONTACTED'); assert.equal(lead.whatsapp_state, 'SENT');
  assert.equal(sent.length, 1); assert.equal(sent[0].to, '905550000001');
  assert.deepEqual(sent[0].template.components.map(item => item.type), ['header', 'button']);
  assert.equal(sent[0].template.components[1].parameters[0].text, lead.booking_token);
  assert.ok(!JSON.stringify(sent[0].template).includes(lead.name.split(' ')[0]));

  // Hizmet alanı dışı ve belirsiz şehir: mesaj yok
  addLead(2, { phone: '+905550000002', city: 'Bursa' }); addLead(3, { phone: '+905550000003', city: '' });
  assert.equal(await notifyMeta([2, 3]), 200);
  assert.equal(sent.length, 1);
  let listing = (await call('GET', '/admin/crm/leads', null, admin)).data;
  const area = id => listing.leads.find(item => item.meta_lead_id === String(id)).area;
  assert.deepEqual([area(big), area(2), area(3)], ['IN', 'OUT', 'CHECK']);
  const unclear = await byMeta(3);
  assert.equal((await call('POST', `/admin/crm/leads/${unclear.id}/whatsapp`, {}, admin)).data.code, 'OUT_OF_AREA');
  assert.equal((await call('PUT', `/admin/crm/leads/${unclear.id}/area`, { area: 'IN' }, admin)).status, 200);
  assert.equal((await call('POST', `/admin/crm/leads/${unclear.id}/whatsapp`, {}, admin)).status, 200);
  assert.equal(sent.length, 2);

  // Aynı kişinin ikinci başvurusu yeni kart açmaz, ikinci mesaj göndermez
  const before = await total();
  addLead(4, { phone: '0555 000 00 01', city: 'İstanbul' });
  assert.equal(await notifyMeta([4]), 200);
  assert.equal(await total(), before); assert.equal(sent.length, 2);

  // Meta'ya ulaşılamazsa başvuru kaybolmaz
  metaDown = true; addLead(5, { phone: '+905550000005', city: 'Ankara' });
  assert.equal(await notifyMeta([5]), 503);
  assert.equal((await call('GET', '/admin/crm/leads', null, admin)).data.missingMeta.count, 1);
  metaDown = false; kapsoMode = 'reject';
  assert.deepEqual((await call('POST', '/admin/crm/meta/retry', {}, admin)).data, { saved: 1, failed: 0 });
  assert.equal((await byMeta(5)).whatsapp_state, 'FAILED'); assert.equal((await byMeta(5)).status, 'PENDING');
  kapsoMode = 'broken'; addLead(6, { phone: '+905550000006', city: 'İzmir' });
  assert.equal(await notifyMeta([6]), 200);
  assert.equal((await byMeta(6)).whatsapp_state, 'UNKNOWN');
  kapsoMode = 'ok';

  // Kapso durumları geriye gitmez, yanıt adayın geçmişine düşer
  const kapso = async (event, message) => {
    const raw = JSON.stringify({ message });
    return (await fetch(base + '/kapso/webhook', { method: 'POST', body: raw, headers: { 'x-webhook-event': 'whatsapp.message.' + event, 'x-webhook-signature': sign(raw) } })).status;
  };
  assert.equal((await fetch(base + '/kapso/webhook', { method: 'POST', body: '{}' })).status, 401);
  for (const event of ['read', 'delivered', 'failed']) assert.equal(await kapso(event, { id: 'wamid.1' }), 200);
  assert.equal((await byMeta(big)).whatsapp_state, 'READ');
  for (let i = 0; i < 2; i++) assert.equal(await kapso('received', { id: 'wamid.in', from: '905550000001', type: 'text', text: { body: 'Merhaba' } }), 200);
  assert.equal((await one("SELECT count(*)::int AS n FROM crm_messages WHERE direction='IN' AND visitor_id=$1", [lead.id])).n, 1);
  assert.equal(lead.form_data.meta_ad_name, 'Reklam A');

  // Cevap bekleyen aday, CRM'den yazma ve 24 saat kuralı
  const listed = async id => (await call('GET', '/admin/crm/leads', null, admin)).data.leads.find(item => item.id === id);
  assert.equal((await listed(lead.id)).needs_reply, true); assert.equal((await listed(lead.id)).last_reply, 'Merhaba');
  const chat = `/admin/crm/leads/${lead.id}/messages`, requestId = crypto.randomUUID(), count = sent.length;
  const twice = await Promise.all([1, 2].map(() => call('POST', chat, { text: 'Merhaba Ayşe', requestId }, admin)));
  assert.deepEqual(twice.map(item => item.data.state).sort(), ['DUPLICATE', 'SENT']);
  assert.equal(sent.length, count + 1); assert.deepEqual(sent.at(-1).text, { body: 'Merhaba Ayşe' });
  assert.equal((await listed(lead.id)).needs_reply, false);
  assert.equal(await kapso('read', { id: 'wamid.' + sent.length }), 200);
  const talk = (await call('GET', chat, null, admin)).data;
  assert.deepEqual(talk.messages.map(item => [item.kind, item.state]), [['WELCOME', 'READ'], ['REPLY', 'RECEIVED'], ['TEXT', 'READ']]);
  assert.ok(Date.parse(talk.replyUntil) > Date.now());
  await kapso('received', { id: 'wamid.in2', from: '905550000001', type: 'image', image: {} });
  assert.equal((await listed(lead.id)).last_reply, '(fotoğraf)');
  assert.equal((await call('POST', `/admin/crm/leads/${lead.id}/handled`, {}, admin)).status, 200);
  assert.equal((await listed(lead.id)).needs_reply, false);
  await pool.query("UPDATE crm_messages SET created_at=now()-interval '25 hours' WHERE direction='IN'");
  assert.equal((await call('POST', chat, { text: 'Geç kaldı', requestId: crypto.randomUUID() }, admin)).data.code, 'WINDOW_CLOSED');
  assert.equal((await call('POST', chat, { text: 'x', requestId }, member)).status, 403);

  // "Beni yetkiliye yönlendir": iki yetkiliye adayın numarası bir kez gider, düz yazıda gitmez
  Object.assign(process.env, { KAPSO_STAFF_TEMPLATE: 'e4n_yetkili_talebi', KAPSO_STAFF_PHONES: '+90 555 000 09 01, 05550000902' });
  const staffBefore = sent.length, press = { id: 'wamid.staff', from: '905550000001', type: 'button', button: { text: 'Beni yetkiliye yönlendir', payload: 'Beni yetkiliye yönlendir' } };
  for (let i = 0; i < 2; i++) assert.equal(await kapso('received', press), 200);
  assert.equal(await kapso('received', { id: 'wamid.staff2', from: '905550000001', type: 'text', text: { body: 'yetkili kim' } }), 200);
  const alerts = sent.slice(staffBefore);
  assert.deepEqual(alerts.map(item => item.to).sort(), ['905550000901', '905550000902']);
  assert.ok(alerts.every(item => item.template.name === 'e4n_yetkili_talebi' && item.template.components[0].parameters[0].text === '+905550000001'));
  assert.equal((await one("SELECT detail FROM crm_events WHERE visitor_id=$1 AND kind='STAFF_REQUESTED'", [lead.id])).detail, '2 / 2 yetkiliye bildirildi.');
  await pool.query("DELETE FROM crm_messages WHERE wamid IN ('wamid.staff','wamid.staff2')");

  // Sorumlu kişi yalnız yönetici olabilir
  assert.equal((await call('PUT', `/admin/crm/leads/${lead.id}/owner`, { ownerId: member.id }, admin)).status, 400);
  assert.equal((await call('PUT', `/admin/crm/leads/${lead.id}/owner`, { ownerId: admin.id }, admin)).status, 200);
  assert.equal((await listed(lead.id)).owner_id, admin.id);

  // Koltuk: aynı meslek dolu, diğer grup boş; genel sektör yanıtında hüküm verilmez
  const group = name => one("INSERT INTO groups(name,status) VALUES ($1,'ACTIVE') RETURNING id", [name]);
  const [full] = [await group('Dolu'), await group('Boş')];
  const holder = await one("INSERT INTO users(name,email,role,account_status,profession) VALUES ('Koltuk Sahibi','koltuk@example.invalid','MEMBER','ACTIVE','MALİ MÜŞAVİR') RETURNING id");
  assert.equal((await listed(lead.id)).seats, null);
  await pool.query("INSERT INTO group_members(user_id,group_id,status) VALUES ($1,$2,'ACTIVE')", [holder.id, full.id]);
  assert.deepEqual((await listed(lead.id)).seats, { open: 1, total: 2 });
  const { groups: seats } = (await call('GET', `/admin/crm/leads/${lead.id}/seats`, null, admin)).data;
  assert.deepEqual(seats.map(item => [item.name, item.state, item.holder]), [['Boş', 'OPEN', null], ['Dolu', 'TAKEN', 'Koltuk Sahibi']]);
  assert.equal((await call('PUT', `/admin/crm/leads/${lead.id}/profession`, { profession: 'Hizmet sektörü' }, admin)).status, 200);
  assert.equal((await call('GET', `/admin/crm/leads/${lead.id}/seats`, null, admin)).data.groups, null);

  // Saat açma
  const day = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const meetUrl = 'https://meet.google.com/abc-defg-hij';
  const host = await one("INSERT INTO intro_hosts(name,email,meet_url,provider,calendar_secret,connected_at,busy_at,checked_at) VALUES ('Görüşen','gorusen@example.invalid',$1,'link','test',now(),now(),now()+interval '1 day') RETURNING id", [meetUrl]);
  const plan = { hostIds: [host.id], days: [day], from: '10:00', to: '11:30', minutes: 30 };
  assert.equal((await call('POST', '/admin/intro/slots', plan, member)).status, 403);
  assert.equal((await call('POST', '/admin/intro/slots', { ...plan, hostIds: [admin.id] }, admin)).status, 400);
  assert.deepEqual((await call('POST', '/admin/intro/slots', plan, admin)).data, { created: 3, skipped: 0 });
  assert.deepEqual((await call('POST', '/admin/intro/slots', plan, admin)).data, { created: 0, skipped: 3 });

  // Aday sayfası ve aynı saate iki istek
  const path = '/gorusme/' + lead.booking_token;
  const page = (await call('GET', path)).data;
  assert.equal(page.slots.length, 3); assert.equal(page.slots[0].startsAt, day + 'T07:00:00.000Z');
  // Rastgele saat kimliği de 555 içerebilir; kimlikler dışında aranır.
  const shown = JSON.stringify({ ...page, slots: page.slots.map(slot => ({ ...slot, id: '' })) });
  assert.ok(!shown.includes('555') && !shown.includes('@'), shown);
  assert.equal((await call('GET', '/gorusme/' + 'x'.repeat(24))).status, 404);
  const other = await byMeta(6);
  const race = await Promise.all([lead, other].map(item => call('POST', `/gorusme/${item.booking_token}/book`, { slotId: page.slots[0].id })));
  assert.deepEqual(race.map(item => item.status).sort(), [201, 409]);
  const winner = race[0].status === 201 ? lead : other;
  const mine = '/gorusme/' + winner.booking_token;
  // Saat değişince eskisi yeniden açılır
  const moved = await call('POST', mine + '/book', { slotId: page.slots[1].id });
  assert.equal(moved.status, 201); assert.equal(moved.data.booking.startsAt, page.slots[1].startsAt);
  assert.ok(moved.data.slots.some(slot => slot.id === page.slots[0].id));
  assert.equal((await one('SELECT status FROM public_visitors WHERE id=$1', [winner.id])).status, 'BOOKED');
  assert.equal((await call('DELETE', '/admin/intro/slots/' + page.slots[1].id, null, admin)).status, 409);
  let open = (await call('GET', '/admin/intro/calendar', null, admin)).data.slots.find(slot => slot.bookingId);
  assert.equal((await call('PUT', '/admin/intro/bookings/' + open.bookingId, { state: 'completed' }, admin)).status, 409);
  assert.equal((await call('POST', mine + '/cancel')).data.booking.state, 'cancelled');
  assert.equal((await one('SELECT status FROM public_visitors WHERE id=$1', [winner.id])).status, 'CONTACTED');

  // Eski lead ayrı durur; yeniden başvurunca, yazınca veya elle yeni adaylara geçer
  const old = await one("INSERT INTO public_visitors(name,email,phone,source,status,legacy) VALUES ('Eski','eski@example.invalid','+905550000060','legacy_data','PENDING',true) RETURNING id");
  assert.equal(lead.legacy, false); assert.equal((await listed(old.id)).legacy, true);
  addLead(60, { name: 'Eski', phone: '+905550000060', city: 'Bursa' });
  assert.equal(await notifyMeta([60]), 200);
  assert.equal((await listed(old.id)).legacy, false);
  await pool.query('UPDATE public_visitors SET legacy=true WHERE id=$1', [old.id]);
  assert.equal((await call('POST', `/admin/crm/leads/${old.id}/activate`, {}, admin)).status, 200);
  assert.equal((await listed(old.id)).legacy, false);

  // Dosyadan ekleme: tamamı yeniden yüklenebilir, eski tarihliler eski bölüme girer, yeniden başvuran öne çıkar
  const row = (n, created_time, extra = {}) => ({ name: 'Dosya ' + n, email: `dosya${n}@example.invalid`, phone: '+9055500008' + n, profession: 'Test', form_data: { city: 'İzmir', created_time }, ...extra });
  const [recent, october] = ['2026-12-28T09:00:00.000Z', '2026-10-14T09:00:00.000Z'];
  const waiting = await one("INSERT INTO public_visitors(name,email,phone,source,status,legacy) VALUES ('Bekleyen','bekleyen@example.invalid','0555 000 08 83','legacy_data','CONTACTED',true) RETURNING id");
  const rows = [row(80, recent), row(81, october), row(82, october), row(82, recent, { email: '' }), row(83, recent, { email: '' }), row(80, recent, { phone: '' }), row(84, '', { name: '' })];
  const upload = body => call('POST', '/admin/crm/import', body, admin);
  const sentBefore = sent.length, file = { source: 'meta_import', rows };
  const uploads = (await Promise.all([upload(file), upload(file)])).map(item => item.data);
  uploads.sort((a, b) => b.added - a.added);
  assert.deepEqual(uploads, [{ added: 2, old: 2, reapplied: 2, duplicates: 1 }, { added: 0, old: 0, reapplied: 0, duplicates: 7 }]);
  const named = async name => (await call('GET', '/admin/crm/leads', null, admin)).data.leads.filter(item => item.name === name);
  assert.deepEqual((await Promise.all(['Dosya 80', 'Dosya 81', 'Dosya 82', 'İsimsiz başvuru'].map(named))).map(list => list.map(item => item.legacy)), [[false], [true], [false], [false]]);
  assert.equal((await listed(waiting.id)).legacy, false); assert.equal((await listed(waiting.id)).status, 'CONTACTED');
  assert.equal(sent.length, sentBefore);
  assert.equal((await upload({ source: 'web', rows })).status, 400); assert.equal((await upload({ source: 'meta_import', rows: [] })).status, 400);
  assert.equal((await call('POST', '/admin/crm/import', file, member)).status, 403);

  // Toplu tanıtım: takvim boşken gitmez, aynı kişiye aynı anda iki istekle bile bir kez gider
  const [fresh] = await named('Dosya 80'), bulk = () => call('POST', `/admin/crm/leads/${fresh.id}/whatsapp`, { once: true }, admin);
  assert.equal(fresh.whatsapp_state, null);
  const { rows: closedNow } = await pool.query('UPDATE intro_slots SET closed_at=now() WHERE closed_at IS NULL RETURNING id');
  const noSlots = await bulk();
  assert.equal(noSlots.status, 409); assert.equal(noSlots.data.code, 'NO_SLOTS'); assert.equal(sent.length, sentBefore);
  await pool.query('UPDATE intro_slots SET closed_at=NULL WHERE id=ANY($1)', [closedNow.map(item => item.id)]);
  const both = await Promise.all([bulk(), bulk()]);
  assert.deepEqual(both.map(item => item.data.code).sort(), ['ALREADY_SENT', 'SENT']);
  assert.equal((await bulk()).data.code, 'ALREADY_SENT'); assert.equal(sent.length, sentBefore + 1);
  assert.equal((await call('POST', `/admin/crm/leads/${fresh.id}/whatsapp`, { once: true }, member)).status, 403);

  // Meta'nın Google Sheet'e yazdığı satırlar: imzasız alınmaz, tekrar gelen atlanır, tanıtım yalnız yeni başvurana bir kez gider
  const sheetSent = sent.length, sheetLine = (n, extra = {}) => ({ id: 'l:12345678901234' + n, created_time: new Date(Date.now() - 60000).toISOString(), ad_id: 'ag:77', ad_name: 'Reklam S', campaign_name: 'Kampanya S',
    form_id: 'f:850509851184981', platform: 'ig', 'kendi_işinizin_sahibi_misiniz?': 'evet', 'faaliyet_gösterdiğiniz_sektör?': 'Mimar', full_name: 'Sheet ' + n, phone_number: 'p:+9055500007' + n,
    email: `sheet${n}@example.invalid`, city: 'Kadıköy', lead_status: 'CREATED', ...extra });
  const sheet = async (body, secret = 'sheet-fixture') => {
    const raw = JSON.stringify(body), response = await fetch(base + '/sheet/leads', { method: 'POST', body: raw,
      headers: { 'content-type': 'application/json', 'x-e4n-signature': createHmac('sha256', secret).update(raw).digest('hex') } });
    return { status: response.status, data: response.ok ? await response.json() : null };
  };
  assert.equal((await sheet({ rows: [sheetLine(10)] })).status, 503);
  process.env.SHEET_LEADS_SECRET = 'sheet-fixture'; process.env.META_FORM_IDS = '850509851184981';
  assert.equal((await sheet({ rows: [sheetLine(10)] }, 'baska')).status, 401);
  assert.equal((await sheet({ rows: [] })).status, 400);
  const sheetRows = { rows: [sheetLine(10), sheetLine(11, { created_time: '2026-10-01T10:00:00+03:00' }), sheetLine(12, { form_id: 'f:999' }), sheetLine(13, { full_name: '<test lead: dummy data for full_name>' }), sheetLine(14, { phone_number: '', email: '' })] };
  assert.deepEqual((await sheet(sheetRows)).data, { added: 1, old: 1, reapplied: 0, duplicates: 0, skipped: 3, messaged: 1 });
  assert.deepEqual((await sheet(sheetRows)).data, { added: 0, old: 0, reapplied: 0, duplicates: 2, skipped: 3, messaged: 0 });
  const [fromSheet] = await named('Sheet 10');
  assert.equal(fromSheet.phone, '+905550000710'); assert.equal(fromSheet.profession, 'Mimar'); assert.equal(fromSheet.area, 'IN');
  const stored = await one('SELECT form_data,status,whatsapp_state FROM public_visitors WHERE id=$1', [fromSheet.id]);
  assert.equal(stored.form_data.own_business, 'evet'); assert.equal(stored.form_data.meta_ad_id, '77'); assert.equal(stored.form_data.meta_form_id, '850509851184981'); assert.equal(stored.form_data.platform, 'ig');
  assert.equal(stored.whatsapp_state, 'SENT'); assert.equal(stored.status, 'CONTACTED'); assert.equal(sent.length, sheetSent + 1); assert.equal(sent.at(-1).to, '905550000710');
  // İki gün önceki başvuru, başka şehir ve boş takvim: kayıt girer, mesaj gitmez
  const older = new Date(Date.now() - 48 * 3600_000).toISOString();
  assert.deepEqual((await sheet({ rows: [sheetLine(15, { created_time: older }), sheetLine(16, { city: 'Bursa' })] })).data, { added: 2, old: 0, reapplied: 0, duplicates: 0, skipped: 0, messaged: 0 });
  const { rows: shut } = await pool.query('UPDATE intro_slots SET closed_at=now() WHERE closed_at IS NULL RETURNING id');
  assert.equal((await sheet({ rows: [sheetLine(17)] })).data.messaged, 0);
  await pool.query('UPDATE intro_slots SET closed_at=NULL WHERE id=ANY($1)', [shut.map(item => item.id)]);
  assert.equal((await named('Sheet 17'))[0].whatsapp_state, null); assert.equal(sent.length, sheetSent + 1);
  delete process.env.SHEET_LEADS_SECRET; delete process.env.META_FORM_IDS;

  // Seçilmeyen formların başvuruları alınmaz
  process.env.META_FORM_IDS = '850509851184981';
  assert.equal(await notifyMeta([70]), 200);
  assert.equal((await one("SELECT count(*)::int AS n FROM meta_lead_events WHERE leadgen_id='70'")).n, 0);
  addLead(71, { name: 'Form', phone: '+905550000071', city: 'Bursa' });
  assert.equal(await notifyMeta([71], undefined, '850509851184981'), 200);
  assert.ok(await byMeta(71));
  delete process.env.META_FORM_IDS;

  // Hatırlatmalar: saat seçmeyene ve yarın görüşmesi olana birer kez; yanıt yazana gitmez
  const { runCrmReminders } = await import('../src/crm-reminders.js');
  process.env.KAPSO_NUDGE_TEMPLATE = 'e4n_saat'; process.env.KAPSO_MEETING_TEMPLATE = 'e4n_hatirlatma';
  addLead(7, { name: 'Cem', phone: '+905550000007', city: 'Buca' }); addLead(8, { name: 'Ece', phone: '+905550000008', city: 'Mamak' });
  addLead(9, { name: 'Can', phone: '+905550000009', city: 'Kartal' });
  assert.equal(await notifyMeta([7, 8, 9]), 200);
  await pool.query("UPDATE public_visitors SET whatsapp_attempted_at=now()-interval '3 days' WHERE meta_lead_id IN ('7','8')");
  await kapso('received', { id: 'wamid.in3', from: '905550000008', type: 'text', text: { body: 'Ücret?' } });
  const tomorrow = await one("INSERT INTO intro_slots(host_id,starts_at,ends_at,meet_url) VALUES ($1,now()+interval '20 hours',now()+interval '21 hours',$2) RETURNING id", [host.id, meetUrl]);
  const soon = await byMeta(9);
  assert.equal((await call('POST', `/gorusme/${soon.booking_token}/book`, { slotId: tomorrow.id })).status, 201);
  const already = sent.length;
  await Promise.all([runCrmReminders(pool), runCrmReminders(pool)]);
  const reminders = sent.slice(already);
  assert.deepEqual(reminders.map(item => [item.template.name, item.to]).sort(), [['e4n_hatirlatma', '905550000009'], ['e4n_saat', '905550000007']]);
  assert.equal(reminders.find(item => item.template.name === 'e4n_hatirlatma').template.components[0].parameters.length, 1);
  assert.deepEqual(reminders.find(item => item.template.name === 'e4n_saat').template.components.map(item => item.type), ['button']);
  assert.equal((await byMeta(7)).whatsapp_state, 'SENT');
  assert.equal((await runCrmReminders(pool)).claimed, 0);
  // Hatırlatmanın hatası tanıtım mesajının durumunu değiştirmez
  const nudge = await one("SELECT wamid FROM crm_messages WHERE kind='NUDGE'");
  await kapso('failed', { id: nudge.wamid });
  assert.equal((await byMeta(7)).whatsapp_state, 'SENT');
  await call('POST', `/gorusme/${soon.booking_token}/cancel`);
  const { runAuditedWebJob } = await import('../src/web-job-operations.js');
  assert.equal((await runAuditedWebJob(pool, { job: 'crm-reminders', source: 'EXTERNAL' })).state, 'SUCCESS');

  // Görüşme sonrası
  assert.equal((await call('POST', mine + '/book', { slotId: page.slots[2].id })).status, 201);
  await pool.query("UPDATE intro_slots SET starts_at=now()-interval '1 hour',ends_at=now()-interval '30 minutes' WHERE id=$1", [page.slots[2].id]);
  open = (await call('GET', '/admin/intro/calendar', null, admin)).data.slots.find(slot => slot.bookingId);
  assert.equal((await call('PUT', '/admin/intro/bookings/' + open.bookingId, { state: 'completed' }, admin)).status, 200);
  assert.equal((await one('SELECT status FROM public_visitors WHERE id=$1', [winner.id])).status, 'MET');

  // Oturumlu aday aynı takvimi kullanır; randevu aday ekranı ve yönetim kuyruğunda görünür
  assert.equal((await call('POST', '/membership/intro-request', {}, member)).status < 300, true);
  const { data: { token } } = await call('POST', '/me/intro-link', {}, member);
  assert.equal((await call('POST', '/me/intro-link', {}, member)).data.token, token);
  assert.equal((await call('POST', `/gorusme/${token}/book`, { slotId: page.slots[0].id })).status, 201);
  const { readIntroRequest } = await import('../src/membership-intro-requests.js');
  const request = await readIntroRequest(pool, member.id, process.env.MEMBERSHIP_OFFER_VISITS_FROM);
  assert.equal(request.introAppointment.status, 'confirmed'); assert.equal(request.introAppointment.meetUrl, meetUrl);
  const queue = await call('GET', '/admin/membership/intro-requests', null, admin);
  assert.equal(queue.data.requests[0].introAppointment.status, 'confirmed');

  // Reddedilen aday saat seçemez, yetkisiz CRM'e giremez
  assert.equal((await call('PUT', `/admin/crm/leads/${other.id}/status`, { status: 'REJECTED' }, admin)).status, 400);
  assert.equal((await call('PUT', `/admin/crm/leads/${other.id}/status`, { status: 'REJECTED', rejectionType: 'permanent', reason: 'Deneme' }, admin)).status, 200);
  assert.equal((await call('POST', `/gorusme/${other.booking_token}/book`, { slotId: page.slots[1].id })).status, 409);
  assert.equal((await call('POST', `/admin/crm/leads/${other.id}/whatsapp`, {}, admin)).data.code, 'CLOSED');
  assert.equal((await call('GET', '/admin/crm/leads', null, member)).status, 403);
  assert.equal((await call('GET', '/admin/crm/leads')).status, 401);
  // Sayfadaki video adresine canlı güvenlik başlığı izin vermeli
  const { readFile } = await import('node:fs/promises');
  const [, videoHost] = /src="(https:\/\/[^/"]+)\/embed/.exec(await readFile(new URL('../../src/pages/IntroBookingPage.tsx', import.meta.url), 'utf8'));
  const frames = /frame-src ([^;]+)/.exec(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'))[1].split(' ');
  assert.ok(frames.includes(videoHost), videoHost);
  console.log('Intro calendar & CRM contract PASS');
} finally {
  server.closeAllConnections(); server.close(); provider.close(); await pool.end();
}
