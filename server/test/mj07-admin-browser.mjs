import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import express from 'express';
import pg from 'pg';
import { createServer } from 'vite';
import { membershipPrices } from '../../shared/membership-pricing.js';
import { installMembershipOffers } from '../src/membership-offers.js';
import { installMembershipIntroTasks } from '../src/membership-intro-tasks.js';
import { installMembershipOrientation } from '../src/membership-orientation.js';
import { installMembershipRecords } from '../src/membership-records.js';
import { localIntroAppointmentPilot } from '../src/membership-intro-pilot.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 49152 || port > 65535 || !process.argv[3]) throw new Error('Dedicated fixture and installed Playwright required.');
const { chromium } = await import(pathToFileURL(process.argv[3]).href);
const options = { host: '127.0.0.1', port, user: 'e4ntest', connectionTimeoutMillis: 3000 };
const root = new pg.Client({ ...options, database: 'postgres' });
await root.connect();
try { await root.query('CREATE DATABASE e4n_intro_local_fixture'); } finally { await root.end(); }
const pool = new pg.Pool({ ...options, database: 'e4n_intro_local_fixture' });
const id = (c, n) => c + '0000000-0000-4000-8000-' + String(n).padStart(12, '0');
const admin = id('a', 1), other = id('a', 2), member = id('b', 1), requestId = id('c', 1);
const heldMember = id('b', 2), heldRequest = id('c', 2);
const chair = id('b', 3), journeyGroup = id('d', 2);
const coordinator = id('b', 6);
const hostileId = id('d', 1);
const env = {
  NODE_ENV: 'development', E4N_LOCAL_INTRO_APPOINTMENTS: 'fixture', E4N_INTRO_FIXTURE_HOST_A: admin,
  E4N_INTRO_FIXTURE_HOST_B: other, MEMBERSHIP_OFFER_CHECKOUT: 'paused', MEMBERSHIP_OFFER_VISITS_FROM: '2026-01-01',
  MEMBERSHIP_OFFER_TERMS_VERSION: 'fixture-v1', MEMBERSHIP_OFFER_TERMS_TEXT: 'Yerel teklif koşulları.',
  MEMBERSHIP_OFFER_VALID_HOURS: '24',
};
assert.equal(localIntroAppointmentPilot({ ...env, NODE_ENV: 'production' }, pool), null);
assert.equal(localIntroAppointmentPilot(env, { options: { ...pool.options, database: 'other' } }), null);
assert.equal(localIntroAppointmentPilot(env, { options: { ...pool.options, host: 'db.example.invalid' } }), null);
Object.assign(process.env, env);

