import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import express from 'express';
import pg from 'pg';
import { scheduleIntroAppointment } from '../src/membership-intro-scheduling.js';
import { deliverIntroAppointmentEmail } from '../src/membership-intro-email.js';
import { installMembershipOffers } from '../src/membership-offers.js';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 49152 || port > 65535) throw new Error('Pass an isolated local fixture server port.');
const database = process.argv[3] ?? 'postgres';
assert.match(database, /^(postgres|e4n_intro_schedule_\w+)$/);
const pool = new pg.Pool({ host: '127.0.0.1', port, database, user: 'e4ntest', connectionTimeoutMillis: 3000 });
const id = (prefix, i) => prefix + '0000000-0000-4000-8000-' + String(i).padStart(12, '0');
const admin = id('a', 1), secondAdmin = id('a', 2);
const member = i => id('b', i);
const req = i => id('c', i);
const calls = [];
const reads = [];
let failOnce = false;
let meetRead = 'pending';
let apiServer;
let preview;
let browser;
const calendar = {
  async freeHosts({ hostCalendars }) { return Object.keys(hostCalendars); },
  async create({ appointmentId }) {
    calls.push(appointmentId);
    if (failOnce) { failOnce = false; throw new Error('Synthetic provider timeout'); }
    return { eventId: 'mock-' + appointmentId, meetUrl: null };
  },
  async read(appointmentId, slot) {
    reads.push({ appointmentId, ...slot });
    if (meetRead === 'unavailable') throw new Error('Synthetic calendar read failure');
    return {
      eventId: meetRead === 'other' ? 'mock-other' : 'mock-' + appointmentId,
      meetUrl: meetRead === 'pending' ? null : meetRead === 'invalid'
        ? 'https://other.example.invalid/conference' : 'https://meet.google.com/abc-defg-hij',
    };
  },
};
const deps = { pool, calendar, hostCalendars: { [admin]: 'a@example.test', [secondAdmin]: 'b@example.test' },
  cutover: '2026-01-01', now: Date.parse('2026-12-03'), pick: () => 0 };
const book = (i, start = '2026-12-05T12:00+03:00', end = '2026-12-05T12:30+03:00', actorId = admin) =>
  scheduleIntroAppointment(deps, { actorId, requestId: req(i), start, end });