let server, vite, browser;
try {
  const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
  assert.equal((await applyVersionedSchema({ dbPool: pool })).totalVersions, 53);
  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS business_profile jsonb');
  for (const key of [admin, other, member]) await pool.query(
    "INSERT INTO users(id,role,name,email,profession,account_status) VALUES($1,$2,$3,$4,'Fixture',$5)",
    [key, key === member ? 'MEMBER' : 'ADMIN', key === member ? 'Yerel Aday' : 'Yerel Admin', key + '@example.invalid',
      key === member ? 'UNSUBSCRIBED' : 'ACTIVE']);
  await pool.query('INSERT INTO membership_intro_requests(id,user_id) VALUES($1,$2)', [requestId, member]);
  const app = express();
  app.use(express.json());
  const auth = (req,res,next) => {
    const user = { 'Bearer local-admin': admin, 'Bearer local-member': member, 'Bearer local-held': heldMember,
      'Bearer local-chair': chair, 'Bearer local-coordinator': coordinator }[req.headers.authorization];
    if (!user) return res.sendStatus(401);
    req.user = { id: user };
    next();
  };
  installMembershipOffers(app, { pool, authenticateToken: auth, membershipPrices });
  installMembershipIntroTasks(app, { pool, authenticateToken: auth });
  installMembershipOrientation(app, { pool, authenticateToken: auth });
  installMembershipRecords(app, { pool, authenticateToken: auth });
  app.get('/api/users/me', auth, (req, res) => {
    res.json({ id: req.user.id, account_status: 'UNSUBSCRIBED' });
  });
  server = app.listen(0, '127.0.0.1');
  await once(server,'listening');
  const back = 'http://127.0.0.1:' + server.address().port;
  const path = '/api/admin/membership/intro-requests';
  const post = (request, token, body) => fetch(back + path + '/' + request + '/appointment', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body),
  });
  const future = new Date(Date.now() + 48 * 60 * 60_000);
  const local = new Date(+future + 3 * 60 * 60_000).toISOString().slice(0, 10) + 'T15:30';
  const start = new Date(local + ':00+03:00').toISOString();
  const end = new Date(Date.parse(start) + 30 * 60_000).toISOString();
  const body = { start, end };
  assert.equal((await post(requestId, null, body)).status, 401);
  assert.equal((await post(requestId, 'local-member', body)).status, 403);
  assert.equal((await post(hostileId, 'local-admin', body)).status, 404);
  const baseEnv = { ...process.env };
  delete process.env.E4N_LOCAL_INTRO_APPOINTMENTS;
  const offApp = express(); offApp.use(express.json());
  installMembershipOffers(offApp, { pool, authenticateToken: auth, membershipPrices });
  const offServer = offApp.listen(0, '127.0.0.1'); await once(offServer,'listening');
  try {
    const off = 'http://127.0.0.1:' + offServer.address().port;
    const queue = await fetch(off + path + '?request=' + requestId, { headers: { Authorization: 'Bearer local-admin' } });
    assert.equal((await queue.json()).localAppointmentPilot, undefined);
    const disabledFilter = await fetch(off + path + '?appointmentStatus=SCHEDULED', { headers: { Authorization: 'Bearer local-admin' } });
    assert.equal(disabledFilter.status, 400);
    const blocked = await fetch(off + path + '/' + requestId + '/appointment', {
      method:'POST', headers:{Authorization:'Bearer local-admin','Content-Type':'application/json'},body:JSON.stringify(body),
    });
    assert.equal(blocked.status, 404);
  } finally { offServer.close(); Object.assign(process.env, baseEnv); }

  vite = await createServer({ server: { host:'127.0.0.1', port:0 }, plugins: [{
    name: 'mj07-component-fixture',
    configureServer(v) { v.middlewares.use('/__mj07', async (req, res) => {
      const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id="root"></div><script type="module" src="/server/test/mj07-browser-entry.tsx"></script>';
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(await v.transformIndexHtml('/__mj07', html));
    }); },
  }] });
  await vite.listen();
  const front = 'http://127.0.0.1:' + vite.httpServer.address().port;
  browser = await chromium.launch({channel:'msedge'});
  const page = await browser.newPage({ viewport:{width:390,height:860} });
  const errors = [];
  page.on('pageerror', x => errors.push(String(x)));
  let simulated = false;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      if (route.request().method() === 'POST' && url.pathname.endsWith('/appointment') && !simulated) {
        simulated = true;
        return route.fulfill({status:503, body:'{}'});
      }
      return route.fulfill({response:await route.fetch({url:back + url.pathname + url.search})});
    }
    return url.origin === front ? route.continue() : route.abort();
  });
  await page.addInitScript(owner => localStorage.setItem('auth-storage',JSON.stringify({
    state:{user:{id:owner,role:'ADMIN'},token:'local-admin',chapterId:null},version:0,
  })), admin);
  await page.goto(front + '/__mj07?introRequest=' + requestId);
  await page.getByRole('heading',{name:'Tanışma randevusu planla'}).waitFor();
  assert.equal(await page.getByText('Yerel Aday',{exact:true}).count(), 1);
  await page.getByLabel('Tarih ve saat (İstanbul)').fill(local);
  await page.getByRole('button',{name:'Yerelde planla'}).click();
  await page.getByRole('alert').filter({hasText:'Aynı saatle tekrar deneyin'}).waitFor();
  await page.getByRole('button',{name:'Yerelde planla'}).click();
  await page.getByRole('status').filter({hasText:'Yerelde planlandı'}).waitFor();
  const {rows} = await pool.query('SELECT * FROM membership_intro_appointments WHERE request_id=$1',[requestId]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].starts_at.toISOString(), start);
  assert.match(rows[0].provider_event_id,/^local-fixture-/);
  assert.equal(rows[0].meet_url,null);
  const getQueue = (query, token = 'local-admin') => fetch(back + path + query, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const focused = '?request=' + requestId;
  const focusedResponse = await getQueue(focused);
  assert.equal(focusedResponse.headers.get('cache-control'), 'private, no-store');
  const scheduled = (await focusedResponse.json()).requests[0].localAppointment;
  assert.deepEqual(Object.keys(scheduled).sort(), ['endsAt', 'id', 'startsAt', 'state']);
  assert.equal(scheduled.id, rows[0].id);
  assert.equal(scheduled.state, 'SCHEDULED');
  assert.equal(Date.parse(scheduled.startsAt), Date.parse(start));
  assert.equal(Date.parse(scheduled.endsAt), Date.parse(end));
  assert.equal((await (await getQueue('')).json()).requests[0].localAppointment, undefined);
  assert.equal((await getQueue(focused, 'local-member')).status, 403);
  await page.reload();
  await page.getByRole('status').filter({hasText:'Yerelde planlandı'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Yerelde planla'}).count(), 0);

  const ownOffer = (query = '', token = 'local-member') => fetch(back + '/api/membership/offer' + query, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const ownOfferResponse = await ownOffer();
  assert.equal(ownOfferResponse.status, 200);
  assert.equal(ownOfferResponse.headers.get('cache-control'), 'private, no-store');
  const candidateSlot = (await ownOfferResponse.json()).introRequest.localAppointment;
  assert.deepEqual(Object.keys(candidateSlot).sort(), ['endsAt', 'startsAt']);
  assert.equal(Date.parse(candidateSlot.startsAt), Date.parse(start));
  assert.equal(Date.parse(candidateSlot.endsAt), Date.parse(end));
  const candidatePage = await browser.newPage({ viewport: {width:390,height:860} });
  candidatePage.on('pageerror', error => errors.push(String(error)));
  let discardBookingResponse = false;
  let discardAcceptanceResponse = false;
  await candidatePage.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      const response = await route.fetch({ url: back + url.pathname + url.search });
      if (discardBookingResponse && url.pathname.endsWith('/book') && response.ok()) {
        discardBookingResponse = false;
        return route.fulfill({ status: 503, body: '{}' });
      }
      if (discardAcceptanceResponse && url.pathname.endsWith('/accept') && response.ok()) {
        discardAcceptanceResponse = false;
        return route.fulfill({ status: 503, body: '{}' });
      }
      return route.fulfill({ response });
    }
    return url.origin === front ? route.continue() : route.abort();
  });
  await candidatePage.addInitScript(owner => localStorage.setItem('auth-storage', JSON.stringify({
    state: {user:{id:owner,name:'Yerel Aday',role:'MEMBER',account_status:'UNSUBSCRIBED'},token:'local-member'},version:0,
  })), member);
  await candidatePage.goto(front + '/__mj07?candidate=1');
  await candidatePage.getByRole('heading', {name:'Tanışma randevunuz planlandı',exact:true}).waitFor();
  await candidatePage.getByText(/15:30.*16:00.*İstanbul saati/).waitFor();
  assert.equal(await candidatePage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

  await pool.query(`INSERT INTO users(id,role,name,email,profession,account_status)
    VALUES($1,'MEMBER','Bekleyen aday','held@example.invalid','Fixture','UNSUBSCRIBED')`, [heldMember]);
  await pool.query('INSERT INTO membership_intro_requests(id,user_id) VALUES($1,$2)', [heldRequest, heldMember]);
  const {rows:[held]} = await pool.query(`INSERT INTO membership_intro_appointments(request_id,host_id,created_by,starts_at,ends_at)
    VALUES($1,$2,$2,$3::timestamptz+interval '1 hour',$4::timestamptz+interval '1 hour') RETURNING id,starts_at`,
  [heldRequest, admin, start, end]);
  const spoofed = await (await ownOffer('?request=' + heldRequest)).json();
  assert.equal(Date.parse(spoofed.introRequest.localAppointment.startsAt), Date.parse(start));
  const pendingOffer = await (await ownOffer('', 'local-held')).json();
  assert.ok(pendingOffer.introRequest.requestedAt);
  assert.equal(pendingOffer.introRequest.localAppointment, undefined);
  await page.goto(front + '/__mj07?introRequest=' + heldRequest);
  await page.getByRole('status').filter({hasText:'Yerel takvim doğrulaması bekleniyor'}).waitFor();
  assert.equal(await page.getByLabel('Tarih ve saat (İstanbul)').count(), 0);
  await page.getByRole('button',{name:'Aynı saati tekrar doğrula'}).click();
  await page.getByRole('status').filter({hasText:'Yerelde planlandı'}).waitFor();
  const {rows:retained} = await pool.query('SELECT id,state,starts_at FROM membership_intro_appointments WHERE request_id=$1', [heldRequest]);
  assert.equal(retained.length, 1);
  assert.equal(retained[0].id, held.id);
  assert.equal(retained[0].state, 'SCHEDULED');
  assert.equal(retained[0].starts_at.toISOString(), held.starts_at.toISOString());
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

  await pool.query(`INSERT INTO users(id,role,name,email,profession,account_status)
    VALUES($1,'MEMBER','Yerel Başkan','chair@example.invalid','Fixture','ACTIVE')`, [chair]);
  await pool.query("INSERT INTO groups(id,name,status) VALUES($1,'Yerel Takip Grubu','ACTIVE')", [journeyGroup]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','PRESIDENT')",
    [chair, journeyGroup]);
  // Set up a completed time window before recording the visit handoff.
  await pool.query("UPDATE membership_intro_requests SET requested_at=now()-interval '2 hours' WHERE id=$1", [requestId]);
  const {rows:[historicalSlot]} = await pool.query(`UPDATE membership_intro_appointments
    SET created_at=now()-interval '90 minutes',starts_at=now()-interval '1 hour',ends_at=now()-interval '30 minutes'
    WHERE request_id=$1 RETURNING created_at,starts_at,ends_at`, [requestId]);
  const grant = await fetch(back + '/api/groups/' + journeyGroup + '/visit-rights', {
    method: 'POST', headers: { Authorization: 'Bearer local-admin', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: member + '@example.invalid', introConfirmed: true }),
  });
  assert.equal(grant.status, 200);
  assert.equal((await (await getQueue(focused)).json()).requests.length, 0);
  assert.equal((await (await ownOffer()).json()).introRequest, undefined);
  const readJourney = token => fetch(back + '/api/groups/' + journeyGroup + '/membership-journey', {
    headers: { Authorization: 'Bearer ' + token },
  });
  const adminTimeline = (await (await readJourney('local-admin')).json()).rows[0].events;
  assert.deepEqual(adminTimeline.map(event => event.kind), ['INTRO_REQUESTED', 'INTRO_APPOINTMENT_SCHEDULED', 'VISIT_RIGHT_GRANTED']);
  const recorded = adminTimeline[1];
  assert.deepEqual(Object.keys(recorded).sort(), ['at', 'kind', 'scheduledFor', 'scheduledUntil']);
  assert.equal(Date.parse(recorded.at), +historicalSlot.created_at);
  assert.equal(Date.parse(recorded.scheduledFor), +historicalSlot.starts_at);
  assert.equal(Date.parse(recorded.scheduledUntil), +historicalSlot.ends_at);
  const chairTimeline = (await (await readJourney('local-chair')).json()).rows[0].events;
  assert.deepEqual(chairTimeline.map(event => event.kind), ['INTRO_REQUESTED', 'VISIT_RIGHT_GRANTED']);
  assert.equal((await readJourney('local-member')).status, 403);

  await page.goto(front + '/__mj07?journey=' + journeyGroup);
  const journeyRow = page.getByRole('region', { name: 'Üyelik takibi', exact: true }).locator('ul > li')
    .filter({ has: page.getByText('Yerel Aday', { exact: true }) });
  await journeyRow.getByText('Kayıtlı adımlar', { exact: true }).press('Enter');
  const history = journeyRow.locator('ol').getByRole('listitem');
  await history.nth(1).getByText('Tanışma randevusu kaydedildi', { exact: true }).waitFor();
  assert.equal(await history.nth(1).locator('time').count(), 3);
  await history.nth(2).getByText('Tanışma teyit edildi ve ziyaret hakkı açıldı', { exact: true }).waitFor();

  const visitDay = local.slice(0, 10);
  const { rightId } = await grant.json();
  await candidatePage.goto(front + '/__mj07?visit=1');
  const visitBooking = candidatePage.getByRole('region', { name: 'Ziyaret hakkı', exact: true });
  const refreshVisit = visitBooking.getByRole('button', { name: 'Ziyaret bilgilerini yenile', exact: true });
  await visitBooking.getByText('Bu grup için henüz seçilebilir toplantı tarihi yok.').waitFor();
  await pool.query("UPDATE groups SET meeting_dates=$2::jsonb,meeting_time='15:30:00' WHERE id=$1",
    [journeyGroup, JSON.stringify([visitDay])]);
  await refreshVisit.click();
  const visitDate = visitBooking.getByLabel('Ziyaret tarihi', { exact: true });
  await visitDate.locator('option').filter({ hasText: '15:30' }).waitFor({ state: 'attached' });
  await visitDate.selectOption(visitDay);
  await pool.query("UPDATE groups SET meeting_time='17:00:00' WHERE id=$1", [journeyGroup]);
  const bookVisit = visitBooking.getByRole('button', { name: 'Ziyareti kaydet', exact: true });
  const conflict = candidatePage.waitForResponse(response => response.url().endsWith('/book') && response.status() === 409);
  await bookVisit.click();
  assert.equal((await (await conflict).json()).code, 'VISIT_DATE_UNAVAILABLE');
  await visitBooking.getByRole('alert').filter({ hasText: 'Seçtiğiniz tarih veya saat' }).waitFor();
  assert.equal((await pool.query('SELECT booked_visit_id FROM membership_visit_rights WHERE id=$1', [rightId])).rows[0].booked_visit_id, null);

  await refreshVisit.click();
  await visitDate.locator('option').filter({ hasText: '17:00' }).waitFor({ state: 'attached' });
  assert.equal(await visitDate.inputValue(), '');
  await visitDate.selectOption(visitDay);
  discardBookingResponse = true;
  await bookVisit.click();
  await visitBooking.getByRole('alert').filter({ hasText: 'Ziyaret sonucu doğrulanamadı' }).waitFor();
  await refreshVisit.click();
  await visitBooking.getByText('Ziyaret tarihiniz kaydedildi.', { exact: true }).waitFor();
  await visitBooking.getByText(/Ziyaret tarihi .*17:00/).waitFor();
  const { rows: visits } = await pool.query(`SELECT v.id,g.booked_visit_id FROM visitors v
    JOIN membership_visit_rights g ON g.user_id=v.inviter_id WHERE g.id=$1`, [rightId]);
  assert.equal(visits.length, 1);
  assert.equal(visits[0].id, visits[0].booked_visit_id);
  assert.equal((await pool.query(`SELECT count(*)::int AS count FROM notifications
    WHERE user_id=$1 AND title='Grubunuzda ziyaret planlandı'`, [chair])).rows[0].count, 1);
  console.log('PASS: candidate visit refresh, changed meeting time, recovery after lost response, one booking and one notification');

  const visitId = visits[0].id;
  const approvalsPath = '/api/groups/' + journeyGroup + '/membership-approvals?visit=' + visitId;
  const readApprovals = token => fetch(back + approvalsPath, {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal((await readApprovals('local-admin')).status, 403);
  const planned = (await (await readApprovals('local-chair')).json()).visits[0];
  assert.equal(planned.offer_status, null);
  assert.equal(planned.offer_expires_at, null);
  await pool.query("UPDATE visitors SET visited_at=now()-interval '1 hour' WHERE id=$1", [visitId]);

  const chairPage = await browser.newPage({ viewport: { width: 390, height: 860 } });
  chairPage.on('pageerror', error => errors.push(String(error)));
  let discardOfferResponse = true;
  let revokeChairAfterApproval = false;
  await chairPage.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      const response = await route.fetch({ url: back + url.pathname + url.search });
      if (discardOfferResponse && url.pathname.endsWith('/membership-approval') && response.ok()) {
        discardOfferResponse = false;
        return route.fulfill({ status: 503, body: '{}' });
      }
      if (revokeChairAfterApproval && url.pathname.endsWith('/approve') && response.ok()) {
        revokeChairAfterApproval = false;
        await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair]);
      }
      return route.fulfill({ response });
    }
    return url.origin === front ? route.continue() : route.abort();
  });
  await chairPage.addInitScript(owner => localStorage.setItem('auth-storage', JSON.stringify({
    state: { user: { id: owner, name: 'Yerel Başkan', role: 'MEMBER', account_status: 'ACTIVE' }, token: 'local-chair' },
    version: 0,
  })), chair);
  await chairPage.goto(front + '/__mj07?approvals=' + journeyGroup + '&visit=' + visitId);
  const approvals = chairPage.getByRole('region', { name: 'Ziyaret sonrası üyelik onayı', exact: true });
  const refreshApprovals = approvals.getByRole('button', { name: 'Ziyaretleri yenile', exact: true });
  await approvals.getByRole('button', { name: 'Ziyareti doğrula', exact: true }).click();
  const createOffer = approvals.getByRole('button', { name: 'Üye olabilir', exact: true });
  await createOffer.click();
  await approvals.getByRole('alert').filter({ hasText: 'Üye veya meslek için aktif grup kaydı bulunuyor' }).waitFor();
  assert.equal(await createOffer.count(), 0);
  await pool.query("UPDATE users SET profession='Başkan fixture' WHERE id=$1", [chair]);
  await refreshApprovals.click();
  await createOffer.click();
  await approvals.getByRole('alert').filter({ hasText: 'Listeyi yenileyerek durumu kontrol edin' }).waitFor();
  assert.equal(await createOffer.count(), 0);
  await refreshApprovals.click();
  await approvals.getByText('Teklif oluşturuldu', { exact: true }).waitFor();
  const offered = (await (await readApprovals('local-chair')).json()).visits[0];
  const { rows: offers } = await pool.query('SELECT id,expires_at FROM membership_offers WHERE visit_id=$1', [visitId]);
  assert.equal(offers.length, 1);
  assert.equal(offered.offer_status, 'OFFERED');
  assert.equal(offered.offer_expires_at, offers[0].expires_at.toISOString());
  assert.equal(await approvals.getByText(/Teklif bitişi/).locator('time').getAttribute('datetime'), offered.offer_expires_at);
  assert.equal((await pool.query(`SELECT count(*)::int AS count FROM notifications
    WHERE user_id=$1 AND title='Üyelik teklifiniz hazır'`, [member])).rows[0].count, 1);
  assert.equal(await chairPage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);

  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  await candidatePage.goto(front + '/__mj07?visit=1');
  const candidateCheckout = candidatePage.getByRole('main');
  const packages = candidateCheckout.getByRole('button', { name: 'Seç ve öde', exact: true });
  const acceptTerms = candidateCheckout.getByRole('button', { name: 'Koşulları kabul et', exact: true });
  const clock = candidateCheckout.getByText(/Teklif bitişi/).locator('time');
  await clock.waitFor();
  assert.equal(await clock.getAttribute('datetime'), offered.offer_expires_at);
  assert.equal(await packages.count(), 0);
  assert.equal(await acceptTerms.isEnabled(), false);
  await candidateCheckout.getByRole('checkbox', { name: 'Üyelik koşullarını okudum ve kabul ediyorum.' }).check();
  discardAcceptanceResponse = true;
  await acceptTerms.click();
  await candidateCheckout.getByRole('alert').filter({ hasText: 'Koşul kabulünün sonucu doğrulanamadı' }).waitFor();
  assert.equal(await packages.count(), 0);
  assert.equal(await acceptTerms.count(), 0);
  await candidateCheckout.getByRole('button', { name: 'Üyelik durumunu yenile', exact: true }).click();
  await packages.nth(2).waitFor();
  const acceptanceTime = candidateCheckout.getByText(/Koşulların kabulü/).locator('time');
  const recordedAcceptance = (await (await ownOffer()).json()).offer.accepted_at;
  assert.ok(Number.isFinite(Date.parse(recordedAcceptance)));
  assert.equal(await acceptanceTime.getAttribute('datetime'), recordedAcceptance);

  const repeatedAcceptance = await fetch(back + '/api/membership/offers/' + offers[0].id + '/accept', {
    method: 'POST',
    headers: { Authorization: 'Bearer local-member', 'Content-Type': 'application/json' },
    body: JSON.stringify({ termsVersion: 'fixture-v1' }),
  });
  assert.equal(repeatedAcceptance.status, 200);
  assert.equal((await repeatedAcceptance.json()).acceptedAt, recordedAcceptance);
  assert.equal((await pool.query(`SELECT count(*)::int AS count FROM payment_transactions
    WHERE membership_offer_id=$1`, [offers[0].id])).rows[0].count, 0);
  assert.equal(await candidatePage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await refreshApprovals.click();
  await approvals.getByText('Teklif koşulları kabul edildi', { exact: true }).waitFor();
  await pool.query("UPDATE membership_offers SET expires_at=now()-interval '1 second' WHERE id=$1", [offers[0].id]);
  await candidatePage.reload();
  await candidateCheckout.getByText(/Üyelik teklifiniz kapandı/).waitFor();
  assert.equal(await packages.count(), 0);
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'paused';
  console.log('PASS: candidate deadline and acceptance receipt, lost-response recovery, expired checkout and no payment before selection');
  await refreshApprovals.click();
  await approvals.getByText('Teklifin süresi doldu', { exact: true }).waitFor();
  assert.equal(await createOffer.count(), 0);
  await pool.query("UPDATE membership_offers SET revoked_at=now() WHERE id=$1", [offers[0].id]);
  await refreshApprovals.click();
  await approvals.getByText('Teklif geri çekildi', { exact: true }).waitFor();
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair]);
  await refreshApprovals.click();
  await approvals.getByRole('alert').filter({ hasText: 'Ziyaret kayıtları yüklenemedi' }).waitFor();
  assert.equal(await approvals.getByText('Yerel Aday', { exact: true }).count(), 0);
  assert.equal((await readApprovals('local-chair')).status, 403);
  console.log('PASS: chair offer deadline, acceptance, expiry, withdrawal, lost-response recovery and scoped access');

  await pool.query(`WITH candidates AS (
    INSERT INTO users(name,email,role,profession,account_status)
    SELECT 'Planlama aday '||n,'unplanned-'||n||'@example.invalid','MEMBER','Fixture','UNSUBSCRIBED'
    FROM generate_series(1,51) n RETURNING id
  ) INSERT INTO membership_intro_requests(user_id) SELECT id FROM candidates`);
  const queueHeldMember = id('b', 4), queueHeldRequest = id('c', 4);
  await pool.query(`INSERT INTO users(id,name,email,role,profession,account_status)
    VALUES($1,'Doğrulama bekleyen aday','queue-held@example.invalid','MEMBER','Fixture','UNSUBSCRIBED')`, [queueHeldMember]);
  await pool.query('INSERT INTO membership_intro_requests(id,user_id) VALUES($1,$2)', [queueHeldRequest, queueHeldMember]);
  await pool.query(`INSERT INTO membership_intro_appointments(request_id,host_id,created_by,starts_at,ends_at)
    VALUES($1,$2,$2,now()+interval '5 days',now()+interval '5 days 30 minutes')`, [queueHeldRequest, admin]);
  const unscheduledPath = '?appointmentStatus=UNPLANNED';
  const unscheduled = await (await getQueue(unscheduledPath)).json();
  assert.equal(unscheduled.requests.length, 50);
  assert.ok(unscheduled.requests.every(row => row.appointmentStatus === 'UNPLANNED' && row.localAppointment === undefined));
  const remaining = await (await getQueue(unscheduledPath + '&after=' + unscheduled.next)).json();
  assert.deepEqual(remaining.requests.map(row => row.appointmentStatus), ['UNPLANNED']);
  assert.equal(remaining.next, null);
  assert.equal((await getQueue('?appointmentStatus=HELD', 'local-member')).status, 403);
  assert.equal((await getQueue('?appointmentStatus=UNKNOWN')).status, 400);
  assert.equal((await getQueue('?request=' + queueHeldRequest + '&appointmentStatus=HELD')).status, 400);

  await page.goto(front + '/__mj07');
  const requestList = page.getByRole('region', {name:'Tanışma istekleri',exact:true});
  const filter = requestList.getByLabel('Randevu durumu', {exact:true});
  const requestRows = requestList.getByRole('listitem');
  await filter.selectOption('SCHEDULED');
  await requestList.getByText('Bekleyen aday', {exact:true}).waitFor();
  assert.equal(await requestRows.count(), 1);
  await filter.selectOption('UNPLANNED');
  await requestList.getByRole('button', {name:'Daha fazla istek göster',exact:true}).click();
  await requestRows.nth(50).waitFor();
  assert.equal(await requestRows.count(), 51);
  await filter.selectOption('HELD');
  await requestList.getByText('Doğrulama bekleyen aday', {exact:true}).waitFor();
  assert.equal(await requestRows.count(), 1);
  await requestList.getByRole('link', {name:'Randevu kaydını aç',exact:true}).click();
  await page.getByText('Doğrulama bekleyen aday', {exact:true}).waitFor();
  await page.getByRole('button', {name:'Aynı saati tekrar doğrula',exact:true}).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: local-only appointment, mobile candidate and admin, visit handoff history, three queue filters, 51 filtered rows, next page, focused request and authorization');

  await pool.query(`INSERT INTO users(id,role,name,email,profession,account_status,group_title)
    VALUES($1,'MEMBER','Yerel Koordinatör','coordinator@example.invalid','Koordinatör fixture','ACTIVE','ONE_TO_ONE_COORD')`, [coordinator]);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [member]);
  await pool.query(`INSERT INTO group_members(user_id,group_id,status,role)
    VALUES($1,$3,'ACTIVE','MEMBER'),($2,$3,'ACTIVE','MEMBER')`, [member, coordinator, journeyGroup]);
  const { rows: [task] } = await pool.query(`WITH activated AS (
    UPDATE membership_offers SET revoked_at=NULL,expires_at=now()+interval '1 day',activation_status='NEW_MEMBER',activated_at=now()
    WHERE id=$1 RETURNING id
  )
  INSERT INTO membership_intro_tasks(offer_id,assignee_id) SELECT id,$2 FROM activated RETURNING offer_id`,
  [offers[0].id, coordinator]);

  const coordinatorPage = await browser.newPage({ viewport: { width: 390, height: 860 } });
  coordinatorPage.on('pageerror', error => errors.push(String(error)));
  await coordinatorPage.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({ response: await route.fetch({ url: back + url.pathname + url.search }) });
    }
    return url.origin === front ? route.continue() : route.abort();
  });
  await coordinatorPage.addInitScript(owner => localStorage.setItem('auth-storage', JSON.stringify({
    state: { user: { id: owner, name: 'Yerel Koordinatör', role: 'MEMBER', account_status: 'ACTIVE' }, token: 'local-coordinator' },
    version: 0,
  })), coordinator);
  await coordinatorPage.goto(front + '/__mj07?introTasks=1&group=' + journeyGroup);
  const tasksRegion = coordinatorPage.getByRole('region', { name: 'Birebir görevleri', exact: true });
  const taskFilter = tasksRegion.getByLabel('Görev durumu', { exact: true });
  const taskLink = tasksRegion.getByRole('link', { name: 'Yerel Aday · Yerel Takip Grubu', exact: true });
  await taskFilter.focus();
  await taskFilter.selectOption('TO_PLAN');
  await taskLink.waitFor();
  assert.equal(await taskFilter.evaluate(node => node === document.activeElement), true);
  await taskLink.click();
  const memberCard = coordinatorPage.getByRole('region', { name: 'Yeni üye kartı', exact: true });
  const schedule = memberCard.getByRole('form', { name: 'İlk birebiri planla', exact: true });
  const istanbulStart = new Date(Date.now() + 39 * 60 * 60_000).toISOString().slice(0,16);
  await schedule.getByLabel('Tarih ve saat (İstanbul)', { exact: true }).fill(istanbulStart);
  await schedule.getByRole('checkbox').check();
  await schedule.getByRole('button', { name: 'Toplantıyı kaydet', exact: true }).click();
  await memberCard.getByText(/İlk birebir planlandı/).waitFor();
  await tasksRegion.getByText('Bu durumda birebir görevi yok.', { exact: true }).waitFor();
  assert.equal(await taskFilter.inputValue(), 'TO_PLAN');
  await taskFilter.selectOption('SCHEDULED');
  await taskLink.waitFor();
  await pool.query(`UPDATE one_to_ones SET meeting_date=now()-interval '1 hour'
    WHERE id=(SELECT meeting_id FROM membership_intro_tasks WHERE offer_id=$1)`, [task.offer_id]);
  const refreshTasks = tasksRegion.getByRole('button', { name: 'Görevleri yenile', exact: true });
  await refreshTasks.click();
  await tasksRegion.getByText('Bu durumda birebir görevi yok.', { exact: true }).waitFor();
  await taskFilter.selectOption('TO_RECORD');
  await tasksRegion.getByRole('listitem').getByText('Gerçekleşme kaydı bekliyor', { exact: true }).waitFor();
  const completeMeeting = memberCard.getByRole('button', { name: 'Görüşme gerçekleşti', exact: true });
  await completeMeeting.click();
  await memberCard.getByText(/Birebir puanı yeni üyeye işlendi/).waitFor();
  await taskFilter.selectOption('COMPLETED');
  await taskLink.waitFor();
  await taskFilter.selectOption('');
  await taskLink.waitFor();
  assert.equal(await taskFilter.inputValue(), '');
  assert.equal(await coordinatorPage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  const followUp = await fetch(back + '/api/membership/intro-tasks/' + task.offer_id + '/follow-ups', {
    method: 'POST',
    headers: { Authorization: 'Bearer local-coordinator', 'Content-Type': 'application/json' },
    body: JSON.stringify({ hostId: coordinator, startAt: new Date(Date.now() + 48 * 60 * 60_000).toISOString(), phoneConfirmed: true }),
  });
  assert.equal(followUp.status, 200);
  const { meetingId: followUpId } = await followUp.json();
  await taskFilter.selectOption('SCHEDULED');
  await taskLink.waitFor();
  await pool.query("UPDATE one_to_ones SET meeting_date=now()-interval '30 minutes' WHERE id=$1", [followUpId]);
  await taskFilter.selectOption('TO_RECORD');
  await tasksRegion.getByRole('listitem').getByText('Gerçekleşme kaydı bekliyor', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: mobile coordinator, four task states, kept filter, focus, first meeting completion and follow-up due state');

  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair]);
  await pool.query('UPDATE users SET phone=$2 WHERE id=$1', [coordinator, '+90 555 010 22 33']);
  await pool.query("UPDATE membership_offers SET activated_at=now()-interval '2 hours' WHERE id=$1", [task.offer_id]);
  const videoId = id('f', 1);
  await pool.query(`WITH program AS (
    INSERT INTO membership_orientation_programs(version,rules_text,minimum_birebirs,videos,published_by)
    VALUES('fixture-orientation','Sentetik giriş kuralları',1,$2,$3) RETURNING id
  )
  INSERT INTO membership_orientation_records(offer_id,program_id) SELECT $1,id FROM program`,
  [task.offer_id, JSON.stringify([{ id: videoId, title: 'Yerel giriş videosu' }]), admin]);
  const reviewPath = '/api/membership/orientation-reviews/' + task.offer_id;
  for (const token of ['local-admin', 'local-coordinator', 'local-member']) {
    assert.equal((await fetch(back + reviewPath, { headers: { Authorization: 'Bearer ' + token } })).status, 404);
  }
  await candidatePage.goto(front + '/__mj07?candidate=1');
  const badgeRegion = candidatePage.getByRole('region', { name: 'Rozetler ve başarılar', exact: true });
  const openBadges = badgeRegion.locator('summary');
  await openBadges.press('Enter');
  await badgeRegion.getByText('Henüz kayıtlı rozet yok.', { exact: true }).waitFor();
  const { rows: [earnedBadge] } = await pool.query(`INSERT INTO user_achievements(user_id,title,earned_at)
    VALUES($1,'Yerel eğitim rozeti',now()) RETURNING earned_at`, [member]);
  await pool.query(`INSERT INTO user_achievements(user_id,title)
    VALUES($1,'Başka üyenin rozeti')`, [coordinator]);
  await candidatePage.getByRole('button', { name: 'Durumu yenile', exact: true }).click();
  await badgeRegion.getByText('Yerel eğitim rozeti', { exact: true }).waitFor();
  assert.equal(await badgeRegion.locator('time').getAttribute('datetime'), earnedBadge.earned_at.toISOString());
  assert.equal(await badgeRegion.getByText('Başka üyenin rozeti', { exact: true }).count(), 0);
  await chairPage.goto(front + '/__mj07?review=' + task.offer_id);
  const orientationReview = chairPage.getByRole('region', { name: 'Yeni Üye değerlendirmesi', exact: true });
  const blockerList = orientationReview.getByRole('heading', { name: 'Onay için tamamlanması gerekenler', exact: true }).locator('..');
  await blockerList.waitFor();
  assert.deepEqual(await blockerList.getByRole('listitem').allTextContents(), [
    'İş Profilinin tamamlanması', '1 giriş videosunun izleme beyanı', 'Kural kabulü',
  ]);
  const phoneLink = orientationReview.getByRole('link', { name: /^Yerel Koordinatör için telefonla ara/ });
  assert.equal(await phoneLink.getAttribute('href'), 'tel:+905550102233');
  const approveOrientation = orientationReview.getByRole('button', { name: 'Derece I üyeliğini onayla', exact: true });
  assert.equal(await approveOrientation.isEnabled(), false);
  const memberPost = (path, input) => fetch(back + '/api/membership/orientation/' + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer local-member', 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: 'fixture-orientation', ...input }),
  });
  assert.equal((await memberPost('videos/' + videoId + '/watched', { watched: true })).status, 200);
  assert.equal((await memberPost('rules/accept', { accepted: true })).status, 200);
  await pool.query('UPDATE users SET business_profile=$2 WHERE id=$1', [member, { status: 'completed' }]);
  const refreshReview = orientationReview.getByRole('button', { name: 'Değerlendirmeyi yenile', exact: true });
  await refreshReview.click();
  const feedback = orientationReview.getByRole('checkbox');
  await feedback.check();
  assert.equal(await blockerList.count(), 0);
  assert.equal(await approveOrientation.isEnabled(), true);
  await refreshReview.click();
  await approveOrientation.waitFor();
  assert.equal(await feedback.isChecked(), false);
  assert.equal(await approveOrientation.isEnabled(), false);
  await feedback.check();
  assert.equal(await chairPage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  revokeChairAfterApproval = true;
  await approveOrientation.click();
  await chairPage.getByRole('alert').filter({ hasText: 'Onay kaydedildi. Değerlendirme kaydı yeniden yüklenemedi.' }).waitFor();
  assert.equal(await phoneLink.count(), 0);
  assert.equal(await orientationReview.count(), 0);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair]);
  await chairPage.getByRole('button', { name: 'Değerlendirmeyi yeniden yükle', exact: true }).click();
  await orientationReview.getByText(/Derece I · Member onaylandı/).waitFor();
  assert.equal(await phoneLink.count(), 0);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_orientation_approvals WHERE offer_id=$1',
    [task.offer_id])).rows[0].count, 1);
  assert.equal((await pool.query(`SELECT count(*)::int AS count FROM notifications
    WHERE user_id=$1 AND title='Derece I üyeliğiniz onaylandı'`, [member])).rows[0].count, 1);
  assert.deepEqual(errors, []);
  console.log('PASS: chair missing steps, scoped phone link, refreshed confirmation and single approval after access refresh');
  await candidatePage.goto(front + '/__mj07?candidate=1');
  const currentDegree = candidatePage.getByRole('region', { name: 'Üyelik derecesi', exact: true });
  await currentDegree.getByText('Member · Üye', { exact: true }).waitFor();
  await openBadges.press('Enter');
  await badgeRegion.getByText('Yerel eğitim rozeti', { exact: true }).waitFor();
  await candidatePage.goto(front + '/__mj07?profile=' + member);
  await openBadges.press('Enter');
  await badgeRegion.getByText('Yerel eğitim rozeti', { exact: true }).waitFor();
  assert.equal(await badgeRegion.locator('time').getAttribute('datetime'), earnedBadge.earned_at.toISOString());
  assert.equal(await candidatePage.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  console.log('PASS: member badges on New Member home, Degree I home and own profile card');

  await pool.query(`INSERT INTO users(name,email,role,profession,account_status,subscription_plan)
    SELECT CASE WHEN n=102 THEN 'IŞIK Sözleşme' ELSE 'Arşiv hesabı '||lpad(n::text,5,'0') END,
      'directory-'||n||'@example.invalid','MEMBER','Fixture','ACTIVE',CASE WHEN n<=102 THEN '4_MONTHS' END
    FROM generate_series(1,5001) n`);
  await page.goto(front + '/__mj07?accountDirectory=1');
  const directory = page.getByRole('region', { name: 'Hesap kayıtları', exact: true });
  const scopeFilter = directory.getByLabel('Üyelik kaydı türü', { exact: true });
  const accountSearch = directory.getByRole('textbox', { name: 'Hesap ara', exact: true });
  await accountSearch.fill('directory-');
  await directory.getByRole('button', { name: 'Ara', exact: true }).click();
  await scopeFilter.selectOption('HISTORY');
  await directory.getByText(/^102 eşleşen hesap/).waitFor();
  const nextAccounts = directory.getByRole('button', { name: 'Sonraki hesap sayfası', exact: true });
  await nextAccounts.click();
  const archivedAccount = directory.getByRole('button', { name: 'Hesap kayıtlarını göster: IŞIK Sözleşme', exact: true });
  await archivedAccount.waitFor();
  await directory.getByRole('button', { name: 'Önceki hesap sayfası', exact: true }).click();
  await directory.getByRole('button', { name: 'Hesap kayıtlarını göster: Arşiv hesabı 00001', exact: true }).waitFor();
  assert.equal(await archivedAccount.count(), 0);
  await accountSearch.fill('ışık');
  await directory.getByRole('button', { name: 'Ara', exact: true }).click();
  await directory.getByText(/^1 eşleşen hesap/).waitFor();
  await archivedAccount.click();
  await page.getByRole('heading', { name: 'Kayıtlı Hesap ve Üyelik', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Kayıtları Yenile', exact: true }).click();
  await archivedAccount.waitFor();
  assert.equal(await scopeFilter.inputValue(), 'HISTORY');
  assert.equal(await accountSearch.inputValue(), 'ışık');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
  console.log('PASS: mobile account directory, 5001 additional users, historical filter, paging, Turkish search and read-only detail');
} finally {
  await browser?.close();
  await vite?.close();
  server?.close();
  await pool.end();
}