try {
  assert.equal((await pool.query("SELECT to_regclass('public.users') is null AS fresh")).rows[0].fresh, true, 'Do not use a preexisting database');
  await pool.query(`CREATE TABLE users (
    id uuid PRIMARY KEY, role text NOT NULL, account_status text DEFAULT 'ACTIVE', email text, name text, phone text,
    created_at timestamptz DEFAULT '2026-12-01');
    CREATE TABLE groups(id uuid PRIMARY KEY, status text);
    CREATE TABLE public_visitors(id uuid PRIMARY KEY,email text);
    CREATE TABLE intro_hosts(id uuid PRIMARY KEY,name text);
    CREATE TABLE intro_slots(id uuid PRIMARY KEY,host_id uuid,starts_at timestamptz,ends_at timestamptz,meet_url text);
    CREATE TABLE intro_bookings(id uuid PRIMARY KEY,slot_id uuid,visitor_id uuid,state text,created_at timestamptz DEFAULT now());
    CREATE TABLE group_members(user_id uuid, group_id uuid, status text, role text);
    CREATE TABLE membership_visit_rights(user_id uuid);
    CREATE TABLE membership_intro_requests(id uuid PRIMARY KEY, user_id uuid REFERENCES users(id), requested_at timestamptz DEFAULT now());
    CREATE TABLE notifications(user_id uuid,type text,title text,message text,action_url text);`);
  await pool.query(readFileSync(new URL('../migrations/0050_membership_intro_appointments.sql', import.meta.url), 'utf8'));
  for (const host of [admin, secondAdmin]) await pool.query("INSERT INTO users(id,role) VALUES($1,'ADMIN')", [host]);
  for (let i = 1; i <= 5; i++) {
    await pool.query("INSERT INTO users(id,role,email) VALUES($1,'MEMBER',$2)", [member(i), 'candidate-' + i + '@example.invalid']);
    await pool.query('INSERT INTO membership_intro_requests(id,user_id) VALUES($1,$2)', [req(i), member(i)]);
  }
  const [first, second] = await Promise.all([book(1), book(2)]);
  assert.deepEqual(new Set([first.hostId, second.hostId]), new Set([admin, secondAdmin]));
  assert.equal(first.state, 'SCHEDULED');
  await assert.rejects(book(3), { code: 'INTRO_APPOINTMENT_SLOT_UNAVAILABLE' });
  assert.equal((await book(1)).id, first.id);
  assert.equal(calls.length, 2);
  assert.equal((await book(1)).meetUrl, null);
  assert.equal(await deliverIntroAppointmentEmail(pool, first.id, () => assert.fail('Meet is not ready')), 'PENDING');
  meetRead = 'unavailable';
  assert.equal((await book(1)).meetUrl, null);
  meetRead = 'other';
  assert.equal((await book(1)).meetUrl, null);
  meetRead = 'invalid';
  assert.equal((await book(1)).meetUrl, null);
  meetRead = 'ready';
  const ready = await Promise.all([book(1), book(1)]);
  assert.ok(ready.every(row => row.id === first.id && row.meetUrl === 'https://meet.google.com/abc-defg-hij'));
  const {rows: [stored]} = await pool.query('SELECT provider_event_id,meet_url,starts_at,ends_at FROM membership_intro_appointments WHERE id=$1', [first.id]);
  assert.deepEqual(stored, { provider_event_id: 'mock-' + first.id, meet_url: ready[0].meetUrl,
    starts_at: new Date(first.startsAt), ends_at: new Date(first.endsAt) });
  const completedReads = reads.length;
  assert.equal((await book(1)).meetUrl, stored.meet_url);
  assert.equal(reads.length, completedReads);
  assert.ok(reads.every(entry => entry.appointmentId === first.id && entry.start === first.startsAt && entry.end === first.endsAt));
  assert.equal(calls.length, 2);
  await assert.rejects(book(1, '2026-12-05T13:00+03:00', '2026-12-05T13:30+03:00'), { code: 'INTRO_APPOINTMENT_ALREADY_OPEN' });
  await assert.rejects(book(3, undefined, undefined, member(3)), { code: 'INTRO_APPOINTMENT_FORBIDDEN' });
  await pool.query('INSERT INTO membership_visit_rights(user_id) VALUES($1)', [member(5)]);
  await assert.rejects(book(5), { code: 'INTRO_APPOINTMENT_REQUEST_CLOSED' });

  failOnce = true;
  const retryArgs = [4, '2026-12-05T12:30+03:00', '2026-12-05T13:00+03:00'];
  await assert.rejects(book(...retryArgs), /Synthetic provider timeout/);
  const hold = (await pool.query('SELECT id,state FROM membership_intro_appointments WHERE request_id=$1', [req(4)])).rows[0];
  assert.equal(hold.state, 'HELD');
  assert.equal((await book(...retryArgs)).id, hold.id);
  assert.equal(calls.at(-1), calls.at(-2));
  console.log('PASS: parallel hosts, exact retry, provider timeout recovery, delayed Meet link, same-event reads and concurrent link persistence');

  const mail = [];
  const send = async (...args) => {
    mail.push(args);
    return { success: true };
  };
  const attempts = await Promise.all([
    deliverIntroAppointmentEmail(pool, first.id, send),
    deliverIntroAppointmentEmail(pool, first.id, send),
  ]);
  assert.ok(attempts.includes('SENT'));
  assert.equal((await deliverIntroAppointmentEmail(pool, first.id, send)), 'SENT');
  assert.equal(mail.length, 1);
  assert.equal(mail[0][0], 'candidate-1@example.invalid');
  assert.match(mail[0][2], /12:00.*12:30/);
  assert.match(mail[0][2], /https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.equal(mail[0][4].messageId, '<e4n-intro-' + first.id + '@event4network.com>');

  await book(2);
  assert.equal(await deliverIntroAppointmentEmail(pool, second.id, async () => ({ success: false, retryable: true })), 'RETRY');
  assert.equal(await deliverIntroAppointmentEmail(pool, second.id, send), 'SENT');
  const confirmed = await book(...retryArgs);
  assert.equal(await deliverIntroAppointmentEmail(pool, confirmed.id, async () => { throw Error('delivery unconfirmed'); }), 'UNKNOWN');
  assert.equal(await deliverIntroAppointmentEmail(pool, confirmed.id, () => assert.fail('Unknown delivery resent')), 'UNKNOWN');
  console.log('PASS: wait for Meet, one email under parallel retries, Istanbul time, retry on known failure, preserve uncertain delivery');

  const groupId = id('d', 1), chair = member(7), otherChair = member(8);
  for (const number of [6, 7, 8]) {
    await pool.query("INSERT INTO users(id,role,email,name) VALUES($1,'MEMBER',$2,$3)",
      [member(number), 'candidate-' + number + '@example.invalid', 'Fixture member ' + number]);
  }
  await pool.query("INSERT INTO groups(id,status) VALUES($1,'ACTIVE'),($2,'ACTIVE')", [groupId, id('d', 2)]);
  await pool.query("INSERT INTO group_members VALUES($1,$2,'ACTIVE','PRESIDENT'),($3,$4,'ACTIVE','PRESIDENT')",
    [chair, groupId, otherChair, id('d', 2)]);
  await pool.query('INSERT INTO membership_intro_requests(id,user_id) VALUES($1,$2)', [req(6), member(6)]);
  Object.assign(process.env, {
    MEMBERSHIP_OFFER_CHECKOUT: 'true', MEMBERSHIP_OFFER_VISITS_FROM: '2026-01-01',
    E4N_INTRO_APPOINTMENTS: 'google', E4N_INTRO_GOOGLE_CALENDAR_ID: 'fixture@group.calendar.google.com',
    E4N_INTRO_GOOGLE_CLIENT_ID: 'fixture', E4N_INTRO_GOOGLE_CLIENT_SECRET: 'fixture', E4N_INTRO_GOOGLE_REFRESH_TOKEN: 'fixture',
    E4N_INTRO_GOOGLE_HOST_CALENDARS: JSON.stringify({
      [admin]: 'admin@example.invalid', [chair]: 'chair@example.invalid', [otherChair]: 'other@example.invalid',
    }),
  });
  const actualFetch = globalThis.fetch;
  const events = new Map();
  let cancelledEvents = 0;
  let meetingReady = false;
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    if (target.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'fixture', expires_in: 3600 });
    assert.equal(target.hostname, 'www.googleapis.com');
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    if (target.pathname.endsWith('/freeBusy')) {
      const { items } = JSON.parse(options.body);
      return Response.json({ calendars: Object.fromEntries(items.map(({ id: calendar }) => [calendar, { busy: [] }])) });
    }
    if (options.method === 'POST') {
      const event = JSON.parse(options.body);
      assert.equal(events.has(event.id), false);
      events.set(event.id, event);
      return Response.json(event);
    }
    const eventId = target.pathname.split('/').pop();
    if (options.method === 'DELETE') {
      assert.equal(events.delete(eventId), true);
      cancelledEvents += 1;
      return new Response(null, { status: 204 });
    }
    if (target.pathname.endsWith('/events')) return Response.json({ kind: 'calendar#events' });
    const event = events.get(eventId);
    if (!event) return Response.json({}, { status: 404 });
    return Response.json({ ...event, hangoutLink: meetingReady ? 'https://meet.google.com/abc-defg-hij' : undefined });
  };
  const api = express();
  api.use(express.json());
  api.get('/api/users/me', (request, response) => response.json({
    id: request.headers['x-fixture-actor'], role: 'PRESIDENT', name: 'Fixture chair',
  }));
  api.get('/api/membership/offer', (request, response, next) =>
    request.query.view === 'activity-access' ? response.json({ mode: 'offer', allowed: true }) : next());
  installMembershipOffers(api, { pool, authenticateToken: (request, response, next) => {
    request.user = { id: request.headers['x-fixture-actor'] };
    next();
  }, sendEmail: send });
  apiServer = await new Promise(resolve => {
    const server = api.listen(0, '127.0.0.1', () => resolve(server));
  });
  const request = async (path, actor, body) => actualFetch('http://127.0.0.1:' + apiServer.address().port + '/api' + path, {
    headers: { 'Content-Type': 'application/json', 'x-fixture-actor': actor },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
  const adminPath = '/admin/membership/intro-requests';
  const chairPath = '/membership/intro-requests';
  const focused = '?request=' + req(6);
  assert.equal((await request(adminPath + '/' + req(6) + '/assign-group', admin, { groupId })).status, 200);
  assert.equal((await request(chairPath + focused + '&groupId=' + groupId, otherChair)).status, 403);
  const assigned = await (await request(chairPath + focused + '&groupId=' + groupId, chair)).json();
  assert.equal(assigned.googleAppointments, true);
  assert.equal(assigned.requests[0].appointmentGroupId, groupId);
  const start = Date.now() + 14 * 86400000;
  const booking = { groupId, start: new Date(start).toISOString(), end: new Date(start + 1800000).toISOString() };
  const bookPath = chairPath + '/' + req(6) + '/appointment';
  assert.equal((await request(bookPath, otherChair, booking)).status, 403);
  const { id: appointmentId, emailDelivery } = await (await request(bookPath, chair, booking)).json();
  assert.ok(appointmentId);
  assert.equal(emailDelivery, 'PENDING');
  const beforeInvite = mail.length;
  meetingReady = true;
  assert.equal((await (await request(bookPath, chair, booking)).json()).emailDelivery, 'SENT');
  assert.equal(events.size, 1);
  assert.equal(mail.length, beforeInvite + 1);
  const scheduled = await (await request(adminPath + focused, admin)).json();
  assert.equal(scheduled.requests[0].localAppointment.creatorName, 'Fixture member 7');
  assert.equal(scheduled.requests[0].localAppointment.hostName, 'Fixture member 7');
  const cancelPath = chairPath + '/' + req(6) + '/cancel-appointment';
  const cancellation = { groupId, appointmentId };
  assert.equal((await (await request(cancelPath, chair, cancellation)).json()).emailDelivery, 'SENT');
  assert.equal((await (await request(cancelPath, chair, cancellation)).json()).emailDelivery, 'SENT');
  assert.equal(cancelledEvents, 1);
  assert.equal(mail.length, beforeInvite + 2);
  assert.match(mail.at(-1)[1], /iptal edildi/);
  const cancelled = await (await request(adminPath + focused, admin)).json();
  assert.equal(cancelled.requests[0].localAppointment, null);
  assert.equal(cancelled.requests[0].lastCancellation.emailDelivery, 'SENT');
  const newBooking = await (await request(bookPath, chair, { ...booking,
    start: new Date(start + 86400000).toISOString(), end: new Date(start + 88200000).toISOString(),
  })).json();
  assert.ok(newBooking.id && newBooking.id !== appointmentId);
  console.log('PASS: admin assignment, matching chair scope, delayed Meet, one candidate email, verified cancellation and a replacement appointment');

  if (process.argv[4]) {
    const { chromium } = await import(pathToFileURL(process.argv[4]).href);
    const listener = createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const previewPort = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    preview = spawn(process.execPath, ['scripts/seo-preview.mjs'], {
      env: { ...process.env, PORT: String(previewPort) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    await Promise.race([
      once(preview.stdout, 'data'),
      once(preview, 'exit').then(() => { throw Error('Browser fixture could not start the built app.'); }),
    ]);
    const front = 'http://127.0.0.1:' + previewPort;
    const back = 'http://127.0.0.1:' + apiServer.address().port;
    browser = await chromium.launch({ channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(owner => localStorage.setItem('auth-storage', JSON.stringify({
      state: { user: { id: owner, role: 'PRESIDENT' }, token: 'fixture', chapterId: null }, version: 0,
    })), chair);
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) return route.fulfill({ response: await route.fetch({
        url: back + url.pathname + url.search, headers: { ...route.request().headers(), 'x-fixture-actor': chair },
      }) });
      return url.origin === front ? route.continue() : route.abort();
    });
    page.setDefaultTimeout(60_000);
    await page.goto(front + '/group-management?tab=membership-intro-requests&group=' + groupId + '&introRequest=' + req(6),
      { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Aynı saati tekrar doğrula' }).click();
    await page.getByText('Katılım bağlantısı adaya e-postayla gönderildi.').waitFor();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Randevuyu iptal et' }).click();
    await page.getByText('İptal bilgisi adaya e-postayla gönderildi.').waitFor();
    const nextLocal = new Date(start + 2 * 86400000 + 3 * 3600000).toISOString().slice(0, 16);
    await page.getByLabel('Tarih ve saat (İstanbul)').fill(nextLocal);
    await page.getByRole('button', { name: 'Yeni tarihi planla' }).click();
    await page.getByRole('button', { name: 'Aynı saati tekrar doğrula' }).click();
    await page.getByText('Katılım bağlantısı adaya e-postayla gönderildi.').waitFor();
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    console.log('PASS: mobile chair follows delayed Meet email, confirms cancellation and sets a replacement date');
  }
} finally {
  await browser?.close();
  preview?.kill();
  if (apiServer) await new Promise(resolve => apiServer.close(resolve));
  await pool.end();
}
