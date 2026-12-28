import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { membershipPrices } from '../../shared/membership-pricing.js';

const { DB_HOST, DB_PORT, DB_USER, DB_NAME, DATABASE_URL, POSTGRES_URL } = process.env;
assert.equal(DB_HOST, '127.0.0.1');
assert.ok(Number(DB_PORT) > 0 && DB_USER === 'e4n_test' && /^e4n_offer_contract\w*$/.test(DB_NAME));
assert.ok(!DATABASE_URL && !POSTGRES_URL, 'Use only the isolated loopback database');
const headlessVideoTitle = process.env.E4N_HEADLESS_ORIENTATION_FIXTURE_TITLE;
const switchCourseId = process.env.E4N_HEADLESS_TEST_SWITCH_COURSE_ID;
if (headlessVideoTitle) {
  assert.equal(process.env.HEADLESS_LMS_API_ORIGIN, 'http://127.0.0.1:4800');
  assert.equal(process.env.HEADLESS_LMS_ENABLED, 'true');
} else {
  process.env.HEADLESS_LMS_ENABLED = 'false';
}
nodemailer.createTransport = () => ({
  sendMail: async ({ to }) => {
    assert.match(to, /@example\.invalid$/);
    return { messageId: 'local-fixture-only' };
  },
});
Object.assign(process.env, {
  NODE_ENV: 'test',
  VERCEL: '1',
  JWT_SECRET: 'membership_offer_contract_fixture_only',
  SIPAY_APP_ID: 'fixture-app',
  SIPAY_APP_SECRET: 'fixture-secret',
  SIPAY_MERCHANT_KEY: 'fixture-merchant',
  MEMBERSHIP_OFFER_CHECKOUT: 'true',
  MEMBERSHIP_OFFER_TERMS_VERSION: 'fixture-v1',
  MEMBERSHIP_OFFER_TERMS_TEXT: 'Yerel test üyelik koşulları.',
  MEMBERSHIP_OFFER_VALID_HOURS: '24',
  MEMBERSHIP_OFFER_VISITS_FROM: new Date(Date.now() - 3600000).toISOString(),
});

const gatewayPayments = new Map();
const gateway = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (req.url === '/api/paySmart3D') {
    gatewayPayments.set(body.invoice_id, {
      invoice_id: body.invoice_id,
      transaction_amount: body.total,
      transaction_type: 'Auth',
      status_code: 69,
      transaction_status: 'Pending',
    });
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<form>Local test gateway</form>');
    return;
  }
  res.setHeader('Content-Type', 'application/json');
  const result = req.url === '/api/token'
    ? { status_code: 100, data: { token: 'test-provider-token' } }
    : gatewayPayments.get(body.invoice_id);
  res.end(JSON.stringify(result ?? { invoice_id: body.invoice_id, transaction_status: 'Unknown' }));
});

const { default: pool } = await import('../src/config/db.js');
let apiServer;
try {
  const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
  assert.equal((await applyVersionedSchema()).totalVersions, 55);
  assert.deepEqual((await pool.query(`SELECT relrowsecurity,
    has_table_privilege('authenticated',oid,'INSERT') AS writable,
    has_table_privilege('anon',oid,'SELECT') AS readable
    FROM pg_class WHERE oid='membership_headless_lms_course_revisions'::regclass`)).rows[0],
  { relrowsecurity: true, writable: false, readable: false });
  assert.deepEqual((await pool.query(`SELECT relrowsecurity,
    has_table_privilege('authenticated',oid,'INSERT') AS writable,
    has_table_privilege('anon',oid,'SELECT') AS readable
    FROM pg_class WHERE oid='membership_headless_lms_lesson_documents'::regclass`)).rows[0],
  { relrowsecurity: true, writable: false, readable: false });
  assert.equal((await pool.query(`SELECT
    has_table_privilege('authenticated','membership_headless_lms_ceu_grants','INSERT') AS writable`)).rows[0].writable, false);
  assert.deepEqual((await pool.query(`SELECT
    has_table_privilege('authenticated','membership_headless_lms_exams','SELECT') AS exam_readable,
    has_table_privilege('anon','membership_headless_lms_exam_attempts','INSERT') AS attempt_writable`)).rows[0],
  { exam_readable: false, attempt_writable: false });
  assert.deepEqual((await applyVersionedSchema()).applied, []);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_orientation_approvals','INSERT') AS mutable")).rows[0].mutable, false);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_headless_lms_course','UPDATE') AS mutable")).rows[0].mutable, false);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_headless_lms_assignments','SELECT') AS exposed")).rows[0].exposed, false);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_headless_lms_lesson_completions','INSERT') AS exposed")).rows[0].exposed, false);
  assert.deepEqual((await pool.query(`SELECT has_table_privilege('authenticated','membership_headless_lms_course_resume','INSERT') AS writable,
    has_table_privilege('anon','membership_headless_lms_course_resume','SELECT') AS readable`)).rows[0], { writable: false, readable: false });
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_intro_followups','SELECT') AS visible")).rows[0].visible, false);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_intro_requests','SELECT') AS visible")).rows[0].visible, false);
  assert.equal((await pool.query(`SELECT has_table_privilege('anon','membership_offers','SELECT') AS exposed,
    has_table_privilege('authenticated','membership_visit_checks','INSERT') AS mutable`)).rows[0].exposed, false);
  assert.equal((await pool.query("SELECT has_table_privilege('authenticated','membership_visit_checks','INSERT') AS mutable")).rows[0].mutable, false);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  process.env.SIPAY_API_URL = 'http://127.0.0.1:' + gateway.address().port;
  const { default: app } = await import('../src/index.js');
  apiServer = app.listen(0, '127.0.0.1');
  await once(apiServer, 'listening');
  const roles = new Map();
  const call = (method, path, userId, body) => fetch('http://127.0.0.1:' + apiServer.address().port + '/api' + path, {
    method,
    headers: {
      ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(userId ? { Authorization: 'Bearer ' + jwt.sign({ id: userId, role: roles.get(userId) ?? 'MEMBER' }, process.env.JWT_SECRET) } : {}),
    },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const group = randomUUID();
  const otherGroup = randomUUID();
  const days = (await pool.query(`SELECT
    ((now() AT TIME ZONE 'Europe/Istanbul')::date + 1)::text AS own_date,
    ((now() AT TIME ZONE 'Europe/Istanbul')::date + 2)::text AS other_date`)).rows[0];
  await pool.query(`INSERT INTO groups(id,name,status,meeting_time,meeting_dates)
    VALUES($1,'Pilot group','ACTIVE','18:00',$3::jsonb),($2,'Second group','ACTIVE','18:00',$4::jsonb)`,
  [group, otherGroup, JSON.stringify([days.own_date]), JSON.stringify([days.other_date])]);
  const createUser = async (name, profession, memo = {}) => {
    const id = randomUUID();
    const email = id + '@example.invalid';
    await pool.query(`INSERT INTO users(id,name,email,profession,account_status,role,group_title)
      VALUES($1,$2,$3,$4,$5,$6,$7)`, [id, name, email, profession, memo.status ?? 'PENDING', memo.role ?? 'MEMBER', memo.title ?? null]);
    roles.set(id, memo.role ?? 'MEMBER');
    return { id, email };
  };
  const chair = await createUser('Group president', 'President field', { status: 'ACTIVE' });
  const outsider = await createUser('Other group president', 'Outside field', { status: 'ACTIVE' });
  const admin = await createUser('Administrator', 'Admin field', { status: 'ACTIVE', role: 'ADMIN' });
  const coordinator = await createUser('Coordinator', 'Coordinator field', { status: 'ACTIVE' });
  const coordinatorBackup = await createUser('Coordinator candidate', 'Coordinator candidate field', { status: 'ACTIVE' });
  const first = await createUser('First member', 'First profession');
  const second = await createUser('Second member', 'Second profession');
  const third = await createUser('Competing member', 'Second profession');
  await pool.query(`INSERT INTO group_members(user_id,group_id,status,role)
    VALUES($1,$4,'ACTIVE','PRESIDENT'),($2,$5,'ACTIVE','PRESIDENT'),($3,$4,'ACTIVE','MEMBER'),($6,$4,'ACTIVE','MEMBER')`,
  [chair.id, outsider.id, coordinator.id, group, otherGroup, coordinatorBackup.id]);
  const previous = await createUser('Previous membership record', 'Previous field');
  await pool.query("UPDATE users SET account_status='ACTIVE',subscription_plan='4_MONTHS',subscription_end_date=now()+interval '1 month' WHERE id=$1", [previous.id]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','MEMBER')", [previous.id, otherGroup]);
  await pool.query(`INSERT INTO membership_visit_rights(user_id,group_id,granted_at)
    VALUES($1,$2,now()-interval '2 days')`, [previous.id, group]);
  const historical = randomUUID();
  await pool.query(`INSERT INTO visitors(id,inviter_id,name,email,group_id,status,visited_at,created_at)
    VALUES($1,$2,'Historical visitor',$3,$4,'PENDING',now()-interval '2 days',now()-interval '2 days')`,
  [historical, first.id, first.email, group]);
  const action = (id, visitId, name) => call('POST', '/groups/' + group + '/visitors/' + visitId + '/' + name, id, {});
  const approve = (id, visitId) => action(id, visitId, 'membership-approval');
  const verify = (id, visitId) => action(id, visitId, 'verify-membership-visit');
  const accept = (id, offer, version = 'fixture-v1') => call('POST', '/membership/offers/' + offer + '/accept', id, { termsVersion: version });
  const amount = membershipPrices['4_MONTHS'];
  const pay = (id, offer, requestKey = randomUUID()) => call('POST', '/payment/pay', id, {
    requestKey, cardNumber: '1111111111111111', cardHolderName: 'Synthetic Card', expiryMonth: '12',
    expiryYear: '2032', cvv: '111', total: amount,
    action: { type: 'membership', data: { plan: '4_MONTHS', ...(offer && { offer_id: offer }) } },
  });
  const expectStatus = async (promise, expected) => {
    const response = await promise;
    const body = response.headers.get('content-type')?.includes('application/json')
      ? await response.json() : await response.text();
    assert.equal(response.status, expected, JSON.stringify(body));
    return body;
  };
  const signupFields = {
    name: 'Registration contract candidate', email: 'registration-contract@example.invalid', password: '  LocalCandidateTest42  ',
    phone: '05000000000', city: 'İstanbul', profession: 'Fixture registration field', company: 'Registration fixture',
    taxNumber: '0000000431', taxOffice: 'Fixture tax office', billingAddress: 'Fixture company address',
    kvkkConsent: true, explicitConsent: true,
  };
  const newCandidate = await expectStatus(call('POST', '/auth/register', null, signupFields), 201);
  assert.equal(newCandidate.account_status, 'UNSUBSCRIBED');
  assert.equal(newCandidate.nextStep, 'INTRO_REQUEST');
  const signedInCandidate = await expectStatus(call('POST', '/auth/login', null,
    { email: signupFields.email, password: signupFields.password }), 200);
  assert.equal(signedInCandidate.user.id, newCandidate.id);
  assert.equal(signedInCandidate.chapterId, null);
  assert.deepEqual((await expectStatus(call('GET', '/membership/offer', newCandidate.id), 200)).introRequest, { requestedAt: null });
  const journey = (actor, targetGroup = group, after = '') => call('GET', '/groups/' + targetGroup + '/membership-journey' + after, actor.id);
  const personalGroups = actor => call('GET', '/me/web-groups', actor.id);
  const groupRecords = (actor, targetGroup, section) => call('GET', '/groups/' + targetGroup + '/' + section, actor.id);
  const appointCoordinator = (actor, candidate, expectedUserId = null) =>
    call('PUT', '/admin/groups/' + group + '/one-to-one-coordinator', actor.id, { userId: candidate.id, expectedUserId });
  const introPanel = (actor, groupId = group) => call('GET', '/membership/intro-tasks?groupId=' + groupId, actor.id);
  assert.equal((await expectStatus(introPanel(coordinator), 200)).canCoordinate, false);
  await expectStatus(appointCoordinator(chair, coordinator), 403);
  await expectStatus(appointCoordinator(admin, outsider), 400);
  await expectStatus(appointCoordinator(admin, chair), 409);
  const coordinatorAssignments = await Promise.all(Array.from({ length: 2 }, () => expectStatus(appointCoordinator(admin, coordinator), 200)));
  assert.ok(coordinatorAssignments.every(result => result.userId === coordinator.id && result.groupId === group));
  const emptyCoordinatorPanel = await expectStatus(introPanel(coordinator), 200);
  assert.equal(emptyCoordinatorPanel.canCoordinate, true);
  assert.deepEqual(emptyCoordinatorPanel.tasks, []);
  assert.equal((await expectStatus(introPanel(coordinator, otherGroup), 200)).canCoordinate, false);
  await expectStatus(appointCoordinator(admin, coordinatorBackup), 409);
  assert.equal((await expectStatus(introPanel(coordinator), 200)).canCoordinate, true);
  await expectStatus(appointCoordinator(admin, coordinatorBackup, coordinator.id), 200);
  assert.equal((await expectStatus(introPanel(coordinator), 200)).canCoordinate, false);
  assert.equal((await expectStatus(introPanel(coordinatorBackup), 200)).canCoordinate, true);
  await expectStatus(appointCoordinator(admin, coordinator, coordinatorBackup.id), 200);
  const checkStage = async (actor, name, stage) => {
    const row = (await expectStatus(journey(actor), 200)).rows.find(entry => entry.name === name);
    assert.equal(row?.status, stage);
    return row;
  };
  const emptyJourney = await expectStatus(journey(chair), 200);
  const zeroFunnel = { granted: 0, booked: 0, visited: 0, offered: 0, accepted: 0, paid: 0, activated: 0, approved: 0 };
  assert.deepEqual(emptyJourney, {
    enabled: true, rows: [], next: null,
    funnel: { startsAt: process.env.MEMBERSHIP_OFFER_VISITS_FROM, totals: zeroFunnel },
  });
  await expectStatus(journey(outsider), 403);
  await expectStatus(journey(coordinator), 403);
  await expectStatus(journey(first), 403);
  await expectStatus(journey(chair, otherGroup), 403);
  assert.deepEqual((await expectStatus(journey(admin, otherGroup), 200)).rows, []);
  assert.deepEqual((await expectStatus(personalGroups(previous), 200)).groups, []);
  assert.deepEqual((await expectStatus(personalGroups(first), 200)).groups, []);
  for (const section of ['members', 'activities']) {
    await expectStatus(groupRecords(previous, otherGroup, section), 403);
    await expectStatus(groupRecords(outsider, group, section), 403);
    for (const operator of [admin, chair, coordinator]) await expectStatus(groupRecords(operator, group, section), 200);
  }
  await expectStatus(journey(admin, group, '?after=invalid'), 400);
  const introCourse = (await pool.query("INSERT INTO courses(title,status) VALUES('Fixture giriş kursu','ACTIVE') RETURNING id")).rows[0].id;
  const introLesson = (await pool.query("INSERT INTO lessons(course_id,title) VALUES($1,'Fixture giriş dersi') RETURNING id", [introCourse])).rows[0].id;
  const introVideos = (await pool.query(`INSERT INTO materials(lesson_id,type,title,url)
    VALUES ($1,'video','Fixture video 1','https://example.invalid/orientation-1.mp4'),
           ($1,'video','Fixture video 2','https://example.invalid/orientation-2.mp4') RETURNING id`, [introLesson])).rows.map(row => row.id);
  const establishedCourse = (await pool.query("INSERT INTO courses(title,status) VALUES('Existing fixture course','ACTIVE') RETURNING id")).rows[0].id;
  await pool.query('INSERT INTO enrollments(course_id,user_id) VALUES($1,$2)', [establishedCourse, first.id]);
  const establishedExam = (await pool.query("INSERT INTO exams(course_id,title) VALUES($1,'Existing fixture exam') RETURNING id", [establishedCourse])).rows[0].id;
  await pool.query(`INSERT INTO exam_attempts(exam_id,user_id,started_at,completed_at,score,passed)
    VALUES($1,$2,now()-interval '1 day',now()-interval '1 day',80,true)`, [establishedExam, first.id]);
  const readCourseHistory = async () => ({
    enrollment: (await expectStatus(call('GET', '/lms/courses', first.id), 200)).find(course => course.id === establishedCourse).is_enrolled,
    attempts: await expectStatus(call('GET', '/lms/exams/' + establishedExam + '/attempts', first.id), 200),
  });
  const courseHistoryBeforeOrientation = await readCourseHistory();
  assert.equal(courseHistoryBeforeOrientation.enrollment, 1);
  assert.equal(courseHistoryBeforeOrientation.attempts[0].score, 80);
  const adminProgram = '/admin/membership/orientation-program';
  const menu = '/membership/orientation';
  const degreeReviewPath = '/admin/membership/degree-review';
  const readDegreeReview = (query = '') => expectStatus(call('GET', degreeReviewPath + query, admin.id), 200);
  assert.deepEqual(await readDegreeReview(), { enabled: true, members: [], nextCursor: null });
  for (const actor of [chair, coordinator, previous, first]) {
    await expectStatus(call('GET', degreeReviewPath, actor.id), 403);
  }
  await pool.query("UPDATE users SET role='MEMBER' WHERE id=$1", [admin.id]);
  await expectStatus(call('GET', degreeReviewPath, admin.id), 403);
  await pool.query("UPDATE users SET role='ADMIN' WHERE id=$1", [admin.id]);
  await pool.query("UPDATE users SET account_status='PENDING' WHERE id=$1", [admin.id]);
  await expectStatus(call('GET', degreeReviewPath, admin.id), 403);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [admin.id]);
  await expectStatus(call('GET', degreeReviewPath + '?cursor=invalid', admin.id), 400);
  const publish = (actor, version, input = {}) => call('POST', adminProgram, actor.id, {
    version, rulesText: 'Sürümlü test sorumlulukları.', minimumBirebirs: 1, videoIds: introVideos, ...input,
  });
  const watch = (actor, id, version = 'pilot-1') => call('POST', menu + '/videos/' + id + '/watched', actor.id, { version, watched: true });
  const acceptRules = (actor, version = 'pilot-1') => call('POST', menu + '/rules/accept', actor.id, { version, accepted: true });
  await expectStatus(call('GET', adminProgram, first.id), 403);
  await expectStatus(publish(chair, 'president-version'), 403);
  await expectStatus(publish(admin, 'missing-video', { videoIds: [] }), 400);
  if (headlessVideoTitle) {
    const catalogue = await expectStatus(call('GET', adminProgram, admin.id), 200);
    const matching = catalogue.materials.filter(item => item.source === 'headless');
    assert.deepEqual(new Set(matching.map(item => item.title)), new Set([headlessVideoTitle, 'E4N YouTube bağlantısı · yerel prova']));
    const remoteVideo = matching.find(item => item.title === headlessVideoTitle);
    introVideos[1] = remoteVideo.id;
    assert.equal(matching.find(item => item !== remoteVideo).playback.type, 'youtube');

    const catalogueKey = process.env.HEADLESS_LMS_CATALOG_KEY;
    process.env.HEADLESS_LMS_CATALOG_KEY = 'invalid-local-key';
    try {
      const fallback = await expectStatus(call('GET', adminProgram, admin.id), 200);
      assert.equal(fallback.headlessUnavailable, true);
      assert.ok(fallback.materials.some(item => item.id === introVideos[0]));
      await expectStatus(publish(admin, 'remote-unavailable'), 503);
      await expectStatus(publish(admin, 'local-only-during-outage', { videoIds: [introVideos[0]] }), 200);
    } finally {
      process.env.HEADLESS_LMS_CATALOG_KEY = catalogueKey;
    }
  }
  await expectStatus(publish(admin, 'pilot-1'), 200);
  assert.deepEqual((await expectStatus(call('GET', menu, first.id), 200)).orientation, null);
  const grant = (actor, candidate, introConfirmed = true, targetGroup = group) =>
    call('POST', '/groups/' + targetGroup + '/visit-rights', actor.id, { email: candidate.email, introConfirmed });
  const book = (person, rightId, date = days.own_date) =>
    call('POST', '/membership/visit-rights/' + rightId + '/book', person.id, { date });
  const advanceVisit = visitId => pool.query("UPDATE visitors SET visited_at=now()-interval '1 minute' WHERE id=$1", [visitId]);
  const grantAndVisit = async (actor, candidate) => {
    const assigned = await expectStatus(grant(actor, candidate), 200);
    const booking = await expectStatus(book(candidate, assigned.rightId), 200);
    await advanceVisit(booking.visitId);
    return booking.visitId;
  };
  assert.deepEqual(await expectStatus(call('GET', '/membership/offer', first.id), 200), {
    mode: 'offer', offer: null, visitRight: null, introRequest: { requestedAt: null },
  });
  const myBusinessProfile = (actor) => call('GET', '/business-profile/me', actor.id);
  const viewBusinessProfile = (actor, target) => call('GET', '/business-profile/' + target.id, actor.id);
  const consentToProfile = actor => call('POST', '/business-profile/consent', actor.id,
    { consentAccepted: true, consentTextVersion: 'membership-pilot-1' });
  const saveProfileDraft = (actor, answers = {}, currentStep = 1) =>
    call('PUT', '/business-profile/draft', actor.id, { answers, currentStep });
  assert.equal((await expectStatus(myBusinessProfile(first), 403)).code, 'PROFILE_MEMBERSHIP_REQUIRED');
  assert.equal((await expectStatus(viewBusinessProfile(first, first), 403)).code, 'PROFILE_MEMBERSHIP_REQUIRED');
  await expectStatus(consentToProfile(first), 403);
  await expectStatus(saveProfileDraft(first), 403);
  await expectStatus(call('PUT', '/business-profile/visibility', first.id, { isPublicToGroup: true }), 403);
  await expectStatus(grant(outsider, first), 403);
  await expectStatus(grant(chair, first, false), 400);
  await expectStatus(call('POST','/user/request-visitor',first.id,{groupId:group}), 403);
  await expectStatus(call('POST','/groups/'+group+'/join',first.id,{}), 403);
  const introRequestPath = '/membership/intro-request';
  const introQueuePath = '/admin/membership/intro-requests';
  const offerState = actor => expectStatus(call('GET', '/membership/offer', actor.id), 200);
  const submitIntro = actor => call('POST', introRequestPath, actor.id);
  const oldAccount = await createUser('Pre-pilot account without a group', 'Historical fixture');
  await pool.query("UPDATE users SET created_at=now()-interval '2 days' WHERE id=$1", [oldAccount.id]);
  assert.deepEqual((await offerState(oldAccount)).introRequest, { requestedAt: null });
  const accessPath = '/membership/offer?view=activity-access';
  const activityAccess = actor => expectStatus(call('GET', accessPath, actor.id), 200);
  assert.deepEqual(await activityAccess(first), { mode: 'offer', allowed: false });
  assert.equal((await activityAccess(previous)).allowed, false);
  for (const authorized of [admin, chair, coordinator]) {
    assert.equal((await activityAccess(authorized)).allowed, true);
  }
  const meetingDate = new Date().toISOString();
  const activityWrites = [
    ['POST', '/one-to-ones', { partnerId: chair.id, meetingDate }],
    ['POST', '/one-to-ones/request', { requestId: randomUUID(), receiverId: chair.id, proposedTime: meetingDate, topic: 'Local fixture' }],
    ['PUT', '/one-to-ones/' + randomUUID() + '/status', { status: 'ACCEPTED' }],
    ['POST', '/referrals', { receiverId: chair.id, type: 'INTERNAL', temperature: 'WARM', description: 'Local fixture' }],
    ['PUT', '/referrals/' + randomUUID(), { status: 'SUCCESSFUL', amount: 25 }],
  ];
  for (const actor of [first, previous]) {
    for (const [method, path, body] of activityWrites) {
      assert.equal((await expectStatus(call(method, path, actor.id, body), 403)).code, 'MEMBER_ACTIVITY_REQUIRED');
    }
  }
  for (const path of ['/users?name=Coordinator', '/user/friends']) {
    await expectStatus(call('GET', path, first.id), 403);
    await expectStatus(call('GET', path, admin.id), 200);
  }
  await expectStatus(call('GET', '/groups/' + group + '/referrals', first.id), 403);
  await expectStatus(call('GET', '/groups/' + group + '/referrals', chair.id), 200);
  // An account older than the pilot can ask for an introduction; remove it again so later queue counts stay exact.
  await expectStatus(submitIntro(oldAccount), 200);
  const { rows: [oldRequest] } = await pool.query('DELETE FROM membership_intro_requests WHERE user_id=$1 RETURNING id', [oldAccount.id]);
  await pool.query("DELETE FROM notifications WHERE action_url LIKE '%' || $1 || '%'", [oldRequest.id]);
  await expectStatus(submitIntro(previous), 403);
  await expectStatus(submitIntro(admin), 403);
  await expectStatus(call('GET', introQueuePath, chair.id), 403);
  assert.deepEqual((await offerState(first)).introRequest, { requestedAt: null });
  assert.deepEqual((await expectStatus(call('GET', introQueuePath, admin.id), 200)).requests, []);
  const restrictedIntroAdmin = await createUser('Restricted intro administrator', 'Fixture', { status: 'RESTRICTED', role: 'ADMIN' });
  const introRequests = await Promise.all(Array.from({ length: 3 }, () => expectStatus(submitIntro(first), 200)));
  assert.ok(introRequests.every(request => request.requestedAt === introRequests[0].requestedAt));
  assert.deepEqual(Object.keys(introRequests[0]), ['requestedAt']);
  const { rows: [firstIntro] } = await pool.query('SELECT id FROM membership_intro_requests WHERE user_id=$1', [first.id]);
  const introNoticeUrl = '/admin?introRequest=' + firstIntro.id + '#tanisma-istekleri';
  const introNotices = (await expectStatus(call('GET', '/notifications/web', admin.id), 200)).notifications
    .filter(notice => notice.action_url === introNoticeUrl);
  assert.equal(introNotices.length, 1);
  assert.equal(introNotices[0].title, 'Yeni tanışma isteği');
  assert.ok(!introNotices[0].message.includes(first.email));
  assert.deepEqual((await pool.query('SELECT user_id FROM notifications WHERE action_url=$1', [introNoticeUrl])).rows,
    [{ user_id: admin.id }]);
  await expectStatus(call('GET', introQueuePath, restrictedIntroAdmin.id), 403);
  assert.deepEqual((await offerState(first)).introRequest, introRequests[0]);
  assert.equal((await offerState(first)).visitRight, null);
  await expectStatus(pay(first.id), 403);
  const introQueue = await expectStatus(call('GET', introQueuePath, admin.id), 200);
  assert.equal(introQueue.requests.length, 1);
  assert.equal(introQueue.requests[0].email, first.email);
  assert.equal(introQueue.next, null);
  const firstIntroPath = introQueuePath + '?request=' + firstIntro.id;
  const firstFocusedIntro = await call('GET', firstIntroPath, admin.id);
  assert.equal(firstFocusedIntro.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await expectStatus(Promise.resolve(firstFocusedIntro), 200), introQueue);
  await expectStatus(call('GET', firstIntroPath, first.id), 403);
  await expectStatus(call('GET', firstIntroPath, chair.id), 403);
  await expectStatus(call('GET', firstIntroPath, restrictedIntroAdmin.id), 403);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [admin.id]);
  await expectStatus(call('GET', introQueuePath, admin.id), 403);
  await expectStatus(grant(admin, first), 403);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [admin.id]);
  const permissionPath = '/groups/' + group + '/visit-rights';
  const chairPermission = await call('GET', permissionPath, chair.id);
  assert.equal(chairPermission.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await expectStatus(Promise.resolve(chairPermission), 200), { enabled: true, admin: false, chair: true });
  assert.deepEqual(await expectStatus(call('GET', permissionPath, admin.id), 200), { enabled: true, admin: true, chair: false });
  for (const actor of [coordinator, outsider, first]) {
    assert.deepEqual(await expectStatus(call('GET', permissionPath, actor.id), 200), { enabled: false });
  }
  const grants = await Promise.all([grant(chair, first), grant(admin, first)].map(result => expectStatus(result, 200)));
  assert.equal(grants[0].rightId, grants[1].rightId);
  const openedRight = await checkStage(chair, 'First member', 'BOOKING_REQUIRED');
  assert.deepEqual(openedRight.events.map(event => event.kind), ['INTRO_REQUESTED', 'VISIT_RIGHT_GRANTED']);
  assert.equal(openedRight.events.at(-1).introConfirmed, true);
  assert.equal(openedRight.visitActionId, undefined);
  assert.deepEqual((await expectStatus(call('GET', introQueuePath, admin.id), 200)).requests, []);
  assert.deepEqual(await expectStatus(call('GET', firstIntroPath, admin.id), 200), { enabled: true, requests: [], next: null });
  assert.equal((await offerState(first)).introRequest, undefined);
  await expectStatus(submitIntro(first), 403);
  assert.deepEqual((await expectStatus(journey(chair), 200)).funnel.totals, { ...zeroFunnel, granted: 1 });
  await expectStatus(grant(admin, first, true, otherGroup), 409);
  const { rows: queued } = await pool.query(`WITH candidates AS (
    INSERT INTO users(id,name,email,profession,account_status,role)
    SELECT id,'Intro pagination '||number,id||'@example.invalid','Fixture field','UNSUBSCRIBED','MEMBER'
    FROM (SELECT generate_series(1,52) AS number,gen_random_uuid() AS id) fixture RETURNING id
  ) INSERT INTO membership_intro_requests(user_id,requested_at)
    SELECT id,now()-interval '1 minute' FROM candidates RETURNING id,user_id`);
  queued.sort((left, right) => left.id.localeCompare(right.id));
  const introPage = (actor, after = '') => call('GET', introQueuePath + after, actor.id);
  const firstQueuePage = await expectStatus(introPage(admin), 200);
  assert.deepEqual(firstQueuePage.requests.map(row => row.id), queued.slice(0, 50).map(row => row.id));
  assert.equal(firstQueuePage.next, queued[49].id);
  const lastQueuedIntro = '?request=' + queued.at(-1).id;
  const focusedLast = await expectStatus(introPage(admin, lastQueuedIntro), 200);
  assert.deepEqual(focusedLast.requests.map(row => row.id), [queued.at(-1).id]);
  assert.equal(focusedLast.next, null);
  assert.deepEqual(await expectStatus(introPage(admin, '?request=' + randomUUID()), 200), { enabled: true, requests: [], next: null });
  await expectStatus(introPage(admin, '?request=invalid'), 400);
  await expectStatus(introPage(admin, lastQueuedIntro + '&request=' + queued[0].id), 400);
  await expectStatus(introPage(admin, lastQueuedIntro + '&after=' + firstQueuePage.next), 400);
  const continueIntro = '?after=' + firstQueuePage.next;
  await expectStatus(introPage(chair, continueIntro), 403);
  await expectStatus(introPage(admin, '?after=missing'), 400);
  await expectStatus(introPage(admin, '?after=' + randomUUID()), 400);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [queued[49].user_id]);
  const secondQueuePage = await expectStatus(introPage(admin, continueIntro), 200);
  assert.deepEqual(secondQueuePage.requests.map(row => row.id), queued.slice(50).map(row => row.id));
  assert.equal(secondQueuePage.next, null);
  await pool.query("UPDATE users SET account_status='UNSUBSCRIBED' WHERE id=$1", [queued[49].user_id]);
  const assigned = (await expectStatus(call('GET', '/membership/offer', first.id), 200)).visitRight;
  assert.equal(assigned.group_name, 'Pilot group');
  assert.deepEqual(assigned.dates, [days.own_date]);
  await expectStatus(book(outsider, assigned.id), 404);
  await expectStatus(book(first, assigned.id, days.other_date), 409);
  const bookings = await Promise.all([book(first, assigned.id), book(first, assigned.id)].map(result => expectStatus(result, 200)));
  assert.equal(bookings[0].visitId, bookings[1].visitId);
  const visit = bookings[0].visitId;
  const visitNoticeUrl = '/group-management?tab=applications&group=' + group + '&section=applications&visit=' + visit;
  const visitNotices = (await expectStatus(call('GET', '/notifications/web', chair.id), 200)).notifications
    .filter(notice => notice.action_url === visitNoticeUrl);
  assert.equal(visitNotices.length, 1);
  assert.equal(visitNotices[0].title, 'Grubunuzda ziyaret planlandı');
  assert.deepEqual((await pool.query('SELECT user_id FROM notifications WHERE action_url=$1', [visitNoticeUrl])).rows,
    [{ user_id: chair.id }]);
  const focusedApproval = '/groups/' + group + '/membership-approvals?visit=' + visit;
  const pendingVisit = await call('GET', focusedApproval, chair.id);
  assert.equal(pendingVisit.headers.get('cache-control'), 'private, no-store');
  const pendingVisitRow = (await expectStatus(Promise.resolve(pendingVisit), 200)).visits[0];
  assert.equal(pendingVisitRow.id, visit);
  assert.equal(pendingVisitRow.verification_available, false);
  const visitTasks = actor => call('GET', '/membership/visit-tasks', actor.id);
  assert.deepEqual((await expectStatus(visitTasks(chair), 200)).tasks, []);
  for (const actor of [coordinator, outsider, first]) await expectStatus(call('GET', focusedApproval, actor.id), 403);
  assert.equal((await expectStatus(call('GET', focusedApproval, admin.id), 200)).admin, true);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair.id]);
  await expectStatus(call('GET', focusedApproval, chair.id), 403);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair.id]);
  const scheduledJourney = await checkStage(chair, 'First member', 'VISIT_SCHEDULED');
  assert.equal(scheduledJourney.visitActionId, undefined);
  const scheduled = scheduledJourney.events.find(event => event.kind === 'VISIT_SCHEDULED');
  assert.ok(Date.parse(scheduled.at) < Date.parse(scheduled.scheduledFor));
  await expectStatus(verify(chair.id, visit), 404);
  await advanceVisit(visit);
  const dueTasks = await visitTasks(chair);
  assert.equal(dueTasks.headers.get('cache-control'), 'private, no-store');
  const visibleVisitTasks = (await expectStatus(Promise.resolve(dueTasks), 200)).tasks;
  assert.deepEqual(visibleVisitTasks, [{
    id: visit, groupId: group, groupName: 'Pilot group', name: 'First member',
    visitedAt: (await pool.query('SELECT visited_at FROM visitors WHERE id=$1', [visit])).rows[0].visited_at.toISOString(),
    attendanceVerified: false, offerExpired: false,
  }]);
  for (const actor of [coordinator, outsider, admin, first]) assert.deepEqual((await expectStatus(visitTasks(actor), 200)).tasks, []);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair.id]);
  assert.deepEqual((await expectStatus(visitTasks(chair), 200)).tasks, []);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair.id]);
  assert.equal((await expectStatus(call('GET', focusedApproval, chair.id), 200)).visits[0].verification_available, true);
  assert.equal((await checkStage(chair, 'First member', 'VISIT_CONFIRMATION')).visitActionId, visit);
  assert.equal((await checkStage(admin, 'First member', 'VISIT_CONFIRMATION')).visitActionId, undefined);
  await expectStatus(pay(first.id), 403);
  await expectStatus(verify(outsider.id, visit), 403);
  await expectStatus(verify(chair.id, historical), 404);
  await expectStatus(approve(chair.id, visit), 409);
  await expectStatus(verify(chair.id, visit), 200);
  assert.deepEqual((await expectStatus(visitTasks(chair), 200)).tasks, [{ ...visibleVisitTasks[0], attendanceVerified: true }]);
  assert.equal((await checkStage(chair, 'First member', 'MEMBERSHIP_DECISION')).visitActionId, visit);
  for (const actor of [coordinator, outsider, first]) await expectStatus(approve(actor.id, visit), 403);
  assert.equal((await expectStatus(call('GET', '/groups/' + group + '/membership-approvals', chair.id), 200)).visits[0].attendance_verified, true);
  const approvals = await Promise.all([approve(chair.id, visit), approve(admin.id, visit)].map(p => expectStatus(p, 200)));
  assert.equal(approvals[0].offerId, approvals[1].offerId);
  assert.deepEqual((await expectStatus(visitTasks(chair), 200)).tasks, []);
  const offer = approvals[0].offerId;
  const issued = await checkStage(admin, 'First member', 'OFFER_PENDING');
  assert.equal((await checkStage(chair, 'First member', 'OFFER_PENDING')).visitActionId, undefined);
  const issuedAt = issued.events.find(event => event.kind === 'OFFER_ISSUED').at;
  assert.ok(Number.isFinite(Date.parse(issuedAt)));
  assert.deepEqual(Object.keys(issued).sort(), ['activationReason', 'adminUserId', 'events', 'id', 'name', 'offerId', 'status']);
  const openTicket = await expectStatus(call('POST', '/tickets', first.id, {
    subject: 'Private support subject', message: 'Private support detail',
  }), 201);
  await expectStatus(call('POST', '/tickets', outsider.id, { subject: 'Other account', message: 'Other account detail' }), 201);
  const adminJourney = await checkStage(admin, 'First member', 'OFFER_PENDING');
  assert.deepEqual(adminJourney.openSupport, { count: 1, userId: first.id });
  assert.ok(!JSON.stringify(adminJourney).includes('Private support'));
  assert.equal((await checkStage(chair, 'First member', 'OFFER_PENDING')).openSupport, undefined);
  await expectStatus(call('GET', '/tickets/' + openTicket.id, chair.id), 403);
  await expectStatus(call('PUT', '/tickets/' + openTicket.id + '/status', admin.id, { status: 'CLOSED' }), 200);
  assert.equal((await checkStage(admin, 'First member', 'OFFER_PENDING')).openSupport, undefined);
  assert.equal((await expectStatus(call('GET', '/membership/offer', first.id), 200)).offer.terms_text, 'Yerel test üyelik koşulları.');
  await expectStatus(accept(outsider.id, offer), 404);
  await expectStatus(accept(first.id, offer, 'wrong-version'), 404);
  await expectStatus(pay(first.id, offer), 403);
  await expectStatus(accept(first.id, offer), 200);
  assert.equal((await checkStage(chair, 'First member', 'PAYMENT_REQUIRED')).orientationVideos, undefined);
  await expectStatus(pay(outsider.id, offer), 404);
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'paused';
  try {
    const pausedOffer = await offerState(first);
    assert.equal(pausedOffer.checkoutPaused, true);
    assert.equal(pausedOffer.offer.id, offer);
    assert.equal((await expectStatus(pay(first.id, offer), 503)).code, 'MEMBERSHIP_PAYMENTS_PAUSED');
    assert.equal((await expectStatus(pay(previous.id), 503)).code, 'MEMBERSHIP_PAYMENTS_PAUSED');
    assert.deepEqual(await activityAccess(previous), { mode: 'offer', allowed: false });
    assert.deepEqual(await activityAccess(admin), { mode: 'offer', allowed: true });
    assert.equal(gatewayPayments.size, 0);
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM payment_transactions WHERE membership_offer_id=$1', [offer])).rows[0].count, 0);
  } finally {
    process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  }
  const payment = await expectStatus(pay(first.id, offer), 200);
  await checkStage(chair, 'First member', 'PAYMENT_PENDING');
  const pendingPayment = { invoiceId: payment.invoiceId, groupName: 'Pilot group', plan: '4_MONTHS', amount, canCheck: true };
  assert.deepEqual((await offerState(first)).pendingPayment, pendingPayment);
  assert.equal((await offerState(outsider)).pendingPayment, undefined);
  await pool.query("UPDATE payment_transactions SET initiation_state='RESERVED' WHERE merchant_oid=$1", [payment.invoiceId]);
  assert.deepEqual((await offerState(first)).pendingPayment, { ...pendingPayment, canCheck: false });
  await pool.query("UPDATE payment_transactions SET initiation_state='NOT_SENT' WHERE merchant_oid=$1", [payment.invoiceId]);
  assert.equal((await offerState(first)).pendingPayment, undefined);
  await pool.query("UPDATE payment_transactions SET initiation_state='DISPATCHED' WHERE merchant_oid=$1", [payment.invoiceId]);
  const { rows: [{ expires_at: existingExpiry }] } = await pool.query('SELECT expires_at FROM membership_offers WHERE id=$1', [offer]);
  await pool.query("UPDATE membership_offers SET expires_at=now()-interval '1 second' WHERE id=$1", [offer]);
  const pendingAfterExpiry = await offerState(first);
  assert.equal(pendingAfterExpiry.offerClosed, true);
  assert.deepEqual(pendingAfterExpiry.pendingPayment, pendingPayment);
  await pool.query('UPDATE membership_offers SET expires_at=$2 WHERE id=$1', [offer, existingExpiry]);
  await expectStatus(pay(first.id, offer), 409);
  assert.equal(gatewayPayments.size, 1);
  const status = (person, receipt) => call('POST', '/payment/status', person, {
    invoiceId: receipt.invoiceId, receiptToken: receipt.receiptToken,
  });
  const checkFromAccount = (actor, receipt = payment) => call('POST', '/payment/status', actor.id, { invoiceId: receipt.invoiceId });
  await expectStatus(checkFromAccount(outsider), 404);
  assert.equal((await expectStatus(checkFromAccount(first), 200)).status, 'PENDING');
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_intro_tasks')).rows[0].count, 0);
  Object.assign(gatewayPayments.get(payment.invoiceId), { status_code: 68, transaction_status: 'Failed' });
  assert.equal((await expectStatus(checkFromAccount(first), 200)).status, 'FAILED');
  await checkStage(chair, 'First member', 'PAYMENT_FAILED');
  const failedState = await offerState(first);
  assert.equal(failedState.failedInvoiceId, payment.invoiceId);
  assert.equal(failedState.pendingPayment, undefined);
  assert.equal((await offerState(outsider)).failedInvoiceId, undefined);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_intro_tasks')).rows[0].count, 0);
  await pool.query("UPDATE membership_offers SET expires_at=now()-interval '1 second' WHERE id=$1", [offer]);
  assert.equal((await offerState(first)).failedInvoiceId, undefined);
  await expectStatus(pay(first.id, offer), 404);
  await pool.query('UPDATE membership_offers SET expires_at=$2 WHERE id=$1', [offer, existingExpiry]);
  const retryPayment = await expectStatus(pay(first.id, offer), 200);
  assert.notEqual(retryPayment.invoiceId, payment.invoiceId);
  const retryState = await offerState(first);
  assert.equal(retryState.pendingPayment.invoiceId, retryPayment.invoiceId);
  assert.equal(retryState.failedInvoiceId, undefined);
  await expectStatus(pay(first.id, offer), 409);
  assert.equal(gatewayPayments.size, 2);
  const settle = (invoiceId) => Object.assign(gatewayPayments.get(invoiceId), { status_code: 100, transaction_status: 'Completed' });
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'paused';
  try {
    const pausedPending = await offerState(first);
    assert.equal(pausedPending.checkoutPaused, true);
    assert.equal(pausedPending.pendingPayment.invoiceId, retryPayment.invoiceId);
    assert.equal((await expectStatus(checkFromAccount(first, retryPayment), 200)).status, 'PENDING');
    settle(retryPayment.invoiceId);
    const results = await Promise.all([
      expectStatus(checkFromAccount(first, retryPayment), 200),
      ...Array.from({ length: 3 }, () => expectStatus(status(first.id, retryPayment), 200)),
    ]);
    assert.ok(results.every(result => result.status === 'SUCCESS' && result.membershipActivation.groupId === group));
    assert.deepEqual(await activityAccess(first), { mode: 'offer', allowed: true });
    assert.equal((await expectStatus(call('GET', '/membership/orientation', first.id), 200)).orientation.status, 'NEW_MEMBER');
  } finally {
    process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  }
  assert.equal((await offerState(first)).pendingPayment, undefined);
  assert.equal((await offerState(first)).failedInvoiceId, undefined);
  const { rows: paymentAttempts } = await pool.query(
    'SELECT status FROM payment_transactions WHERE membership_offer_id=$1 ORDER BY created_at,merchant_oid', [offer]);
  assert.deepEqual(paymentAttempts, [{ status: 'FAILED' }, { status: 'SUCCESS' }]);
  const startedJourney = await checkStage(chair, 'First member', 'NEW_MEMBER');
  assert.equal((await expectStatus(call('GET', focusedApproval, chair.id), 200)).visits[0].offer_status, 'ACTIVATED');
  const recordedPaymentEvents = startedJourney.events.filter(event => event.kind.startsWith('PAYMENT_'));
  assert.deepEqual(recordedPaymentEvents.map(({ kind, paymentAttempt }) => [kind, paymentAttempt]), [
    ['PAYMENT_STARTED', 1],
    ['PAYMENT_FAILED', 1],
    ['PAYMENT_STARTED', 2],
    ['PAYMENT_CONFIRMED', 2],
  ]);
  for (const event of recordedPaymentEvents) {
    assert.ok(Number.isFinite(Date.parse(event.at)));
    assert.deepEqual(Object.keys(event).sort(), ['at', 'kind', 'paymentAttempt']);
  }
  const adminPaymentEvents = (await checkStage(admin, 'First member', 'NEW_MEMBER')).events
    .filter(event => event.kind.startsWith('PAYMENT_'));
  assert.deepEqual(adminPaymentEvents, recordedPaymentEvents);
  assert.equal((await expectStatus(journey(chair), 200)).funnel.totals.paid, 1);
  assert.equal((await activityAccess(first)).allowed, true);
  await expectStatus(call('POST', '/one-to-ones', first.id, {}), 400);
  await expectStatus(call('POST', '/referrals', first.id, {}), 400);
  assert.equal(startedJourney.offerId, offer);
  const degreeRead = await call('GET', degreeReviewPath, admin.id);
  assert.equal(degreeRead.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await expectStatus(degreeRead, 200), {
    enabled: true,
    members: [{
      offerId: offer, name: 'First member', groupName: 'Pilot group', status: 'NEW_MEMBER',
      degree: null, approvedAt: null, trainingContribution: { count: 0, lastCompletedAt: null },
    }],
    nextCursor: null,
  });
  assert.deepEqual((await readDegreeReview('?cursor=' + offer)).members, []);
  assert.equal(startedJourney.reviewOfferId, offer);
  assert.equal((await checkStage(admin, 'First member', 'NEW_MEMBER')).reviewOfferId, undefined);
  const earlyReviewUrl = '/membership/orientation-reviews/' + startedJourney.reviewOfferId;
  const earlyReview = await expectStatus(call('GET', earlyReviewUrl, chair.id), 200);
  assert.equal(earlyReview.evidence.ready, false);
  assert.equal(earlyReview.evidence.profileCompleted, false);
  assert.equal(earlyReview.evidence.rulesAcceptedAt, null);
  assert.equal(earlyReview.evidence.videos.filter(video => video.declaredWatchedAt).length, 0);
  await expectStatus(call('POST', earlyReviewUrl + '/approve', chair.id, { feedbackReviewed: true }), 409);
  await expectStatus(call('GET', earlyReviewUrl, admin.id), 404);
  const ownGroups = (await expectStatus(personalGroups(first), 200)).groups;
  assert.deepEqual(ownGroups.map(item => item.id), [group]);
  const visiblePeople = ownGroups[0].members;
  assert.equal(visiblePeople.find(member => member.id === coordinator.id).responsibility, 'ONE_TO_ONE_COORD');
  assert.equal(visiblePeople.find(member => member.id === chair.id).responsibility, 'PRESIDENT');
  assert.equal(visiblePeople.find(member => member.id === first.id).responsibility, null);
  assert.ok(visiblePeople.every(member => !('email' in member) && !('phone' in member)));
  const managedPeople = await expectStatus(groupRecords(chair, group, 'members'), 200);
  assert.equal(managedPeople.find(member => member.id === coordinator.id).responsibility, 'ONE_TO_ONE_COORD');
  await expectStatus(groupRecords(first, group, 'members'), 200);
  await expectStatus(groupRecords(outsider, group, 'members'), 403);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [coordinator.id]);
  assert.equal((await expectStatus(personalGroups(first), 200)).groups[0].members
    .find(member => member.id === coordinator.id).responsibility, null);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [coordinator.id]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','MEMBER')", [coordinator.id, otherGroup]);
  assert.equal((await expectStatus(groupRecords(chair, group, 'members'), 200))
    .find(member => member.id === coordinator.id).responsibility, null);
  const ambiguousCoordinatorPanel = await expectStatus(introPanel(coordinator), 200);
  assert.equal(ambiguousCoordinatorPanel.canCoordinate, false);
  assert.deepEqual(ambiguousCoordinatorPanel.tasks, []);
  await pool.query("UPDATE group_members SET status='INACTIVE' WHERE user_id=$1 AND group_id=$2", [coordinator.id, otherGroup]);
  assert.deepEqual((await pool.query('SELECT assignee_id FROM membership_intro_tasks WHERE offer_id=$1', [offer])).rows, [{ assignee_id: coordinator.id }]);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM group_members WHERE user_id=$1 AND status='ACTIVE'", [first.id])).rows[0].count, 1);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM notifications WHERE user_id=$1 AND title='Yeni üye için ilk birebir'", [coordinator.id])).rows[0].count, 1);
  const firstDay = (await expectStatus(call('GET', menu, first.id), 200)).orientation;
  assert.equal(firstDay.status, 'NEW_MEMBER');
  assert.deepEqual(firstDay.badges, []);
  assert.equal(firstDay.assignedRole, 'COORDINATOR');
  assert.equal(firstDay.degree, null);
  assert.equal(firstDay.profileStatus, 'not_started');
  assert.equal(firstDay.groupName, 'Pilot group');
  assert.equal(firstDay.assignedName, 'Coordinator');
  assert.equal(firstDay.nextGroupDate, days.own_date);
  assert.equal(firstDay.nextBirebir, null);
  assert.equal(firstDay.firstBirebirHostName, null);
  assert.equal(firstDay.firstBirebirAwaitingRecord, false);
  assert.equal(firstDay.program.canStudy, false);
  assert.ok(firstDay.program.videos.every(video => video.url === null));
  await expectStatus(watch(first, introVideos[0]), 409);

  await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS business_profile jsonb');
  await pool.query('UPDATE users SET business_profile=$2 WHERE id=$1',
    [previous.id, { status: 'completed', consentAccepted: true, answers: { q01: 'Historical answer kept' } }]);
  assert.equal((await expectStatus(myBusinessProfile(previous), 403)).code, 'PROFILE_MEMBERSHIP_REQUIRED');
  assert.equal((await expectStatus(viewBusinessProfile(admin, previous), 200)).profile.answers.q01, 'Historical answer kept');
  await expectStatus(viewBusinessProfile(chair, previous), 403);
  await pool.query('UPDATE users SET phone=$2,company=$3 WHERE id=$1', [first.id, '05000000000', 'Fixture company']);
  const originalProfile = await expectStatus(myBusinessProfile(first), 200);
  assert.equal(originalProfile.membershipPilot, true);
  assert.equal(originalProfile.company, 'Fixture company');
  assert.equal(originalProfile.profession, 'First profession');
  assert.equal((await expectStatus(saveProfileDraft(first), 403)).code, 'PROFILE_CONSENT_REQUIRED');
  await expectStatus(consentToProfile(first), 200);
  await expectStatus(saveProfileDraft(first, { q01: 'Fixture company profile', q02: { profession: 'Edited draft profession' } }, 2), 200);
  const restoredDraft = (await expectStatus(myBusinessProfile(first), 200)).profile;
  assert.equal(restoredDraft.currentStep, 2);
  assert.equal(restoredDraft.answers.q02.profession, 'Edited draft profession');
  assert.equal((await expectStatus(call('GET', menu, first.id), 200)).orientation.profileStatus, 'draft');
  for (const operator of [chair, coordinator, admin]) {
    assert.equal((await expectStatus(viewBusinessProfile(operator, first), 200)).profile.answers.q01, 'Fixture company profile');
  }
  await expectStatus(viewBusinessProfile(outsider, first), 403);
  await pool.query("UPDATE users SET business_profile=jsonb_set(business_profile,'{status}','\"completed\"') WHERE id=$1", [first.id]);
  const tasks = actor => call('GET', '/membership/intro-tasks?groupId=' + group, actor.id);
  for (const operator of [coordinator, chair, admin]) {
    assert.deepEqual((await expectStatus(tasks(operator), 200)).tasks.map(task => task.id), [offer]);
  }
  assert.deepEqual((await expectStatus(tasks(outsider), 200)).tasks, []);
  assert.deepEqual((await expectStatus(tasks(first), 200)).tasks, []);
  const taskUrl = '/membership/intro-tasks/' + offer;
  const followUpUrl = taskUrl + '/follow-ups';
  const followUpAt = new Date(Date.now() + 129600000).toISOString();
  const scheduleFollowUp = (actor, input = {}) => call('POST', followUpUrl, actor.id,
    { hostId: chair.id, startAt: followUpAt, phoneConfirmed: true, ...input });
  await expectStatus(call('GET', taskUrl, outsider.id), 404);
  const detail = await expectStatus(call('GET', taskUrl, coordinator.id), 200);
  assert.equal(detail.coordinatorId, coordinator.id);
  assert.equal(detail.task.phone, '05000000000');
  assert.equal(detail.task.business_profile.answers.q01, 'Fixture company profile');
  assert.equal(detail.firstMeeting, null);
  assert.deepEqual(detail.followUps, []);
  await expectStatus(scheduleFollowUp(coordinator), 409);
  const startAt = new Date(Date.now() + 86400000).toISOString();
  const schedule = (actor, input = {}) => call('POST', taskUrl + '/schedule', actor.id,
    { hostId: coordinator.id, startAt, phoneConfirmed: true, ...input });
  await expectStatus(schedule(outsider), 404);
  await expectStatus(schedule(coordinator, { phoneConfirmed: false }), 400);
  await expectStatus(schedule(chair, { hostId: chair.id }), 409);
  const conflictingDates = [
    { requesterId: coordinator.id, partnerId: chair.id, startAt },
    { requesterId: chair.id, partnerId: first.id, startAt: new Date(Date.now() + 90000000).toISOString() },
  ];
  for (const conflict of conflictingDates) {
    const { rows: [fixture] } = await pool.query(`INSERT INTO one_to_ones (requester_id,partner_id,meeting_date,status)
      VALUES($1,$2,$3,'ACCEPTED') RETURNING id`, [conflict.requesterId, conflict.partnerId, conflict.startAt]);
    const rejected = await expectStatus(schedule(coordinator, { startAt: conflict.startAt }), 409);
    assert.equal(rejected.code, 'INTRO_TIME_CONFLICT');
    assert.equal((await expectStatus(call('GET', taskUrl, coordinator.id), 200)).firstMeeting, null);
    await pool.query("UPDATE one_to_ones SET status='CANCELLED' WHERE id=$1", [fixture.id]);
  }
  const schedules = await Promise.all([schedule(coordinator), schedule(chair)].map(result => expectStatus(result, 200)));
  assert.equal(schedules[0].meetingId, schedules[1].meetingId);
  const meetingId = schedules[0].meetingId;
  const firstPlanned = (await expectStatus(call('GET', menu, first.id), 200)).orientation;
  assert.equal(firstPlanned.firstBirebirAt, startAt);
  assert.equal(firstPlanned.firstBirebirId, meetingId);
  const firstCalendarLink = '/activities?' + new URLSearchParams({ meeting: meetingId, at: startAt });
  assert.deepEqual((await pool.query('SELECT user_id FROM notifications WHERE action_url=$1 ORDER BY user_id', [firstCalendarLink]))
    .rows.map(row => row.user_id), [first.id, coordinator.id].sort());
  assert.equal(firstPlanned.firstBirebirHostName, 'Coordinator');
  assert.equal(firstPlanned.firstBirebirAwaitingRecord, false);
  const initialMeetingEvent = (await checkStage(chair, 'First member', 'NEW_MEMBER')).events
    .find(event => event.kind === 'FIRST_MEETING_SCHEDULED');
  assert.equal(Date.parse(initialMeetingEvent.scheduledFor), Date.parse(startAt));
  assert.ok(Date.parse(initialMeetingEvent.at) < Date.parse(initialMeetingEvent.scheduledFor));
  const meeting = (await pool.query('SELECT requester_id,partner_id,status FROM one_to_ones WHERE id=$1', [meetingId])).rows[0];
  assert.deepEqual(meeting, { requester_id: first.id, partner_id: coordinator.id, status: 'ACCEPTED' });
  assert.equal((await pool.query('SELECT completed_at FROM membership_intro_tasks WHERE offer_id=$1', [offer])).rows[0].completed_at, null);
  const { buildScoreEvents } = await import('../src/utils/scoring.js');
  assert.ok(!(await buildScoreEvents(first.id)).some(event => event.sourceId === meetingId));
  assert.ok(!(await buildScoreEvents(coordinator.id)).some(event => event.sourceId === meetingId));
  const calendar = '/calendar/web?from=' + encodeURIComponent(new Date(Date.now() - 3600000).toISOString()) +
    '&to=' + encodeURIComponent(new Date(Date.now() + 172800000).toISOString());
  for (const attendee of [first, coordinator]) {
    assert.equal((await expectStatus(call('GET', calendar, attendee.id), 200)).items.filter(item => item.id === meetingId).length, 1);
    const legacyCalendar = await expectStatus(call('GET', '/calendar?userId=' + attendee.id, attendee.id), 200);
    assert.equal(legacyCalendar.find(item => item.id === meetingId).status, 'ACCEPTED');
  }
  assert.ok(!(await expectStatus(call('GET', calendar, outsider.id), 200)).items.some(item => item.id === meetingId));
  const complete = (actor, trainingDelivered = true) =>
    call('POST', taskUrl + '/complete', actor.id, { trainingDelivered });
  await expectStatus(complete(outsider), 404);
  await expectStatus(complete(coordinator), 409);
  await pool.query('UPDATE one_to_ones SET meeting_date=(SELECT activated_at FROM membership_offers WHERE id=$2) WHERE id=$1', [meetingId, offer]);
  const firstAwaitingRecord = (await expectStatus(call('GET', menu, first.id), 200)).orientation;
  assert.equal(firstAwaitingRecord.firstBirebirAwaitingRecord, true);
  assert.equal(firstAwaitingRecord.firstBirebirCompletedAt, null);
  assert.equal(firstAwaitingRecord.program.canStudy, false);
  const beforeHistory = (await pool.query('SELECT count(*)::int AS count FROM user_score_history WHERE user_id=$1', [first.id])).rows[0].count;
  const completions = await Promise.all(Array.from({ length: 4 }, () => expectStatus(complete(coordinator), 200)));
  assert.ok(completions.every(result => result.completedAt === completions[0].completedAt &&
    result.trainingContributorId === coordinator.id));
  assert.deepEqual((await pool.query('SELECT completed_by,training_contributor_id FROM membership_intro_tasks WHERE offer_id=$1',
    [offer])).rows[0], { completed_by: coordinator.id, training_contributor_id: coordinator.id });
  const memberEvents = (await buildScoreEvents(first.id)).filter(event => event.sourceId === meetingId);
  assert.equal(memberEvents.length, 1);
  assert.equal(memberEvents[0].sourceKind, 'ONE_TO_ONE');
  assert.ok(memberEvents[0].points > 0);
  assert.ok(!(await buildScoreEvents(coordinator.id)).some(event => event.sourceId === meetingId));
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM user_score_history WHERE user_id=$1',
    [first.id])).rows[0].count, beforeHistory + 1);
  await expectStatus(complete(chair, false), 409);
  assert.deepEqual((await expectStatus(tasks(coordinator), 200)).tasks, []);
  assert.equal((await expectStatus(tasks(coordinator), 200)).hasMemberCards, true);
  assert.equal((await expectStatus(tasks(outsider), 200)).hasMemberCards, false);
  assert.equal((await expectStatus(call('GET', '/membership/intro-tasks?includeCompleted=true', chair.id), 200))
    .tasks[0].training_contributor_id, coordinator.id);
  const afterMeeting = (await expectStatus(call('GET', menu, first.id), 200)).orientation;
  assert.equal(afterMeeting.completedBirebirs, 1);
  assert.equal(afterMeeting.firstBirebirAwaitingRecord, false);
  assert.equal(afterMeeting.profileCompleted, true);
  assert.equal(afterMeeting.program.canStudy, true);
  assert.ok(afterMeeting.program.videos.every(video => video.url?.startsWith('https://example.invalid/')));
  await expectStatus(scheduleFollowUp(outsider), 404);
  await expectStatus(scheduleFollowUp(coordinator, { phoneConfirmed: false }), 400);
  await expectStatus(scheduleFollowUp(coordinator, { hostId: outsider.id }), 409);
  const followSchedules = await Promise.all([coordinator, chair, coordinator].map(actor => expectStatus(scheduleFollowUp(actor), 200)));
  const followId = followSchedules[0].meetingId;
  assert.ok(followSchedules.every(row => row.meetingId === followId));
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_intro_followups WHERE offer_id=$1', [offer])).rows[0].count, 1);
  await expectStatus(scheduleFollowUp(coordinator, { hostId: coordinator.id }), 409);
  assert.equal((await expectStatus(tasks(coordinator), 200)).tasks[0].pending_followups, 1);
  assert.deepEqual((await expectStatus(call('GET', menu, first.id), 200)).orientation.nextBirebir,
    { id: followId, startsAt: followUpAt, hostName: 'Group president' });
  const followUpCalendarLink = '/activities?' + new URLSearchParams({ meeting: followId, at: followUpAt });
  assert.deepEqual((await pool.query('SELECT user_id FROM notifications WHERE action_url=$1 ORDER BY user_id', [followUpCalendarLink]))
    .rows.map(row => row.user_id), [first.id, chair.id].sort());
  assert.ok(!(await buildScoreEvents(first.id)).some(event => event.sourceId === followId));
  for (const attendee of [first, chair]) {
    assert.equal((await expectStatus(call('GET', calendar, attendee.id), 200)).items.filter(item => item.id === followId).length, 1);
  }
  const completeFollowUp = (actor, id = followId) => call('POST', followUpUrl + '/' + id + '/complete', actor.id);
  await expectStatus(completeFollowUp(coordinator, meetingId), 404);
  await expectStatus(completeFollowUp(outsider), 404);
  await expectStatus(completeFollowUp(coordinator), 409);
  await pool.query('UPDATE one_to_ones SET meeting_date=now() WHERE id=$1', [followId]);
  assert.equal((await expectStatus(call('GET', menu, first.id), 200)).orientation.nextBirebir, null);
  const followCompletions = await Promise.all([coordinator, chair, admin].map(actor => expectStatus(completeFollowUp(actor), 200)));
  assert.ok(followCompletions.every(row => row.completedAt === followCompletions[0].completedAt));
  assert.equal((await expectStatus(call('GET', taskUrl, coordinator.id), 200)).followUps[0].completed_at, followCompletions[0].completedAt);
  const meetingEvents = (await checkStage(chair, 'First member', 'NEW_MEMBER')).events
    .filter(event => /^(FIRST_MEETING|FOLLOW_UP)_/.test(event.kind));
  assert.deepEqual(meetingEvents.map(event => event.kind), [
    'FIRST_MEETING_SCHEDULED', 'FIRST_MEETING_COMPLETED', 'FOLLOW_UP_SCHEDULED', 'FOLLOW_UP_COMPLETED',
  ]);
  assert.equal(meetingEvents[2].followUp, 1);
  assert.equal(meetingEvents[3].followUp, 1);
  assert.equal(Date.parse(meetingEvents[3].at), Date.parse(followCompletions[0].completedAt));
  assert.deepEqual((await expectStatus(tasks(coordinator), 200)).tasks, []);
  assert.equal((await expectStatus(call('GET', menu, first.id), 200)).orientation.completedBirebirs, 2);
  assert.equal((await buildScoreEvents(first.id)).filter(event => event.sourceId === followId).length, 1);
  assert.ok(!(await buildScoreEvents(chair.id)).some(event => event.sourceId === followId));
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM user_score_history WHERE user_id=$1', [first.id])).rows[0].count, beforeHistory + 2);
  await expectStatus(acceptRules(first), 409);
  await expectStatus(watch(outsider, introVideos[0]), 404);
  assert.deepEqual((await checkStage(chair, 'First member', 'NEW_MEMBER')).orientationVideos, { declared: 0, required: 2 });
  await Promise.all([watch(first, introVideos[0]), watch(first, introVideos[0])].map(p => expectStatus(p, 200)));
  const unrelatedVideo = randomUUID();
  await pool.query('INSERT INTO membership_orientation_video_completions(offer_id,video_id) VALUES ($1,$2)', [offer, unrelatedVideo]);
  const partialVideoProgress = await checkStage(chair, 'First member', 'NEW_MEMBER');
  assert.deepEqual(partialVideoProgress.orientationVideos, { declared: 1, required: 2 });
  assert.ok(!partialVideoProgress.events.some(event => event.kind === 'ORIENTATION_VIDEOS_DECLARED'));
  await pool.query('DELETE FROM membership_orientation_video_completions WHERE offer_id=$1 AND video_id=$2', [offer, unrelatedVideo]);
  await expectStatus(journey(coordinator), 403);
  await expectStatus(journey(chair, otherGroup), 403);
  await expectStatus(publish(admin, 'pilot-1-shorter', { videoIds: [introVideos[0]] }), 200);
  assert.deepEqual((await checkStage(chair, 'First member', 'NEW_MEMBER')).orientationVideos, { declared: 1, required: 2 });
  await expectStatus(publish(admin, 'pilot-2', { minimumBirebirs: 2, rulesText: 'İkinci sürümün güncel sorumlulukları.' }), 200);
  assert.equal((await expectStatus(call('GET', menu, first.id), 200)).orientation.program.version, 'pilot-1');
  await expectStatus(watch(first, introVideos[1]), 200);
  const beforeRules = (await expectStatus(call('GET', menu, first.id), 200)).orientation.program;
  if (headlessVideoTitle) {
    const lesson = beforeRules.videos.find(video => video.id === introVideos[1]);
    assert.equal(lesson.title, headlessVideoTitle);
    assert.equal(lesson.playback.type, 'video');
    assert.equal(lesson.playback.src, lesson.url);
    assert.ok(lesson.declaredWatchedAt);
  }
  assert.equal(beforeRules.rulesText, 'Sürümlü test sorumlulukları.');
  assert.equal(beforeRules.rulesAcceptedAt, null);
  const finalDeclaration = Math.max(...beforeRules.videos.map(video => Date.parse(video.declaredWatchedAt)));
  const completeVideoProgress = await checkStage(admin, 'First member', 'NEW_MEMBER');
  assert.deepEqual(completeVideoProgress.orientationVideos, { declared: 2, required: 2 });
  const videoEvents = completeVideoProgress.events.filter(event => event.kind === 'ORIENTATION_VIDEOS_DECLARED');
  assert.equal(videoEvents.length, 1);
  assert.equal(Date.parse(videoEvents[0].at), finalDeclaration);
  assert.ok(!completeVideoProgress.events.some(event => event.kind === 'RULES_ACCEPTED'));
  const reviewQueue = '/membership/orientation-reviews';
  const review = reviewQueue + '/' + offer;
  const closeOrientation = (actor, feedbackReviewed = true, reviewRevision) =>
    call('POST', review + '/approve', actor.id, { feedbackReviewed, reviewRevision });
  const notices = async (actor, title) => (await expectStatus(call('GET', '/notifications/web', actor.id), 200))
    .notifications.filter(notice => notice.title === title);
  const readyTitle = 'Yeni Üye değerlendirmesi hazır';
  const approvedTitle = 'Derece I üyeliğiniz onaylandı';
  const completeProfile = actor => call('POST', '/business-profile/complete', actor.id, {
    answers: {
      q01: 'Sentetik şirket faaliyetlerini açıklamak için kullanılacak örnek metin.',
      q02: { profession: 'Fixture profession' }, q03: ['fixture-service'], q04: { 'fixture-service': 'remote' },
      q05: { businessModels: ['fixture-model'] }, q06: { noExperience: true }, q07: { notDetermined: true },
      q08: ['fixture-need'], q09: { workDone: 'Fixture work' },
      q11: 'Örnek şirket çözümü kullanabilecek hedef müşterilerin açıklaması.',
      q12: { notDetermined: true }, q14: ['fixture-interest'], q15: ['fixture-goal'],
    },
  });
  assert.deepEqual((await expectStatus(call('GET', reviewQueue, chair.id), 200)).reviews, []);
  const beforeReview = (await expectStatus(call('GET', review, chair.id), 200)).evidence;
  assert.equal(beforeReview.ready, false);
  assert.equal(beforeReview.rulesText, null);
  await expectStatus(closeOrientation(chair), 409);
  await pool.query("UPDATE users SET business_profile=jsonb_set(business_profile,'{status}','\"draft\"') WHERE id=$1", [first.id]);
  const ruleResults = await Promise.all([acceptRules(first), acceptRules(first)].map(p => expectStatus(p, 200)));
  assert.equal(ruleResults[0].acceptedAt, ruleResults[1].acceptedAt);
  const acceptedDraft = (await expectStatus(call('GET', review, chair.id), 200)).evidence;
  assert.equal(acceptedDraft.profileStatus, 'draft');
  assert.equal(acceptedDraft.rulesText, 'Sürümlü test sorumlulukları.');
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_orientation_video_completions WHERE offer_id=$1',
    [offer])).rows[0].count, 2);
  assert.deepEqual((await expectStatus(call('GET', reviewQueue, chair.id), 200)).reviews, []);
  assert.deepEqual(await notices(chair, readyTitle), []);
  assert.deepEqual(await notices(first, approvedTitle), []);
  await expectStatus(closeOrientation(chair), 409);
  await Promise.all([completeProfile(first), acceptRules(first)].map(result => expectStatus(result, 200)));
  const chairNotices = await notices(chair, readyTitle);
  assert.equal(chairNotices.length, 1);
  assert.equal(chairNotices[0].action_url, '/group-management?tab=orientation-review&group=' + group + '&review=' + offer);
  assert.equal(chairNotices[0].read, false);
  for (const actor of [first, coordinator, outsider, admin]) assert.deepEqual(await notices(actor, readyTitle), []);
  assert.deepEqual((await expectStatus(call('GET', reviewQueue, chair.id), 200)).reviews.map(task => task.id), [offer]);
  for (const actor of [first, coordinator, outsider, admin]) {
    assert.deepEqual((await expectStatus(call('GET', reviewQueue, actor.id), 200)).reviews, []);
    await expectStatus(call('GET', review, actor.id), 404);
    await expectStatus(closeOrientation(actor), 404);
  }
  await expectStatus(closeOrientation(chair, false), 400);
  const coordinatorPhone = '+90 555 010 22 33';
  await pool.query('UPDATE users SET phone=$2 WHERE id=$1', [coordinator.id, coordinatorPhone]);
  const reviewDetail = await expectStatus(call('GET', review, chair.id), 200);
  assert.equal(reviewDetail.evidence.ready, true);
  assert.equal(reviewDetail.evidence.profileStatus, 'completed');
  assert.equal(reviewDetail.evidence.version, 'pilot-1');
  assert.deepEqual(reviewDetail.evidence.partners.map(partner => partner.id), [coordinator.id, chair.id]);
  assert.deepEqual(reviewDetail.feedbackContacts, [{ id: coordinator.id, email: coordinator.email, phone: coordinatorPhone }]);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [coordinator.id]);
  assert.deepEqual((await expectStatus(call('GET', review, chair.id), 200)).feedbackContacts, []);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [coordinator.id]);
  assert.match(reviewDetail.reviewRevision, /^[a-f0-9]{64}$/);
  assert.equal((await expectStatus(closeOrientation(chair), 409)).code, 'ORIENTATION_REVIEW_REQUIRED');
  await pool.query(`UPDATE users SET business_profile=jsonb_set(business_profile,'{answers,q01}',to_jsonb($2::text)) WHERE id=$1`,
    [first.id, 'Güncellenen sentetik şirket faaliyetleri ve iş birliği açıklaması.']);
  assert.equal((await expectStatus(closeOrientation(chair, true, reviewDetail.reviewRevision), 409)).code, 'ORIENTATION_REVIEW_CHANGED');
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_orientation_approvals WHERE offer_id=$1',
    [offer])).rows[0].count, 0);
  const updatedReview = await expectStatus(call('GET', review, chair.id), 200);
  assert.equal(updatedReview.evidence.ready, true);
  assert.notEqual(updatedReview.reviewRevision, reviewDetail.reviewRevision);
  const closures = await Promise.all(Array.from({ length: 3 },
    () => expectStatus(closeOrientation(chair, true, updatedReview.reviewRevision), 200)));
  assert.ok(closures.every(row => row.approvedAt === closures[0].approvedAt));
  const approvedEvidence = (await pool.query('SELECT evidence FROM membership_orientation_approvals WHERE offer_id=$1', [offer])).rows[0].evidence;
  assert.equal(approvedEvidence.rulesText, 'Sürümlü test sorumlulukları.');
  assert.equal(approvedEvidence.feedbackReviewed, true);
  await pool.query("UPDATE membership_orientation_approvals SET evidence=evidence-'rulesText' WHERE offer_id=$1", [offer]);
  const historicalReview = await expectStatus(call('GET', review, chair.id), 200);
  assert.deepEqual(historicalReview.evidence, approvedEvidence);
  assert.deepEqual(historicalReview.feedbackContacts, []);
  assert.ok(!JSON.stringify(approvedEvidence).includes(coordinator.email));
  const memberNotices = await notices(first, approvedTitle);
  assert.equal(memberNotices.length, 1);
  assert.equal(memberNotices[0].action_url, '/dashboard');
  assert.equal(memberNotices[0].read, false);
  await expectStatus(call('PUT', '/notifications/' + memberNotices[0].id + '/read', coordinator.id, {}), 404);
  assert.deepEqual((await expectStatus(call('GET', reviewQueue, chair.id), 200)).reviews, []);
  const regularMember = (await expectStatus(call('GET', menu, first.id), 200)).orientation;
  assert.equal(regularMember.status, 'MEMBER');
  assert.equal(regularMember.degree, 'I');
  const { rows: [storedBadge] } = await pool.query(`INSERT INTO user_achievements(user_id,title,earned_at)
    VALUES($1,'Kaydedilen üye rozeti',now()) RETURNING id,earned_at`, [first.id]);
  const { rows: [catalogBadge] } = await pool.query(`WITH catalog AS (
    INSERT INTO achievements(title) VALUES('Katalogdaki üye rozeti') RETURNING id
  ) INSERT INTO user_achievements(user_id,achievement_id,earned_at)
    SELECT $1,id,NULL FROM catalog RETURNING id`, [first.id]);
  await pool.query(`INSERT INTO user_achievements(user_id,title)
    VALUES($1,'  '),($2,'Başka üyenin rozeti'),($3,'Admin rozeti')`, [first.id, outsider.id, admin.id]);
  const memberBadges = (await expectStatus(call('GET', menu + '?userId=' + outsider.id, first.id), 200)).orientation.badges;
  assert.deepEqual(memberBadges, [
    { id: storedBadge.id, title: 'Kaydedilen üye rozeti', earnedAt: storedBadge.earned_at.toISOString() },
    { id: catalogBadge.id, title: 'Katalogdaki üye rozeti', earnedAt: null },
  ]);
  for (const actor of [outsider, admin]) {
    assert.equal((await expectStatus(call('GET', menu + '?userId=' + first.id, actor.id), 200)).orientation, null);
  }
  console.log('Member badge contract PASS: own records, legacy catalogue titles, empty state and active-member scope');
  const directoryPath = '/admin/membership-records?view=account-directory';
  const archivedAccount = await createUser('IŞIK Arşiv', 'Fixture directory', { status: 'ACTIVE' });
  await pool.query("UPDATE users SET subscription_plan='4_MONTHS' WHERE id=$1", [archivedAccount.id]);
  const directory = async (filters = '', actor = admin) => call('GET', directoryPath + filters, actor.id);
  const archivedSearch = '&scope=HISTORY&search=' + encodeURIComponent('ışık');
  const historicalPage = await expectStatus(directory(archivedSearch), 200);
  assert.deepEqual(historicalPage.accounts.map(row => [row.id, row.membershipScope]), [[archivedAccount.id, 'HISTORY']]);
  assert.equal(historicalPage.total, 1);
  assert.equal(historicalPage.next, null);
  const pilotPage = await expectStatus(directory('&scope=PILOT'), 200);
  assert.ok(pilotPage.accounts.some(row => row.id === first.id && row.membershipScope === 'PILOT'));
  assert.ok(pilotPage.accounts.every(row => row.id !== archivedAccount.id));
  await expectStatus(directory(archivedSearch, first), 403);
  await expectStatus(directory('&scope=HISTORY&scope=PILOT'), 400);
  await expectStatus(directory('&search=' + 'a'.repeat(161)), 400);
  await expectStatus(directory(archivedSearch + '&after=' + first.id), 400);
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
  try {
    const oldMode = await expectStatus(directory('&search=' + encodeURIComponent('ışık')), 200);
    assert.equal(oldMode.canClassify, false);
    assert.deepEqual(oldMode.accounts.map(row => [row.id, row.membershipScope]), [[archivedAccount.id, null]]);
    await expectStatus(directory(archivedSearch), 400);
  } finally {
    process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  }
  assert.equal((await pool.query('SELECT subscription_plan FROM users WHERE id=$1', [archivedAccount.id])).rows[0].subscription_plan, '4_MONTHS');
  console.log('Account directory contract PASS: pilot history, Turkish search, access boundary and legacy mode');
  if (headlessVideoTitle) {
    const reviewRecord = (await expectStatus(call('GET', review, chair.id), 200)).evidence;
    assert.ok(reviewRecord.videos.some(video => video.title === headlessVideoTitle && video.declaredWatchedAt));
    assert.equal(reviewRecord.version, 'pilot-1');
    console.log('Headless orientation contract PASS: catalogue selection, saved member declaration and chair approval');
  }
  if (headlessVideoTitle && switchCourseId) {
    const selectionPath = '/admin/membership/headless-course';
    const readSelection = (actor, query = '') => call('GET', selectionPath + query, actor.id);
    const setSelection = (actor, courseId) => call('PUT', selectionPath, actor.id, { courseId });
    const originalId = process.env.HEADLESS_LMS_COURSE_ID;
    const draftId = process.env.E4N_HEADLESS_TEST_DRAFT_COURSE_ID;
    const originalSelection = await expectStatus(readSelection(admin), 200);
    assert.equal(originalSelection.selectedCourseId, originalId);
    const catalogueIds = new Set(originalSelection.courses.map(course => course.id));
    let page = originalSelection;
    for (let pageNumber = 2; page.hasNext; pageNumber++) {
      page = await expectStatus(readSelection(admin, '?page=' + pageNumber), 200);
      for (const course of page.courses) catalogueIds.add(course.id);
    }
    assert.ok(catalogueIds.has(switchCourseId));
    assert.ok(!catalogueIds.has(draftId));
    assert.deepEqual((await expectStatus(readSelection(admin, '?search=fixture-unmatched-course'), 200)).courses, []);
    await expectStatus(readSelection(chair), 403);
    await expectStatus(setSelection(first, switchCourseId), 403);
    await expectStatus(setSelection(admin, draftId), 404);
    await expectStatus(setSelection(admin, 'invalid course id'), 400);

    const selected = await expectStatus(setSelection(admin, switchCourseId), 200);
    const { rows: [row] } = await pool.query('SELECT course_id,selected_by FROM membership_headless_lms_course');
    assert.deepEqual(row, { course_id: switchCourseId, selected_by: admin.id });
    assert.equal((await expectStatus(readSelection(admin), 200)).selectedCourseId, switchCourseId);
    const preview = await expectStatus(call('GET', '/membership/headless-course', first.id), 200);
    assert.equal(preview.course.title, selected.title);
    const updatedCatalogue = await expectStatus(call('GET', adminProgram, admin.id), 200);
    assert.deepEqual(updatedCatalogue.materials.filter(item => item.source === 'headless').map(item => item.title),
      [process.env.E4N_HEADLESS_TEST_SWITCH_VIDEO_TITLE]);
    assert.deepEqual((await expectStatus(call('GET', menu, first.id), 200)).orientation.program, regularMember.program);
    await expectStatus(setSelection(admin, originalId), 200);
    console.log('Headless course selection contract PASS: published course scope, admin-only write and retained orientation');
  }
  assert.equal(regularMember.approvedAt, closures[0].approvedAt);
  const acceptedProgram = regularMember.program;
  assert.equal(acceptedProgram.version, 'pilot-1');
  assert.ok(acceptedProgram.rulesAcceptedAt);
  await pool.query('UPDATE materials SET title=$1 WHERE id=$2', ['Catalogue title changed', acceptedProgram.videos[0].id]);
  await pool.query("UPDATE group_members SET status='INACTIVE' WHERE group_id=$1 AND user_id=ANY($2::uuid[])", [group, [chair.id, coordinator.id]]);
  const archived = (await expectStatus(call('GET', menu, first.id), 200)).orientation.program;
  assert.equal(archived.canStudy, false);
  assert.equal(archived.version, 'pilot-1');
  assert.equal(archived.rulesText, 'Sürümlü test sorumlulukları.');
  assert.equal(archived.rulesAcceptedAt, acceptedProgram.rulesAcceptedAt);
  assert.ok(archived.videos.every(video => !video.playback));
  const receiptFields = ({ url, playback, ...video }) => video;
  assert.deepEqual(archived.videos.map(receiptFields), acceptedProgram.videos.map(receiptFields));
  await pool.query("UPDATE group_members SET status='ACTIVE' WHERE group_id=$1 AND user_id=ANY($2::uuid[])", [group, [chair.id, coordinator.id]]);
  assert.deepEqual(await readCourseHistory(), courseHistoryBeforeOrientation);
  const memberJourney = await checkStage(chair, 'First member', 'MEMBER');
  const approvedDegreeRow = (await readDegreeReview()).members.find(member => member.offerId === offer);
  assert.equal(approvedDegreeRow.status, 'MEMBER');
  assert.equal(approvedDegreeRow.degree, 'I');
  assert.equal(new Date(approvedDegreeRow.approvedAt).toISOString(), closures[0].approvedAt);
  assert.equal(memberJourney.reviewOfferId, offer);
  assert.deepEqual(memberJourney.events.slice(-4).map(event => event.kind), [
    'ORIENTATION_VIDEOS_DECLARED', 'RULES_ACCEPTED', 'CHAIR_REVIEW_NOTIFIED', 'MEMBER',
  ]);
  const times = memberJourney.events.map(event => Date.parse(event.at));
  assert.deepEqual(times, times.toSorted((left, right) => left - right));
  assert.equal(new Date(memberJourney.events.at(-1).at).toISOString(), closures[0].approvedAt);
  await pool.query("UPDATE users SET role='ADMIN' WHERE id=$1", [first.id]);
  assert.equal((await expectStatus(call('GET', menu, first.id), 200)).orientation, null);
  assert.ok(!(await readDegreeReview()).members.some(member => member.offerId === offer));
  await pool.query("UPDATE users SET role='MEMBER' WHERE id=$1", [first.id]);
  assert.equal((await expectStatus(call('GET', menu, outsider.id), 200)).orientation, null);
  await expectStatus(acceptRules(first), 409);
  assert.equal((await expectStatus(call('GET', review, chair.id), 200)).evidence.feedbackReviewed, true);
  assert.equal((await pool.query('SELECT approved_by FROM membership_orientation_approvals WHERE offer_id=$1', [offer])).rows[0].approved_by, chair.id);
  await expectStatus(scheduleFollowUp(coordinator, { startAt: new Date(Date.now() + 144000000).toISOString() }), 409);

  const secondVisit = await grantAndVisit(admin, second);
  await expectStatus(verify(chair.id, secondVisit), 200);
  const secondOffer = (await expectStatus(approve(chair.id, secondVisit), 200)).offerId;
  await expectStatus(accept(second.id, secondOffer), 200);
  const thirdVisit = await grantAndVisit(chair, third);
  await expectStatus(verify(chair.id, thirdVisit), 200);
  const thirdOffer = (await expectStatus(approve(chair.id, thirdVisit), 200)).offerId;
  await expectStatus(accept(third.id, thirdOffer), 200);
  const secondPayment = await expectStatus(pay(second.id, secondOffer), 200);
  await expectStatus(pay(third.id, thirdOffer), 409);
  await pool.query("UPDATE groups SET status='DRAFT' WHERE id=$1", [group]);
  settle(secondPayment.invoiceId);
  const blocked = await expectStatus(status(second.id, secondPayment), 200);
  assert.equal(blocked.membershipActivation.status, 'BLOCKED');
  const secondApproval = '/groups/' + group + '/membership-approvals?visit=' + secondVisit;
  assert.equal((await expectStatus(call('GET', secondApproval, chair.id), 200)).visits[0].offer_status, 'ACTIVATION_REVIEW');
  assert.equal(blocked.paymentVerified, true);
  const candidatePayment = { invoiceId: secondPayment.invoiceId, groupName: 'Pilot group', plan: '4_MONTHS', amount: blocked.amount };
  assert.deepEqual((await offerState(second)).blockedPayment, candidatePayment);
  await pool.query('UPDATE membership_offers SET revoked_at=now() WHERE id=$1', [secondOffer]);
  try {
    const revokedOffer = await call('GET', '/membership/offer', second.id);
    assert.equal(revokedOffer.headers.get('cache-control'), 'private, no-store');
    const revokedState = await expectStatus(Promise.resolve(revokedOffer), 200);
    assert.equal(revokedState.offer, null);
    assert.equal(revokedState.offerClosed, true);
    assert.deepEqual(revokedState.blockedPayment, candidatePayment);
    assert.equal(revokedState.pendingPayment, undefined);
    assert.equal((await expectStatus(call('GET', '/membership/offer?userId=' + second.id, third.id), 200)).blockedPayment, undefined);
    await expectStatus(call('GET', '/tickets', second.id), 200);
  } finally {
    await pool.query('UPDATE membership_offers SET revoked_at=NULL WHERE id=$1', [secondOffer]);
  }
  const blockedJourney = await checkStage(admin, 'Second member', 'ACTIVATION_BLOCKED');
  assert.equal(blockedJourney.activationReason, 'Grup aktif değil.');
  assert.ok(blockedJourney.events.some(event => event.kind === 'PAYMENT_CONFIRMED'));
  const blockedAt = blockedJourney.events.find(event => event.kind === 'ACTIVATION_BLOCKED').at;
  assert.ok(Number.isFinite(Date.parse(blockedAt)));
  const reviewDirectory = '/admin/membership-records';
  const reviewNoticeTitle = 'Ödemesi doğrulanan üyelik inceleme bekliyor';
  const reviewQueueResponse = await call('GET', reviewDirectory, admin.id);
  assert.equal(reviewQueueResponse.headers.get('cache-control'), 'private, no-store');
  const reviewQueueRows = (await expectStatus(Promise.resolve(reviewQueueResponse), 200)).paymentReviews;
  assert.equal(reviewQueueRows.length, 1);
  assert.deepEqual({ ...reviewQueueRows[0], amount: Number(reviewQueueRows[0].amount) }, {
    id: secondPayment.invoiceId, user_id: second.id, amount: blocked.amount,
    review_at: new Date(blockedAt).toISOString(), kind: 'ACTIVATION_BLOCKED', group_name: 'Pilot group', reason: 'Grup aktif değil.',
  });
  const exactReviewPath = reviewDirectory + '?paymentReview=' + encodeURIComponent(secondPayment.invoiceId);
  const exactReview = await expectStatus(call('GET', exactReviewPath, admin.id), 200);
  assert.deepEqual(exactReview.paymentReviews, reviewQueueRows);
  assert.deepEqual(exactReview.accounts.map(account => account.id), [second.id]);
  assert.equal((await expectStatus(call('GET', reviewDirectory + '?paymentReview=INV-unknown', admin.id), 200)).paymentReviews.length, 0);
  await expectStatus(call('GET', reviewDirectory + '?paymentReview=pay%2F1', admin.id), 400);
  await expectStatus(call('GET', exactReviewPath + '&paymentReview=INV-other', admin.id), 400);
  const queueView = reviewDirectory + '?view=payment-reviews';
  const focusQueue = queueView + '&paymentReview=' + encodeURIComponent(secondPayment.invoiceId);
  await pool.query(`INSERT INTO payment_transactions(merchant_oid,user_id,plan_id,amount,status,action_type,membership_review_at)
    SELECT 'queue-page-'||lpad(n::text,3,'0')||CASE WHEN n=100 THEN '_legacy' ELSE '' END,
      $1,'4_MONTHS',100,'SUCCESS','membership',$2::timestamptz+interval '1 second'
    FROM generate_series(1,101) n`, [previous.id, blockedAt]);
  try {
    const firstPageResponse = await call('GET', queueView, admin.id);
    assert.equal(firstPageResponse.headers.get('cache-control'), 'private, no-store');
    const firstPage = await expectStatus(Promise.resolve(firstPageResponse), 200);
    assert.equal(firstPage.ownerId, admin.id);
    assert.equal(firstPage.accounts, undefined);
    assert.equal(firstPage.reviews.length, 100);
    assert.equal(firstPage.reviews[0].id, 'queue-page-001');
    assert.equal(firstPage.next, 'queue-page-100_legacy');
    const laterPagePath = queueView + '&after=' + firstPage.next;
    const laterPage = await expectStatus(call('GET', laterPagePath, admin.id), 200);
    assert.deepEqual(laterPage.reviews.map(item => item.id), ['queue-page-101', secondPayment.invoiceId]);
    assert.equal(laterPage.reviews[1].account_name, 'Second member');
    assert.equal(laterPage.next, null);
    const focusedPage = await expectStatus(call('GET', focusQueue, admin.id), 200);
    assert.deepEqual(focusedPage.reviews, laterPage.reviews.slice(1));
    assert.deepEqual((await expectStatus(call('GET', reviewDirectory + '?view=accounts', admin.id), 200)).paymentReviews, []);
    await expectStatus(call('GET', laterPagePath, chair.id), 403);
    await expectStatus(call('GET', queueView + '&after=unknown', admin.id), 400);
    await expectStatus(call('GET', focusQueue + '&after=' + firstPage.next, admin.id), 400);
  } finally {
    await pool.query("DELETE FROM payment_transactions WHERE merchant_oid LIKE 'queue-page-%'");
  }
  for (const actor of [second, coordinator, chair]) {
    await expectStatus(call('GET', reviewDirectory, actor.id), 403);
    await expectStatus(call('GET', exactReviewPath, actor.id), 403);
    assert.deepEqual(await notices(actor, reviewNoticeTitle), []);
  }
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [admin.id]);
  await expectStatus(call('GET', reviewDirectory, admin.id), 403);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [admin.id]);
  assert.equal((await expectStatus(status(second.id, secondPayment), 200)).membershipActivation.status, 'BLOCKED');
  const blockedNotices = await notices(admin, reviewNoticeTitle);
  assert.equal(blockedNotices.length, 1);
  assert.equal(blockedNotices[0].action_url, exactReviewPath + '#payment-reviews');
  assert.equal((await checkStage(admin, 'Second member', 'ACTIVATION_BLOCKED')).events.find(event => event.kind === 'ACTIVATION_BLOCKED').at, blockedAt);
  assert.ok(!blockedJourney.events.some(event => event.kind === 'NEW_MEMBER'));
  const blockedFunnel = { granted: 3, booked: 3, visited: 3, offered: 3, accepted: 3, paid: 2, activated: 1, approved: 1 };
  assert.deepEqual((await expectStatus(journey(admin), 200)).funnel.totals, blockedFunnel);
  assert.equal((await pool.query('SELECT status FROM payment_transactions WHERE merchant_oid=$1', [secondPayment.invoiceId])).rows[0].status, 'SUCCESS');
  await pool.query("UPDATE groups SET status='ACTIVE' WHERE id=$1", [group]);
  assert.equal((await expectStatus(status(second.id, secondPayment), 200)).membershipActivation.status, 'NEW_MEMBER');
  assert.equal((await offerState(second)).blockedPayment, undefined);
  assert.deepEqual((await expectStatus(call('GET', reviewDirectory, admin.id), 200)).paymentReviews, []);
  assert.deepEqual((await expectStatus(call('GET', focusQueue, admin.id), 200)).reviews, []);
  assert.deepEqual((await expectStatus(call('GET', queueView + '&after=' + secondPayment.invoiceId, admin.id), 200)).reviews, []);
  const closedReview = await expectStatus(call('GET', exactReviewPath, admin.id), 200);
  assert.deepEqual(closedReview.paymentReviews, []);
  assert.deepEqual(closedReview.accounts, []);
  const recovered = await checkStage(chair, 'Second member', 'NEW_MEMBER');
  assert.equal((await expectStatus(call('GET', secondApproval, chair.id), 200)).visits[0].offer_status, 'ACTIVATED');
  assert.equal(recovered.activationReason, null);
  assert.equal(recovered.events.find(event => event.kind === 'ACTIVATION_BLOCKED').at, blockedAt);

  const secondTask = '/membership/intro-tasks/' + secondOffer;
  const secondInput = { startAt, phoneConfirmed: true };
  const secondIntro = await expectStatus(call('POST', secondTask + '/schedule', coordinator.id, { ...secondInput, hostId: coordinator.id }), 200);
  await pool.query('UPDATE one_to_ones SET meeting_date=(SELECT activated_at FROM membership_offers WHERE id=$2) WHERE id=$1',
    [secondIntro.meetingId, secondOffer]);
  await expectStatus(call('POST', secondTask + '/complete', coordinator.id, { trainingDelivered: false }), 200);
  for (const operator of [coordinator, chair, admin]) {
    const queue = (await expectStatus(tasks(operator), 200)).tasks;
    assert.deepEqual(queue.map(task => task.id), [secondOffer]);
    assert.equal(queue[0].pending_followups, 0);
    assert.equal(queue[0].remaining_required_birebirs, 1);
  }
  for (const participant of [second, outsider]) {
    assert.deepEqual((await expectStatus(tasks(participant), 200)).tasks, []);
  }
  const secondFollow = await expectStatus(call('POST', secondTask + '/follow-ups', coordinator.id, { ...secondInput, hostId: chair.id }), 200);
  const { rows: [{ meeting_date: secondMeetingDate }] } = await pool.query(
    'UPDATE one_to_ones SET meeting_date=now() WHERE id=$1 RETURNING meeting_date', [secondFollow.meetingId]);
  const secondCompletion = await expectStatus(call('POST', secondTask + '/follow-ups/' + secondFollow.meetingId + '/complete', chair.id), 200);
  const secondRecord = await expectStatus(call('GET', secondTask, coordinator.id), 200);
  assert.deepEqual(secondRecord.followUps, [{
    id: secondFollow.meetingId, host_name: 'Group president', scheduled_for: secondMeetingDate.toISOString(),
    completed_at: secondCompletion.completedAt, scheduled_by_name: 'Coordinator',
    completed_by_name: 'Group president', training_contributor_name: null,
  }]);
  assert.deepEqual((await expectStatus(tasks(coordinator), 200)).tasks, []);
  assert.equal((await expectStatus(completeProfile(second), 403)).code, 'PROFILE_CONSENT_REQUIRED');
  await expectStatus(consentToProfile(second), 200);
  await expectStatus(completeProfile(second), 200);
  for (const videoId of introVideos) await expectStatus(watch(second, videoId, 'pilot-2'), 200);
  assert.equal((await notices(chair, readyTitle)).length, 1);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair.id]);
  await expectStatus(acceptRules(second, 'pilot-2'), 200);
  assert.equal((await pool.query('SELECT review_notified_at FROM membership_orientation_records WHERE offer_id=$1',
    [secondOffer])).rows[0].review_notified_at, null);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair.id]);
  await Promise.all([acceptRules(second, 'pilot-2'), acceptRules(second, 'pilot-2')].map(result => expectStatus(result, 200)));
  assert.equal((await notices(chair, readyTitle)).filter(notice => notice.action_url.endsWith(secondOffer)).length, 1);

  await pool.query(`WITH candidates AS (
    INSERT INTO users(id,name,email,profession,account_status,role)
    SELECT id,'Pagination '||number,id||'@example.invalid','Fixture field','PENDING','MEMBER'
    FROM (SELECT generate_series(1,24) AS number,gen_random_uuid() AS id) fixture RETURNING id
  ) INSERT INTO membership_visit_rights(user_id,group_id,granted_at)
    SELECT id,$1,now()-interval '10 minutes' FROM candidates`, [group]);
  const page1 = await expectStatus(journey(chair), 200);
  const page2 = await expectStatus(journey(chair, group, '?after=' + page1.next), 200);
  assert.equal(page1.rows.length, 25);
  assert.equal(page2.rows.length, 2);
  assert.equal(page2.next, null);
  assert.equal(new Set([...page1.rows, ...page2.rows].map(row => row.id)).size, 27);
  assert.deepEqual(page1.funnel.totals, { ...blockedFunnel, granted: 27, activated: 2 });
  assert.deepEqual(page2.funnel, page1.funnel);
  assert.deepEqual((await expectStatus(journey(admin, otherGroup), 200)).funnel.totals, zeroFunnel);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair.id]);
  await expectStatus(journey(chair), 403);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=$1", [chair.id]);
  await expectStatus(viewBusinessProfile(second, first), 403);
  await expectStatus(call('PUT', '/business-profile/visibility', first.id, { isPublicToGroup: true }), 200);
  const sharedProfile = (await expectStatus(viewBusinessProfile(second, first), 200)).profile;
  assert.deepEqual(Object.keys(sharedProfile).sort(), ['answers', 'isPublicToGroup', 'status']);
  assert.equal(sharedProfile.status, 'completed');
  assert.equal(gatewayPayments.size, 3);
  const { rows: [socialEvent] } = await pool.query(`INSERT INTO events(title,start_at,end_at,created_by,is_public,type,status,price,generate_tickets)
    VALUES('Pilot public pricing',now()+interval '1 day',now()+interval '25 hours',$1,true,'social','PUBLISHED',100,true)
    RETURNING id`, [admin.id]);
  const { rows: [closedEvent] } = await pool.query(`INSERT INTO events(title,start_at,created_by,is_public,type,status,price,group_id)
    VALUES('Historical closed meeting',now()+interval '1 day',$1,false,'meeting','PUBLISHED',100,$2)
    RETURNING id`, [admin.id, otherGroup]);
  const privateGroupEvents = '/groups/' + otherGroup + '/events';
  assert.ok(!(await expectStatus(call('GET', privateGroupEvents, previous.id), 200)).some(row => row.id === closedEvent.id));
  assert.ok((await expectStatus(call('GET', privateGroupEvents, admin.id), 200)).some(row => row.id === closedEvent.id));
  const eventPath = '/events/' + socialEvent.id;
  const historicalQuote = await expectStatus(call('GET', eventPath, previous.id), 200);
  assert.equal(historicalQuote.has_member_ticket_privilege, false);
  assert.equal(historicalQuote.effective_price, 100);
  assert.equal((await expectStatus(call('GET', '/events', previous.id), 200))
    .find(event => event.id === socialEvent.id).effective_price, 100);
  const pilotQuote = await expectStatus(call('GET', eventPath, first.id), 200);
  assert.equal(pilotQuote.has_member_ticket_privilege, true);
  assert.equal(pilotQuote.effective_price, 50);
  assert.equal((await expectStatus(call('POST', eventPath + '/register', previous.id, {}), 200)).effective_price, 100);
  assert.equal((await expectStatus(call('POST', eventPath + '/register', first.id, {}), 200)).effective_price, 50);
  await expectStatus(call('GET', '/events/' + closedEvent.id, previous.id), 404);
  await expectStatus(call('POST', '/events/' + closedEvent.id + '/register', previous.id, {}), 403);
  const eventPayment = (actor, eventId, total, quantity = 1, visitor = false) =>
    call('POST', '/payment/pay', actor.id, {
      requestKey: randomUUID(), cardNumber: '1111111111111111', cardHolderName: 'Synthetic Card',
      expiryMonth: '12', expiryYear: '2032', cvv: '111', total,
      action: visitor ? { type: 'visitor_registration', data: { event_id: eventId, quantity, name: 'Fixture guest', email: 'fixture-guest@example.invalid' } }
        : { type: 'event_registration', data: { event_id: eventId, quantity } },
    });
  const rejectedQuote = await expectStatus(eventPayment(previous, socialEvent.id, 50), 400);
  assert.equal(rejectedQuote.code, 'EVENT_PRICE_CHANGED');
  await expectStatus(eventPayment(previous, closedEvent.id, 100), 403);
  await expectStatus(eventPayment(previous, socialEvent.id, 100, 2, true), 400);
  await expectStatus(eventPayment(first, socialEvent.id, 100, 2), 400);
  assert.equal(gatewayPayments.size, 3);
  const publicPayment = await expectStatus(eventPayment(previous, socialEvent.id, 100), 200);
  settle(publicPayment.invoiceId);
  assert.equal((await expectStatus(status(previous.id, publicPayment), 200)).status, 'SUCCESS');
  const mixedPayment = await expectStatus(eventPayment(first, socialEvent.id, 150, 2), 200);
  assert.equal(gatewayPayments.size, 5);
  settle(mixedPayment.invoiceId);
  assert.equal((await expectStatus(status(first.id, mixedPayment), 200)).status, 'SUCCESS');
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM event_tickets WHERE event_id=$1 AND user_id=$2 AND payment_status='PAID'",
    [socialEvent.id, first.id])).rows[0].count, 2);
  await pool.query("UPDATE group_members SET status='INACTIVE' WHERE user_id=$1 AND group_id=$2", [first.id, group]);
  assert.equal((await checkStage(chair, 'First member', 'MEMBER')).reviewOfferId, undefined);
  assert.ok(!(await readDegreeReview()).members.some(member => member.offerId === offer));
  await expectStatus(call('GET', review, chair.id), 404);
  assert.equal((await expectStatus(call('GET', eventPath, first.id), 200)).effective_price, 50);
  await pool.query("UPDATE group_members SET status='ACTIVE' WHERE user_id=$1 AND group_id=$2", [first.id, group]);
  await pool.query("UPDATE membership_offers SET expires_at=now()-interval '1 second' WHERE id=$1", [thirdOffer]);
  const closedOffer = await expectStatus(call('GET', '/membership/offer', third.id), 200);
  assert.equal(closedOffer.offer, null);
  assert.equal(closedOffer.offerClosed, true);
  assert.equal(closedOffer.visitRight.visit_status, 'ATTENDED');
  const closedTimeline = await checkStage(admin, 'Competing member', 'OFFER_ENDED');
  assert.ok(Number.isFinite(Date.parse(closedTimeline.events.find(event => event.kind === 'OFFER_ENDED').at)));
  await pool.query('UPDATE membership_offers SET issued_at=NULL WHERE id=$1', [thirdOffer]);
  const oldTimeline = await checkStage(admin, 'Competing member', 'OFFER_ENDED');
  assert.deepEqual(oldTimeline.events.find(event => event.kind === 'OFFER_ISSUED'), { kind: 'OFFER_ISSUED', at: null });
  assert.ok(!(await expectStatus(call('GET', '/membership/offer', first.id), 200)).offerClosed);

  const readOrientation = async actor => (await expectStatus(call('GET', menu, actor.id), 200)).orientation;
  const noContributions = { count: 0, lastCompletedAt: null };
  assert.deepEqual((await readOrientation(first)).trainingContribution, noContributions);
  assert.equal(await readOrientation(coordinator), null);
  const trainee = await createUser('Training contribution member', 'Training fixture field');
  const traineeVisit = await grantAndVisit(admin, trainee);
  await expectStatus(verify(chair.id, traineeVisit), 200);
  const traineeOffer = (await expectStatus(approve(chair.id, traineeVisit), 200)).offerId;
  await expectStatus(accept(trainee.id, traineeOffer), 200);
  const traineePayment = await expectStatus(pay(trainee.id, traineeOffer), 200);
  await pool.query('UPDATE users SET group_title=NULL WHERE id=$1', [coordinator.id]);
  settle(traineePayment.invoiceId);
  assert.equal((await expectStatus(status(trainee.id, traineePayment), 200)).membershipActivation.status, 'NEW_MEMBER');
  const traineeTask = '/membership/intro-tasks/' + traineeOffer;
  const training = await expectStatus(call('POST', traineeTask + '/schedule', chair.id, {
    hostId: first.id, startAt: new Date(Date.now() + 86400000).toISOString(), phoneConfirmed: true,
  }), 200);
  await pool.query("UPDATE users SET group_title='ONE_TO_ONE_COORD' WHERE id=$1", [coordinator.id]);
  assert.deepEqual((await readOrientation(first)).trainingContribution, noContributions);
  const { rows: [{ meeting_date: trainingMeetingDate }] } = await pool.query(
    'UPDATE one_to_ones SET meeting_date=(SELECT activated_at FROM membership_offers WHERE id=$2) WHERE id=$1 RETURNING meeting_date',
    [training.meetingId, traineeOffer]);
  await expectStatus(call('POST', traineeTask + '/complete', admin.id, { trainingDelivered: true }), 200);
  const recordedTraining = await Promise.all([admin, chair, admin].map(actor =>
    expectStatus(call('POST', traineeTask + '/complete', actor.id, { trainingDelivered: true }), 200)));
  assert.ok(recordedTraining.every(result => result.trainingContributorId === first.id
    && result.completedAt === recordedTraining[0].completedAt));
  const firstRecord = (await expectStatus(call('GET', traineeTask, chair.id), 200)).firstMeeting;
  assert.deepEqual(firstRecord, {
    id: training.meetingId, host_name: 'First member', scheduled_for: trainingMeetingDate.toISOString(),
    completed_at: recordedTraining[0].completedAt, scheduled_by_name: 'Group president',
    completed_by_name: 'Administrator', training_contributor_name: 'First member',
  });
  await expectStatus(call('GET', traineeTask, outsider.id), 404);
  assert.deepEqual((await readOrientation(first)).trainingContribution, {
    count: 1, lastCompletedAt: recordedTraining[0].completedAt,
  });
  assert.deepEqual((await readOrientation(trainee)).trainingContribution, noContributions);
  assert.deepEqual((await readOrientation(second)).trainingContribution, noContributions);
  const degreeRows = (await readDegreeReview()).members;
  const trainerRow = degreeRows.find(member => member.offerId === offer);
  assert.equal(trainerRow.trainingContribution.count, 1);
  assert.equal(new Date(trainerRow.trainingContribution.lastCompletedAt).toISOString(), recordedTraining[0].completedAt);
  assert.equal(degreeRows.find(member => member.offerId === traineeOffer).status, 'NEW_MEMBER');
  assert.deepEqual(degreeRows.find(member => member.offerId === traineeOffer).trainingContribution, noContributions);
  const traineePosition = degreeRows.findIndex(member => member.offerId === traineeOffer);
  assert.deepEqual((await readDegreeReview('?cursor=' + traineeOffer)).members, degreeRows.slice(traineePosition + 1));
  assert.equal(await readOrientation(admin), null);
  assert.equal(await readOrientation(chair), null);
  assert.ok((await buildScoreEvents(trainee.id)).some(event => event.sourceId === training.meetingId));
  assert.ok(!(await buildScoreEvents(first.id)).some(event => event.sourceId === training.meetingId));

  if (headlessVideoTitle && switchCourseId) {
    const adminAssignments = '/admin/membership/headless-assignments';
    const myAssignments = '/membership/headless-assignments';
    const targets = '/admin/membership/headless-assignment-targets';
    const assign = (actor, scope, targetId, courseId = switchCourseId) =>
      call('POST', adminAssignments, actor.id, { scope, targetId, courseId });
    const revoke = (actor, assignment) => call('DELETE', adminAssignments + '/' + assignment.id, actor.id);
    const getMine = async (actor, suffix = '') => expectStatus(call('GET', myAssignments + suffix, actor.id), 200);
    const courseIds = async actor => (await getMine(actor)).courses.map(course => course.id);
    const detail = '/' + switchCourseId;
    await expectStatus(call('GET', targets + '?scope=group', chair.id), 403);
    await expectStatus(assign(chair, 'group', group), 403);
    await expectStatus(assign(admin, 'member', previous.id), 404);
    await expectStatus(assign(admin, 'group', group, process.env.E4N_HEADLESS_TEST_DRAFT_COURSE_ID), 404);
    const members = await expectStatus(call('GET', targets + '?scope=member&search=First', admin.id), 200);
    assert.ok(members.targets.some(target => target.id === first.id));
    const former = await expectStatus(call('GET', targets + '?scope=member&search=Previous', admin.id), 200);
    assert.deepEqual(former.targets, []);
    await expectStatus(call('GET', myAssignments + detail, first.id), 404);

    const differentGroup = await expectStatus(assign(admin, 'group', otherGroup), 200);
    assert.deepEqual(await courseIds(first), []);
    assert.deepEqual(await courseIds(previous), []);
    const individual = await expectStatus(assign(admin, 'member', first.id), 200);
    assert.deepEqual(await courseIds(first), [switchCourseId]);
    assert.deepEqual(await courseIds(second), []);
    const visibleCourse = (await getMine(first, detail)).course;
    assert.ok(visibleCourse.modules.some(module => module.title === 'İş birliği örnekleri'));
    await expectStatus(call('GET', myAssignments + detail, second.id), 404);

    const manualLessonId = process.env.E4N_HEADLESS_TEST_MANUAL_LESSON_ID;
    const learningPath = '/membership/headless-courses/' + switchCourseId;
    const readLesson = (actor, id) => call('GET', learningPath + '/lessons/' + id, actor.id);
    const openLesson = (actor, id) => call('POST', learningPath + '/lessons/' + id + '/open', actor.id);
    const completeLesson = (actor, id) => call('PUT', learningPath + '/lessons/' + id + '/completion', actor.id);
    const getProgram = async actor => (await expectStatus(call('GET', learningPath, actor.id), 200)).course;
    const getLessons = async actor => (await getProgram(actor)).modules.flatMap(module => module.lessons);
    if (manualLessonId) {
      const draftId = process.env.E4N_HEADLESS_TEST_DRAFT_LESSON_ID;
      const viewId = process.env.E4N_HEADLESS_TEST_VIEW_LESSON_ID;
      const outline = await getLessons(first);
      assert.equal(outline.find(item => item.id === manualLessonId).completed, false);
      assert.ok(!outline.some(item => item.id === draftId));
      const { lesson } = await expectStatus(readLesson(first, manualLessonId), 200);
      assert.equal(lesson.canComplete, true);
      assert.ok(lesson.blocks.some(block => block.type === 'heading' && block.text === 'Hazırlık adımları'));
      assert.deepEqual(lesson.resources, [{ url: 'https://example.invalid/rehber', label: 'Ders rehberi' }]);
      await expectStatus(readLesson(first, draftId), 404);
      await expectStatus(readLesson(second, manualLessonId), 404);
      assert.equal((await getProgram(first)).resumeLessonId, null);
      await expectStatus(openLesson(first, draftId), 404);
      await expectStatus(openLesson(second, manualLessonId), 404);
      assert.equal((await expectStatus(openLesson(first, manualLessonId), 200)).lesson.id, manualLessonId);
      assert.equal((await getProgram(first)).resumeLessonId, manualLessonId);
      assert.equal((await getLessons(first)).find(item => item.id === manualLessonId).completed, false);

      const lessonUrl = process.env.HEADLESS_LMS_API_ORIGIN + '/api/courses/' + switchCourseId + '/activities/' + manualLessonId;
      const synchronization = new EventEmitter();
      const originalFetch = globalThis.fetch;
      globalThis.fetch = async (url, options) => {
        if (String(url) === lessonUrl) {
          const proceed = once(synchronization, 'release', { signal: AbortSignal.timeout(5000) });
          synchronization.emit('waiting');
          await proceed;
        }
        return originalFetch(url, options);
      };
      const waiting = once(synchronization, 'waiting', { signal: AbortSignal.timeout(5000) });
      const olderOpen = openLesson(first, manualLessonId);
      try {
        await waiting;
        await expectStatus(openLesson(first, viewId), 200);
      } finally {
        synchronization.emit('release');
        globalThis.fetch = originalFetch;
        await expectStatus(olderOpen, 200);
      }
      assert.equal((await getProgram(first)).resumeLessonId, viewId);

      const outlineUrl = process.env.HEADLESS_LMS_API_ORIGIN + '/api/member/courses/' + switchCourseId + '/activities';
      globalThis.fetch = async (url, options) => {
        const response = await originalFetch(url, options);
        if (String(url) !== outlineUrl || !response.ok) return response;
        const activities = await response.json();
        return Response.json(activities.map(activity => activity.id === viewId
          ? { ...activity, settings: { ...activity.settings, published: false } } : activity));
      };
      try {
        assert.equal((await getProgram(first)).resumeLessonId, null);
      } finally {
        globalThis.fetch = originalFetch;
      }

      await expectStatus(completeLesson(second, manualLessonId), 404);
      await expectStatus(completeLesson(first, viewId), 409);
      const completions = await Promise.all([completeLesson(first, manualLessonId), completeLesson(first, manualLessonId)]
        .map(request => expectStatus(request, 200)));
      assert.ok(completions.every(result => result.completed));
      assert.equal((await getLessons(first)).find(item => item.id === manualLessonId).completed, true);
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_headless_lms_lesson_completions')).rows[0].count, 1);
      assert.equal((await readOrientation(first)).status, 'MEMBER');
    }

    const groupAssignments = await Promise.all([assign(admin, 'group', group), assign(admin, 'group', group)]
      .map(request => expectStatus(request, 200)));
    const shared = groupAssignments[0];
    assert.equal(groupAssignments[1].id, shared.id);
    assert.deepEqual(await courseIds(first), [switchCourseId]);
    assert.deepEqual(await courseIds(second), [switchCourseId]);
    if (manualLessonId) {
      assert.equal((await getProgram(second)).resumeLessonId, null);
      assert.equal((await getLessons(second)).find(item => item.id === manualLessonId).completed, false);
    }
    await pool.query("UPDATE group_members SET status='INACTIVE' WHERE user_id=$1 AND group_id=$2", [second.id, group]);
    assert.deepEqual(await courseIds(second), []);
    await expectStatus(call('GET', myAssignments + detail, second.id), 404);
    await pool.query("UPDATE group_members SET status='ACTIVE' WHERE user_id=$1 AND group_id=$2", [second.id, group]);

    const setCommon = courseId => call('PUT', '/admin/membership/headless-course', admin.id, { courseId });
    await expectStatus(setCommon(switchCourseId), 200);
    assert.deepEqual(await courseIds(first), []);
    if (manualLessonId) {
      assert.equal((await getLessons(first)).find(item => item.id === manualLessonId).completed, true);
      assert.equal((await getProgram(first)).resumeLessonId, process.env.E4N_HEADLESS_TEST_VIEW_LESSON_ID);
      await expectStatus(call('GET', learningPath, previous.id), 404);
    }
    await expectStatus(setCommon(process.env.HEADLESS_LMS_COURSE_ID), 200);
    const activeList = await expectStatus(call('GET', adminAssignments, admin.id), 200);
    assert.ok(activeList.assignments.some(item => item.id === individual.id && item.targetName === 'First member'));

    await expectStatus(revoke(first, shared), 403);
    await expectStatus(revoke(admin, shared), 200);
    await expectStatus(revoke(admin, shared), 200);
    await expectStatus(call('GET', myAssignments + detail, second.id), 404);
    assert.deepEqual(await courseIds(first), [switchCourseId]);
    await expectStatus(revoke(admin, individual), 200);
    await expectStatus(revoke(admin, differentGroup), 200);
    await expectStatus(call('GET', myAssignments + detail, first.id), 404);
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_headless_lms_assignments WHERE revoked_at IS NOT NULL')).rows[0].count, 3);
    if (manualLessonId) {
      await expectStatus(completeLesson(first, manualLessonId), 404);
      await expectStatus(openLesson(first, manualLessonId), 404);
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_headless_lms_lesson_completions')).rows[0].count, 1);
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_headless_lms_course_resume')).rows[0].count, 1);
      console.log('Headless lesson contract PASS: published content, manual completion, user isolation and access revocation');
      console.log('Headless course resume contract PASS: read-only outline, private resume, newer open wins, unpublished lesson fallback and access revocation');
    }
    console.log('Headless course assignment contract PASS: individual and group scope, duplicate protection, revocation and history');

    const authoring = '/admin/membership/headless-authoring/courses';
    if (!process.env.HEADLESS_LMS_AUTHORING_KEY) {
      assert.deepEqual(await expectStatus(call('GET', authoring, admin.id), 200), { enabled: false });
      await expectStatus(call('POST', authoring, admin.id, { title: 'Disabled course' }), 404);
      const { rows: [source] } = await pool.query("INSERT INTO courses(title) VALUES('Legacy read-only preview') RETURNING id");
      const path = '/admin/membership/headless-migration/courses/' + source.id;
      const preview = await expectStatus(call('GET', path, admin.id), 200);
      assert.equal(preview.canCopy, false);
      assert.deepEqual(preview.report.lessons, []);
      await expectStatus(call('POST', path + '/draft', admin.id, {}), 404);
    } else {
      await expectStatus(call('GET', authoring, chair.id), 403);
      await expectStatus(call('POST', authoring, first.id, { title: 'Unauthorized course' }), 403);
      const restrictedAdmin = await createUser('Restricted LMS administrator', 'Fixture', { status: 'RESTRICTED', role: 'ADMIN' });
      await expectStatus(call('GET', authoring, restrictedAdmin.id), 403);
      await expectStatus(call('POST', authoring, admin.id, { title: ' ' }), 400);
      const title = 'E4N metin kursu · sözleşme ' + randomUUID().slice(0, 8);
      const { course: draft } = await expectStatus(call('POST', authoring, admin.id,
        { title, description: 'Yerel içerik provası.' }), 200);
      assert.equal(draft.status, 'draft');
      const coursePath = authoring + '/' + draft.id;
      const publicPath = '/membership/headless-courses/' + draft.id;
      const filter = '?search=' + encodeURIComponent(title);
      const findDraft = async () => (await expectStatus(call('GET', authoring + filter, admin.id), 200)).courses;
      const findPublished = async () => (await expectStatus(call('GET', '/admin/membership/headless-course' + filter, admin.id), 200)).courses;
      const getDraft = async () => (await expectStatus(call('GET', coursePath, admin.id), 200)).course;
      assert.deepEqual((await findDraft()).map(course => course.id), [draft.id]);
      assert.deepEqual(await findPublished(), []);
      await expectStatus(call('GET', publicPath, first.id), 404);
      await expectStatus(assign(admin, 'member', first.id, draft.id), 404);
      assert.equal((await expectStatus(call('PUT', coursePath + '/publication', admin.id), 409)).code, 'HEADLESS_AUTHORING_EMPTY');
      const moduleTitle = 'Üye toplantısına hazırlık';
      await expectStatus(call('POST', coursePath + '/modules', admin.id, { title: moduleTitle }), 200);
      await expectStatus(call('POST', coursePath + '/modules', admin.id, { title: moduleTitle }), 200);
      const { modules } = await getDraft();
      assert.equal(modules.length, 1);
      const [module] = modules;
      const lessonsPath = coursePath + '/modules/' + module.id + '/lessons';
      await expectStatus(call('POST', lessonsPath, chair.id, { title: 'Yetkisiz ders', content: 'Metin' }), 403);
      await expectStatus(call('POST', lessonsPath, admin.id, { title: 'Eksik ders', content: '' }), 400);
      const lessonTitle = 'Görüşmeden önce';
      const body = 'Görüşme konusunu belirleyin.\nİki soru hazırlayın.';
      await expectStatus(call('POST', lessonsPath, admin.id, { title: lessonTitle, content: body }), 200);
      await expectStatus(call('POST', lessonsPath, admin.id, { title: lessonTitle, content: body }), 200);
      const { lessons } = (await getDraft()).modules[0];
      assert.equal(lessons.length, 1);
      const [draftLesson] = lessons;
      assert.equal(draftLesson.content, body);
      const lessonPath = lessonsPath + '/' + draftLesson.id;
      const edited = '## Sorularınızı görüşmeden önce yazın.';
      await expectStatus(call('PUT', lessonPath, admin.id, { title: lessonTitle, content: edited, revision: draftLesson.revision }), 200);
      await expectStatus(call('PUT', lessonPath, admin.id, { title: lessonTitle, content: edited, revision: draftLesson.revision }), 200);
      assert.equal((await expectStatus(call('PUT', lessonPath, admin.id,
        { title: lessonTitle, content: 'Eski sekmenin içeriği.', revision: draftLesson.revision }), 409)).code, 'HEADLESS_AUTHORING_STALE');
      assert.equal((await getDraft()).modules[0].lessons[0].content, edited);
      assert.equal((await getDraft()).modules[0].lessons[0].format, 'text');
      const guide = {
        title: 'Toplantı rehberi',
        content: '## Toplantı kuralları\r\nGenel hazırlık\r\n- Saati doğrulayın\r\n- Not defterinizi açın\r\n\r\n1. Konuyu belirleyin\r\n1. Soruyu hazırlayın\r\n<script>görünür metin</script>',
        format: 'structured',
        videoUrl: 'https://youtu.be/YxytUnNFJJE?si=fixture-tracking',
      };
      const canonicalVideo = 'https://www.youtube.com/watch?v=YxytUnNFJJE';
      const directVideo = 'https://example.invalid/egitim.mp4';
      await expectStatus(call('POST', lessonsPath, admin.id, { ...guide, format: 'html' }), 400);
      for (const videoUrl of ['http://example.invalid/egitim.mp4', 'https://example.invalid/egitim.mp4?signature=fixture',
        'https://fixture@example.invalid/egitim.mp4', 'https://example.invalid/egitim.html']) {
        assert.equal((await expectStatus(call('POST', lessonsPath, admin.id, { ...guide, videoUrl }), 400)).code, 'HEADLESS_AUTHORING_VIDEO');
      }
      await expectStatus(call('POST', lessonsPath, admin.id, guide), 200);
      await expectStatus(call('POST', lessonsPath, admin.id, guide), 200);
      const structured = (await getDraft()).modules[0].lessons.filter(item => item.title === guide.title);
      assert.equal(structured.length, 1);
      const [guideDraft] = structured;
      assert.equal(guideDraft.format, 'structured');
      assert.equal(guideDraft.videoUrl, canonicalVideo);
      assert.equal(guideDraft.content, guide.content.replace(/\r\n/g, '\n').replace('1. Soruyu', '2. Soruyu'));
      await expectStatus(call('PUT', lessonsPath + '/' + guideDraft.id, admin.id,
        { title: guide.title, format: guide.format, content: guideDraft.content, revision: guideDraft.revision }), 200);
      const readGuideDraft = async () => (await getDraft()).modules.flatMap(item => item.lessons).find(item => item.id === guideDraft.id);
      assert.equal((await readGuideDraft()).videoUrl, canonicalVideo);
      await expectStatus(call('PUT', lessonsPath + '/' + guideDraft.id, admin.id,
        { ...guide, content: guideDraft.content, revision: (await readGuideDraft()).revision, videoUrl: null }), 200);
      assert.equal((await readGuideDraft()).videoUrl, null);
      await expectStatus(call('PUT', lessonsPath + '/' + guideDraft.id, admin.id,
        { ...guide, content: guideDraft.content, revision: (await readGuideDraft()).revision }), 200);
      await expectStatus(call('POST', coursePath + '/modules', admin.id, { title: 'Toplantı sonrası' }), 200);
      const afterModule = (await getDraft()).modules.find(item => item.title === 'Toplantı sonrası');
      assert.ok(afterModule);
      const changeOrder = (actor, moduleId, currentIds, orderedIds) =>
        call('PUT', coursePath + '/order', actor.id, { moduleId, currentIds, orderedIds });
      const moduleIds = [module.id, afterModule.id];
      const newModuleOrder = moduleIds.toReversed();
      await expectStatus(changeOrder(chair, null, moduleIds, newModuleOrder), 403);
      await expectStatus(changeOrder(admin, null, moduleIds, [module.id, module.id]), 400);
      assert.equal((await expectStatus(changeOrder(admin, null, [module.id], [module.id]), 409)).code, 'HEADLESS_AUTHORING_ORDER_STALE');
      await expectStatus(changeOrder(admin, null, moduleIds, newModuleOrder), 200);
      await expectStatus(changeOrder(admin, null, moduleIds, newModuleOrder), 200);
      const lessonIds = [draftLesson.id, guideDraft.id];
      const newLessonOrder = lessonIds.toReversed();
      await expectStatus(changeOrder(admin, 'other-module', lessonIds, newLessonOrder), 404);
      await expectStatus(changeOrder(admin, afterModule.id, lessonIds, newLessonOrder), 409);
      await expectStatus(changeOrder(admin, module.id, lessonIds, newLessonOrder), 200);
      const reordered = (await getDraft()).modules;
      assert.deepEqual(reordered.map(item => item.id), newModuleOrder);
      assert.deepEqual(reordered[1].lessons.map(item => item.id), newLessonOrder);
      const directPath = coursePath + '/modules/' + afterModule.id + '/lessons';
      const directDraft = { title: 'Video ile hazırlık', content: '', format: 'structured', videoUrl: directVideo };
      await expectStatus(call('POST', directPath, admin.id, directDraft), 200);
      const onlyVideo = (await getDraft()).modules[0].lessons.find(item => item.title === directDraft.title);
      assert.equal(onlyVideo.content, '');
      assert.equal(onlyVideo.videoUrl, directVideo);
      await expectStatus(call('PUT', directPath + '/' + onlyVideo.id, admin.id,
        { ...directDraft, revision: onlyVideo.revision, videoUrl: null }), 400);
      const { catalogueReader, courseWriter } = await import('../src/headless-lms-course.js');
      await courseWriter()('/api/courses/' + draft.id + '/modules/' + afterModule.id + '/activities', 'POST', {
        settings: { title: 'Üyeye kapalı ders', published: false, completion: 'manual' },
      });
      const hiddenLesson = (await getDraft()).modules[0].lessons.find(item => item.title === 'Üyeye kapalı ders');
      assert.equal(hiddenLesson?.previewable, false);
      assert.equal(reordered[1].lessons.find(item => item.id === guideDraft.id).previewable, true);
      const previewLesson = (actor, lessonId = guideDraft.id) =>
        call('GET', coursePath + '/lessons/' + lessonId + '/preview', actor?.id);
      await expectStatus(previewLesson(undefined), 401);
      await expectStatus(previewLesson(chair), 403);
      await expectStatus(previewLesson(first), 403);
      await expectStatus(previewLesson(admin, hiddenLesson.id), 404);
      await expectStatus(previewLesson(admin, 'unknown-lesson'), 404);
      const progressInDraft = async () => (await pool.query(`SELECT
        (SELECT count(*)::int FROM membership_headless_lms_course_resume WHERE course_id=$1) AS resume,
        (SELECT count(*)::int FROM membership_headless_lms_lesson_completions WHERE course_id=$1) AS completions`, [draft.id])).rows[0];
      const previewResponse = await previewLesson(admin);
      assert.equal(previewResponse.headers.get('cache-control'), 'private, no-store');
      const { lesson: previewedGuide } = await expectStatus(Promise.resolve(previewResponse), 200);
      assert.deepEqual(await progressInDraft(), { resume: 0, completions: 0 });
      await expectStatus(call('GET', publicPath + '/lessons/' + guideDraft.id, first.id), 404);
      await expectStatus(call('PUT', coursePath + '/publication', chair.id), 403);
      assert.equal((await expectStatus(call('PUT', coursePath + '/publication', admin.id), 200)).course.status, 'published');
      await expectStatus(call('PUT', coursePath + '/publication', admin.id), 200);
      await expectStatus(call('POST', coursePath + '/modules', admin.id, { title: 'Yayın sonrası modül' }), 409);
      await expectStatus(changeOrder(admin, null, newModuleOrder, moduleIds), 409);
      await expectStatus(previewLesson(admin), 409);
      await expectStatus(call('PUT', lessonPath, admin.id, { title: lessonTitle, content: body, revision: draftLesson.revision }), 409);
      assert.deepEqual(await findDraft(), []);
      assert.deepEqual((await findPublished()).map(course => course.id), [draft.id]);
      await expectStatus(call('GET', publicPath, first.id), 404);
      await expectStatus(assign(admin, 'member', first.id, draft.id), 200);
      await expectStatus(call('GET', publicPath, second.id), 404);
      const { course: memberProgram } = await expectStatus(call('GET', publicPath, first.id), 200);
      assert.deepEqual(memberProgram.modules.map(item => item.id), newModuleOrder);
      assert.deepEqual(memberProgram.modules[1].lessons.map(item => item.id), newLessonOrder);
      const { lesson } = await expectStatus(call('GET', publicPath + '/lessons/' + draftLesson.id, first.id), 200);
      assert.ok(lesson.canComplete);
      assert.deepEqual(lesson.blocks, [{ type: 'paragraph', text: edited }]);
      const { lesson: publishedGuide } = await expectStatus(call('GET', publicPath + '/lessons/' + guideDraft.id, first.id), 200);
      assert.deepEqual({ ...previewedGuide, documents: [] }, publishedGuide);
      assert.deepEqual(publishedGuide.blocks, [
        { type: 'heading', text: 'Toplantı kuralları' },
        { type: 'paragraph', text: 'Genel hazırlık' },
        { type: 'list', items: ['Saati doğrulayın', 'Not defterinizi açın'] },
        { type: 'ordered-list', items: ['Konuyu belirleyin', 'Soruyu hazırlayın'] },
        { type: 'paragraph', text: '<script>görünür metin</script>' },
      ]);
      assert.deepEqual(publishedGuide.documents, []);
      assert.deepEqual(publishedGuide.resources, [{ url: canonicalVideo, label: 'Videoyu aç' }]);
      assert.deepEqual(publishedGuide.videos, [{
        url: canonicalVideo, playback: { type: 'youtube', src: 'https://www.youtube.com/embed/YxytUnNFJJE' },
      }]);
      assert.equal(publishedGuide.canComplete, true);
      await expectStatus(call('PUT', publicPath + '/lessons/' + guideDraft.id + '/completion', first.id), 200);
      const { lesson: publishedVideo } = await expectStatus(call('GET', publicPath + '/lessons/' + onlyVideo.id, first.id), 200);
      assert.deepEqual(publishedVideo.blocks, []);
      assert.deepEqual(publishedVideo.resources, [{ url: directVideo, label: 'Videoyu aç' }]);
      assert.deepEqual(publishedVideo.videos, [{ url: directVideo, playback: { type: 'video', src: directVideo } }]);
      assert.equal(publishedVideo.canComplete, true);
      const choicePath = '/admin/membership/headless-course';
      const { selectedCourseId: previousChoice } = await expectStatus(call('GET', choicePath, admin.id), 200);
      await expectStatus(call('PUT', choicePath, admin.id, { courseId: draft.id }), 200);
      try {
        const { materials } = await expectStatus(call('GET', adminProgram, admin.id), 200);
        assert.deepEqual(materials.filter(item => item.source === 'headless').map(item => [item.title, item.url, item.playback.type]).sort(),
          [[directDraft.title, directVideo, 'video'], [guide.title, canonicalVideo, 'youtube']].sort());
      } finally {
        await expectStatus(call('PUT', choicePath, admin.id, { courseId: previousChoice }), 200);
      }
      console.log('Headless lesson video contract PASS: validated URLs, optional text, edits and removal, preview and orientation catalogue');
      console.log('Headless lesson text contract PASS: structured blocks, draft round trip, safe text and existing plain lessons');
      console.log('Headless course order contract PASS: admin draft changes, complete order, stale protection, repeat requests and member outline');
      console.log('Headless draft preview contract PASS: private draft access, visible lessons only, member content parity and no progress writes');
      console.log('Headless authoring contract PASS: admin scope, draft edits, revision conflicts, publication and assigned member reading');

      const unique = randomUUID().slice(0, 8);
      const { rows: [legacy] } = await pool.query(
        "INSERT INTO courses (title,status,created_by) VALUES($1,'ACTIVE',$2) RETURNING id", ['Eski kurs ' + unique, admin.id]);
      const { rows: legacyLessons } = await pool.query(`INSERT INTO lessons(course_id,title,order_index)
        SELECT $1,'Eski ders ' || seq,seq FROM generate_series(1,10) seq RETURNING id,order_index`, [legacy.id]);
      const firstLesson = legacyLessons.find(item => item.order_index === 1);
      const exam = (await pool.query("INSERT INTO exams(course_id,title) VALUES($1,'Eski sınav') RETURNING id", [legacy.id])).rows[0];
      const { rows: [sourceExam] } = await pool.query(
        "INSERT INTO exams(course_id,title,pass_score,duration_minutes) VALUES($1,'Aktarım sınavı',70,12) RETURNING id", [legacy.id]);
      const { rows: sourceQuestions } = await pool.query(`INSERT INTO questions(exam_id,type,question_text,options,correct_answers,score) VALUES
        ($1,'single','İlk soru','["Önce gündem","Plansız görüşme"]','["Önce gündem"]',7),
        ($1,'single','İkinci soru','["Sonraki adımı yaz","Not alma"]','["Sonraki adımı yaz"]',3) RETURNING id,score`, [sourceExam.id]);
      const { rows: [multiSource, alternativeSource] } = await pool.query(`INSERT INTO exams(course_id,title,pass_score,duration_minutes) VALUES
        ($1,'Çok cevaplı aktarım sınavı',60,12),($1,'Alternatif doğru seçenekler sınavı',60,12) RETURNING id,title`, [legacy.id]);
      const { rows: multiQuestions } = await pool.query(`INSERT INTO questions(exam_id,type,question_text,options,correct_answers,score)
        SELECT input,'multi','Görüşme öncesinde neleri hazırlarsınız?',
          '["Özeti hazırla","Soruları yaz","İlgisiz mesaj gönder"]','["Özeti hazırla","Soruları yaz"]',10
        FROM unnest($1::uuid[]) input RETURNING id,exam_id`, [[multiSource.id, alternativeSource.id]]);
      await pool.query('INSERT INTO exam_attempts(exam_id,user_id,score,passed) VALUES($1,$2,90,true)', [exam.id, first.id]);
      await pool.query('INSERT INTO enrollments(course_id,user_id) VALUES($1,$2)', [legacy.id, first.id]);
      await pool.query(`INSERT INTO materials(lesson_id,type,title,url)
        SELECT id,'doc','Kalıcı belge','https://example.invalid/rehber'
        FROM lessons WHERE course_id=$1 AND order_index<10`, [legacy.id]);
      await pool.query(`INSERT INTO materials(lesson_id,type,title,url) VALUES
        ($1,'video','Bağlantılı video','https://www.youtube.com/watch?v=YxytUnNFJJE&t=12'),
        ($1,'doc','İmzalı belge','https://example.invalid/gecici?token=fixture-secret'),
        ($1,'doc','Yerel belge','https://127.0.0.1/yerel'),
        ($1,'doc','Eski HTTP belge','http://example.invalid/rehber')`, [firstLesson.id]);
      const migrationPath = '/admin/membership/headless-migration/courses/' + legacy.id;
      const readMigration = actor => call('GET', migrationPath, actor.id);
      const copy = (actor, draftId, fingerprint) => call('POST', migrationPath + '/draft', actor.id, { draftId, fingerprint });
      await expectStatus(readMigration(chair), 403);
      const preview = await expectStatus(readMigration(admin), 200);
      assert.ok(preview.canCopy);
      const { report } = preview;
      assert.equal(report.transferableLessons, 9);
      assert.equal(report.enrollments, 1);
      assert.equal(report.exams, 4);
      assert.equal(report.attempts, 1);
      assert.deepEqual(report.examChoices.find(choice => choice.id === sourceExam.id),
        { id: sourceExam.id, title: 'Aktarım sınavı', questionCount: 2, canCopy: true, multiQuestionCount: 0 });
      assert.deepEqual(report.examChoices.find(choice => choice.id === multiSource.id),
        { id: multiSource.id, title: multiSource.title, questionCount: 1, canCopy: true, multiQuestionCount: 1 });
      assert.equal(report.examChoices.find(choice => choice.id === exam.id).canCopy, false);
      assert.ok(!JSON.stringify(report).includes('Önce gündem'));
      assert.deepEqual(report.lessons[0], { id: firstLesson.id, title: 'Eski ders 1', transferable: 2, total: 5, review: 3 });
      assert.equal(report.lessons[9].transferable, 0);
      assert.ok(!JSON.stringify(preview).includes('fixture-secret'));
      const { course: destination } = await expectStatus(call('POST', authoring, admin.id,
        { title: 'Eski kurs taslağı ' + unique }), 200);
      const destinationPath = authoring + '/' + destination.id;
      const copyExam = (actor, examId, draftId = destination.id, grading) =>
        call('POST', migrationPath + '/exams', actor.id, { draftId, examId, grading });
      await expectStatus(copyExam(chair, sourceExam.id), 403);
      await expectStatus(copyExam(admin, exam.id), 409);
      await expectStatus(copyExam(admin, sourceExam.id, draft.id), 409);
      const { exam: boundExam } = await expectStatus(copyExam(admin, sourceExam.id), 200);
      assert.deepEqual((await expectStatus(copyExam(admin, sourceExam.id), 200)).exam, boundExam);
      const { exam: multiExam } = await expectStatus(copyExam(admin, multiSource.id, destination.id, 'all'), 200);
      assert.deepEqual((await expectStatus(copyExam(admin, multiSource.id, destination.id, 'all'), 200)).exam, multiExam);
      const conflictingRule = await expectStatus(copyExam(admin, multiSource.id), 409);
      assert.equal(conflictingRule.code, 'HEADLESS_EXAM_GRADING_CONFLICT');
      const { exam: alternativeExam } = await expectStatus(copyExam(admin, alternativeSource.id), 200);
      const boundPath = '/membership/headless-courses/' + destination.id + '/exams/' + boundExam.id;
      await expectStatus(call('GET', boundPath, first.id), 404);
      await expectStatus(copy(first, destination.id, report.fingerprint), 403);
      await expectStatus(copy(admin, draft.id, report.fingerprint), 409);
      await expectStatus(copy(admin, destination.id, '0'.repeat(64)), 409);
      const copied = await expectStatus(copy(admin, destination.id, report.fingerprint), 200);
      assert.deepEqual(copied, { draftId: destination.id, copied: 8, total: 9 });
      assert.equal((await expectStatus(call('GET', destinationPath, admin.id), 200)).course.publicationState, 'incomplete_import');
      assert.equal((await expectStatus(call('PUT', destinationPath + '/publication', admin.id), 409)).code,
        'HEADLESS_AUTHORING_IMPORT_INCOMPLETE');
      const finished = await expectStatus(copy(admin, destination.id, report.fingerprint), 200);
      assert.equal(finished.copied, 9);
      assert.deepEqual(await expectStatus(copy(admin, destination.id, report.fingerprint), 200), finished);
      const confirmedDraft = (await expectStatus(call('GET', destinationPath, admin.id), 200)).course;
      assert.equal(confirmedDraft.publicationState, 'ready');
      assert.equal(confirmedDraft.exams.length, 3);
      assert.deepEqual(confirmedDraft.exams.find(item => item.id === boundExam.id),
        { id: boundExam.id, title: boundExam.title, pass_score: 70, durationMinutes: 12, multiGrading: null, ceuEnabled: false });
      assert.equal(confirmedDraft.exams.find(item => item.id === multiExam.id).multiGrading, 'all');
      assert.equal(confirmedDraft.exams.find(item => item.id === alternativeExam.id).multiGrading, 'legacy');
      const setCredit = (actor, examId, enabled) =>
        call('PUT', destinationPath + '/exams/' + examId + '/ceu', actor.id, { enabled });
      assert.ok(confirmedDraft.exams.every(item => item.ceuEnabled === false));
      await expectStatus(setCredit(chair, multiExam.id, true), 403);
      await expectStatus(setCredit(admin, multiExam.id, 'true'), 400);
      assert.deepEqual((await expectStatus(setCredit(admin, multiExam.id, true), 200)).exam, { id: multiExam.id, ceuEnabled: true });
      await expectStatus(setCredit(admin, alternativeExam.id, true), 200);
      assert.equal(confirmedDraft.modules.length, 1);
      assert.deepEqual(confirmedDraft.modules[0].lessons.map(item => item.title), report.lessons.slice(0, 9).map(item => item.title));
      const [lessonWithFiles, otherLesson] = confirmedDraft.modules[0].lessons;
      const memberCourse = '/membership/headless-courses/' + destination.id;
      const importedPath = memberCourse + '/lessons/' + lessonWithFiles.id;
      const readFile = (actor, id, lessonPath = importedPath) =>
        call('GET', lessonPath + '/documents/' + id + '/download', actor?.id);
      const setFile = (actor, id, attached, lessonId = lessonWithFiles.id) =>
        call('PUT', destinationPath + '/lessons/' + lessonId + '/documents/' + id, actor.id, { attached });
      const pdf = Buffer.from('%PDF-1.4\n% E4N local fixture\n%%EOF\n');
      const uploadFile = async (title, allowedRoles) => {
        const form = new FormData();
        form.set('title', title);
        form.set('category', 'EDUCATION');
        form.set('allowed_roles', JSON.stringify(allowedRoles));
        form.set('requestKey', randomUUID());
        form.set('file', new Blob([pdf], { type: 'application/pdf' }), 'Eğitim.pdf');
        const { document: { id, filename } } = await expectStatus(call('POST', '/documents', admin.id, form), 200);
        return { id, title, filename };
      };
      const sharedFile = await uploadFile('Üye ders belgesi', ['MEMBER']);
      const hiddenFile = await uploadFile('Admin ders belgesi', ['ADMIN']);
      const archivedFile = await uploadFile('Arşivlenecek ders belgesi', []);
      await expectStatus(setFile(chair, sharedFile.id, true), 403);
      await expectStatus(setFile(admin, sharedFile.id, true, 'missing-lesson'), 404);
      await expectStatus(setFile(admin, sharedFile.id, 'true'), 400);
      await expectStatus(setFile(admin, randomUUID(), true), 404);
      assert.deepEqual((await expectStatus(setFile(admin, sharedFile.id, true), 200)).document, sharedFile);
      await expectStatus(setFile(admin, sharedFile.id, true), 200);
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM membership_headless_lms_lesson_documents
        WHERE course_id=$1 AND lesson_id=$2 AND document_id=$3`, [destination.id, lessonWithFiles.id, sharedFile.id])).rows[0].count, 1);
      assert.equal((await expectStatus(setFile(admin, sharedFile.id, false), 200)).document, null);
      assert.deepEqual((await expectStatus(call('GET', destinationPath, admin.id), 200)).course.modules[0].lessons[0].documents, []);
      assert.equal((await call('GET', '/documents/' + sharedFile.id + '/download', admin.id)).status, 200);
      await expectStatus(setFile(admin, sharedFile.id, true), 200);
      await expectStatus(setFile(admin, hiddenFile.id, true), 200);
      await expectStatus(setFile(admin, archivedFile.id, true), 200);
      assert.deepEqual((await expectStatus(call('GET', destinationPath, admin.id), 200)).course.modules[0].lessons[0].documents,
        [sharedFile, hiddenFile, archivedFile]);
      // Give the fixture course eligibility directly so draft publication is checked by the download route.
      const draftAccess = await pool.query(`INSERT INTO membership_headless_lms_assignments
        (course_id,scope,target_id,assigned_by,target_label,course_title)
        VALUES($1,'member',$2,$3,'Local fixture',$4) RETURNING id`, [destination.id, first.id, admin.id, destination.title]);
      assert.equal((await readFile(first, sharedFile.id)).status, 404);
      await expectStatus(revoke(admin, draftAccess.rows[0]), 200);
      await expectStatus(assign(admin, 'member', first.id, destination.id), 404);
      await expectStatus(call('PUT', destinationPath + '/publication', admin.id), 200);
      await expectStatus(setCredit(admin, alternativeExam.id, false), 409);
      await expectStatus(setFile(admin, sharedFile.id, false), 409);
      const finalAssignment = await expectStatus(assign(admin, 'member', first.id, destination.id), 200);
      const importedLesson = (await expectStatus(call('GET', importedPath, first.id), 200)).lesson;
      assert.deepEqual(importedLesson.documents, [sharedFile, archivedFile]);
      assert.equal((await readFile(first, hiddenFile.id)).status, 404);
      assert.equal((await readFile(first, sharedFile.id, memberCourse + '/lessons/' + otherLesson.id)).status, 404);
      assert.equal((await readFile(undefined, sharedFile.id)).status, 401);
      const fileResponse = await readFile(first, sharedFile.id);
      assert.equal(fileResponse.status, 200);
      assert.equal(fileResponse.headers.get('cache-control'), 'private, no-store');
      assert.equal(fileResponse.headers.get('content-type'), 'application/pdf');
      assert.equal(fileResponse.headers.get('x-content-type-options'), 'nosniff');
      assert.match(fileResponse.headers.get('content-disposition'), /filename\*=UTF-8''E%C4%9Fitim\.pdf$/);
      assert.deepEqual(Buffer.from(await fileResponse.arrayBuffer()), pdf);
      assert.equal((await readFile(first, archivedFile.id)).status, 200);
      await expectStatus(call('DELETE', '/documents/' + archivedFile.id, admin.id), 200);
      assert.equal((await readFile(first, archivedFile.id)).status, 404);
      assert.deepEqual((await expectStatus(call('POST', importedPath + '/open', first.id), 200)).lesson.documents, [sharedFile]);
      assert.deepEqual(importedLesson.resources.map(item => item.url).sort(),
        ['https://example.invalid/rehber', 'https://www.youtube.com/watch?v=YxytUnNFJJE'].sort());
      assert.deepEqual((await expectStatus(readMigration(admin), 200)).report, report);
      console.log('Headless legacy migration contract PASS: private preview, portable links, resumable copy, publication gate and source preservation');

      const firstQuestion = sourceQuestions.find(question => question.score === 7).id;
      const secondQuestion = sourceQuestions.find(question => question.score === 3).id;
      const startExam = actor => call('POST', boundPath + '/start', actor.id);
      const readExam = actor => call('GET', boundPath, actor.id);
      const { exam: beforeStart } = await expectStatus(readExam(first), 200);
      assert.equal(beforeStart.durationMinutes, 12);
      assert.equal(beforeStart.attempt, null);
      assert.deepEqual(beforeStart.questions, []);
      await expectStatus(startExam(second), 404);
      const sendExam = (actor, answers, requestId = randomUUID()) =>
        call('POST', boundPath + '/attempts', actor.id, { requestId, answers });
      assert.equal((await expectStatus(sendExam(first, {}), 409)).code, 'HEADLESS_EXAM_START_REQUIRED');
      const [opened, parallelStart] = await Promise.all([startExam(first), startExam(first)]
        .map(response => expectStatus(response, 200)));
      const memberExam = opened.exam;
      const claim = memberExam.attempt.id;
      assert.equal(parallelStart.exam.attempt.id, claim);
      assert.ok(memberExam.attempt.remainingMs > 0 && memberExam.attempt.remainingMs <= 720000);
      const sessionSql = 'SELECT attempt_id,started_at,expires_at FROM membership_headless_lms_exam_sessions WHERE exam_id=$1 AND member_id=$2';
      const originalSession = (await pool.query(sessionSql, [boundExam.id, first.id])).rows[0];
      await pool.query(`UPDATE membership_headless_lms_exam_sessions
        SET started_at=started_at-interval '20 seconds', expires_at=expires_at-interval '20 seconds'
        WHERE exam_id=$1 AND member_id=$2`, [boundExam.id, first.id]);
      const { exam: resumed } = await expectStatus(startExam(first), 200);
      assert.equal(resumed.attempt.id, claim);
      assert.ok(resumed.attempt.remainingMs < memberExam.attempt.remainingMs - 15000);
      assert.equal((await pool.query(sessionSql, [boundExam.id, first.id])).rows[0].expires_at.getTime(),
        originalSession.expires_at.getTime() - 20000);
      assert.deepEqual(memberExam.questions.find(question => question.id === firstQuestion),
        { id: firstQuestion, question_text: 'İlk soru', options: ['Önce gündem', 'Plansız görüşme'] });
      await expectStatus(readExam(second), 404);
      await expectStatus(sendExam(second, {}), 404);
      await expectStatus(sendExam(first, { [firstQuestion]: 'Listede olmayan seçenek' }, claim), 400);
      const beforeAwards = (await pool.query('SELECT count(*)::int AS count FROM education WHERE user_id=$1', [first.id])).rows[0].count;
      const submission = { [firstQuestion]: 'Önce gündem', [secondQuestion]: 'Not alma' };
      await pool.query('UPDATE questions SET correct_answers=$2::jsonb WHERE id=$1', [firstQuestion, '["Plansız görüşme"]']);
      try {
        const scored = await Promise.all([sendExam(first, submission, claim), sendExam(first, submission, claim)]
          .map(response => expectStatus(response, 200)));
        assert.ok(scored.every(item => item.result.passed && item.result.score === 70 && item.result.pass_score === 70));
      } finally {
        await pool.query('UPDATE questions SET correct_answers=$2::jsonb WHERE id=$1', [firstQuestion, '["Önce gündem"]']);
      }
      const { exam: nextExam } = await expectStatus(startExam(first), 200);
      assert.notEqual(nextExam.attempt.id, claim);
      const retry = await expectStatus(sendExam(first, {}, claim), 200);
      assert.equal(retry.result.score, 70);
      assert.deepEqual((await expectStatus(sendExam(first, {}, nextExam.attempt.id), 200)).result, { score: 0, passed: false, pass_score: 70 });
      const { exam: expiringExam } = await expectStatus(startExam(first), 200);
      await pool.query(`UPDATE membership_headless_lms_exam_sessions
        SET started_at=started_at-interval '13 minutes', expires_at=expires_at-interval '13 minutes'
        WHERE exam_id=$1 AND member_id=$2`, [boundExam.id, first.id]);
      const { exam: expired } = await expectStatus(readExam(first), 200);
      assert.equal(expired.expired, true);
      assert.equal(expired.attempt, null);
      assert.deepEqual(expired.questions, []);
      assert.equal((await expectStatus(sendExam(first, submission, expiringExam.attempt.id), 409)).code, 'HEADLESS_EXAM_TIME_EXPIRED');
      const { exam: replacement } = await expectStatus(startExam(first), 200);
      assert.notEqual(replacement.attempt.id, expiringExam.attempt.id);
      const { course: assessedCourse } = await expectStatus(call('GET', '/membership/headless-courses/' + destination.id, first.id), 200);
      assert.deepEqual(assessedCourse.exams.find(item => item.id === boundExam.id).lastResult, { score: 0, passed: false });
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM membership_headless_lms_exam_attempts WHERE exam_id=$1', [boundExam.id])).rows[0].count, 2);
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM education WHERE user_id=$1', [first.id])).rows[0].count, beforeAwards);

      const multiPath = '/membership/headless-courses/' + destination.id + '/exams/' + multiExam.id;
      const alternativePath = '/membership/headless-courses/' + destination.id + '/exams/' + alternativeExam.id;
      const startChoiceExam = async path => (await expectStatus(call('POST', path + '/start', first.id), 200)).exam;
      const sendChoices = (path, requestId, questionId, answer) =>
        call('POST', path + '/attempts', first.id, { requestId, answers: { [questionId]: answer } });
      const multiQuestionId = multiQuestions.find(question => question.exam_id === multiSource.id).id;
      const alternativeQuestionId = multiQuestions.find(question => question.exam_id === alternativeSource.id).id;
      const multiRun = await startChoiceExam(multiPath);
      assert.equal(multiRun.questions[0].multiple, true);
      assert.equal(multiRun.ceuEnabled, true);
      assert.deepEqual(Object.keys(multiRun.questions[0]).sort(), ['id', 'multiple', 'options', 'question_text']);
      await expectStatus(sendChoices(multiPath, multiRun.attempt.id, multiQuestionId, 'Soruları yaz'), 400);
      await expectStatus(sendChoices(multiPath, multiRun.attempt.id, multiQuestionId, ['Soruları yaz', 'Soruları yaz']), 400);
      await expectStatus(sendChoices(multiPath, multiRun.attempt.id, multiQuestionId, ['Seçenek dışı']), 400);
      const correctSet = await expectStatus(sendChoices(multiPath, multiRun.attempt.id, multiQuestionId,
        ['Soruları yaz', 'Özeti hazırla']), 200);
      assert.deepEqual(correctSet.result, { score: 100, passed: true, pass_score: 60, creditStatus: 'earned' });
      const repeated = await expectStatus(sendChoices(multiPath, multiRun.attempt.id, multiQuestionId,
        ['Özeti hazırla', 'Soruları yaz']), 200);
      assert.deepEqual(repeated.result, correctSet.result);
      for (const answer of [['Soruları yaz'], ['Özeti hazırla', 'Soruları yaz', 'İlgisiz mesaj gönder']]) {
        const attempt = await startChoiceExam(multiPath);
        const marked = await expectStatus(sendChoices(multiPath, attempt.attempt.id, multiQuestionId, answer), 200);
        assert.deepEqual(marked.result, { score: 0, passed: false, pass_score: 60 });
      }
      const alternativeRun = await startChoiceExam(alternativePath);
      assert.equal(alternativeRun.questions[0].multiple, undefined);
      await expectStatus(sendChoices(alternativePath, alternativeRun.attempt.id, alternativeQuestionId,
        ['Soruları yaz', 'Özeti hazırla']), 400);
      await pool.query(`INSERT INTO exam_attempts (exam_id,user_id,completed_at,score,passed)
        VALUES($1,$2,now()-interval '1 year',100,true)`, [alternativeSource.id, first.id]);
      const legacyScore = await expectStatus(sendChoices(alternativePath, alternativeRun.attempt.id, alternativeQuestionId, 'Soruları yaz'), 200);
      assert.deepEqual(legacyScore.result, { score: 100, passed: true, pass_score: 60, creditStatus: 'review' });
      console.log('Headless multiple-answer contract PASS: explicit grading mode, exact-set scoring, preserved legacy choices and private answer keys');

      const retake = await startChoiceExam(multiPath);
      assert.equal((await expectStatus(sendChoices(multiPath, retake.attempt.id, multiQuestionId,
        ['Özeti hazırla', 'Soruları yaz']), 200)).result.creditStatus, 'recorded');
      const legacySubmit = (actor, source, question) =>
        call('POST', '/lms/exams/' + source + '/attempts', actor.id, { answers: { [question]: 'Soruları yaz' } });
      await pool.query("UPDATE exams SET title='Başlığı sonradan değişen sınav' WHERE id=$1", [multiSource.id]);
      process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
      try {
        const oldRun = await expectStatus(legacySubmit(first, multiSource.id, multiQuestionId), 201);
        assert.equal(oldRun.passed, true);
        assert.equal(oldRun.first_pass, false);
      } finally {
        process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
        await pool.query('UPDATE exams SET title=$2 WHERE id=$1', [multiSource.id, multiSource.title]);
      }
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM education WHERE user_id=$1', [first.id])).rows[0].count,
        beforeAwards + 1);
      const { rows: [credit] } = await pool.query(`SELECT e.hours::text AS hours,e.notes FROM membership_headless_lms_ceu_grants g
        JOIN education e ON e.id=g.education_id WHERE g.source_exam_id=$1 AND g.member_id=$2`, [multiSource.id, first.id]);
      assert.deepEqual(credit, { hours: '1.0', notes: 'LMS Sınav Başarısı' });
      await expectStatus(assign(admin, 'member', trainee.id, destination.id), 200);
      const attemptForRace = (await expectStatus(call('POST', alternativePath + '/start', trainee.id), 200)).exam.attempt.id;
      const [newConcurrent, oldConcurrent] = await Promise.all([
        expectStatus(call('POST', alternativePath + '/attempts', trainee.id,
          { requestId: attemptForRace, answers: { [alternativeQuestionId]: 'Soruları yaz' } }), 200),
        expectStatus(legacySubmit(trainee, alternativeSource.id, alternativeQuestionId), 201),
      ]);
      assert.equal(Number(newConcurrent.result.creditStatus === 'earned') + Number(oldConcurrent.first_pass), 1);
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM education WHERE user_id=$1 AND notes='LMS Sınav Başarısı'`,
        [trainee.id])).rows[0].count, 1);
      console.log('Headless CEU contract PASS: explicit opt-in, one hour, retakes, prior history review and shared legacy guard');

      const secondReview = await startChoiceExam(alternativePath);
      assert.equal((await expectStatus(sendChoices(alternativePath, secondReview.attempt.id, alternativeQuestionId,
        'Soruları yaz'), 200)).result.creditStatus, 'review');
      await pool.query(`INSERT INTO education(user_id,title,hours,completed_date,type,notes)
        VALUES($1,$2,0.5,now()-interval '1 year','WEBINAR','LMS Sınav Başarısı')`,
      [first.id, alternativeSource.title + ' Sınavı Tamamlandı']);
      await pool.query(`INSERT INTO user_achievements(user_id,title,description,icon,earned_at)
        VALUES($1,$2,'Legacy fixture','Award',now()-interval '1 year')`, [first.id, alternativeSource.title + ' Başarısı']);
      const reviewPath = '/admin/membership/headless-ceu-reviews';
      await expectStatus(call('GET', reviewPath, chair.id), 403);
      await expectStatus(call('GET', reviewPath, restrictedAdmin.id), 403);
      await expectStatus(call('GET', reviewPath + '?cursor=invalid', admin.id), 400);
      await expectStatus(call('GET', reviewPath + '?cursor=' + randomUUID(), admin.id), 409);
      const { reviews, nextCursor } = await expectStatus(call('GET', reviewPath, admin.id), 200);
      assert.equal(nextCursor, null);
      assert.equal(reviews.length, 1);
      const [review] = reviews;
      assert.equal(review.title, alternativeSource.title);
      assert.equal(review.memberName, 'First member');
      assert.equal(review.score, 100);
      await expectStatus(call('GET', reviewPath + '/' + review.id, first.id), 403);
      assert.equal((await expectStatus(call('GET', reviewPath + '?cursor=' + review.id, admin.id), 200)).reviews.length, 0);
      process.env.HEADLESS_LMS_ENABLED = 'false';
      try {
        const { review: details } = await expectStatus(call('GET', reviewPath + '/' + review.id, admin.id), 200);
        assert.equal(details.sourceTitle, alternativeSource.title);
        assert.equal(details.attempts[0].score, 100);
        assert.equal(details.creditCandidates[0].hours, '0.5');
        assert.equal(details.achievementCandidates[0].title, alternativeSource.title + ' Başarısı');
        assert.ok(!('answers' in details.attempts[0]) && !('member_id' in details));
      } finally {
        process.env.HEADLESS_LMS_ENABLED = 'true';
      }
      assert.equal((await pool.query(`SELECT count(*)::int AS count FROM membership_headless_lms_ceu_grants
        WHERE member_id=$1 AND source_exam_id=$2`, [first.id, alternativeSource.id])).rows[0].count, 0);
      console.log('Headless CEU review contract PASS: grouped uncertainty, isolated evidence, administrator-only reads and no credit changes');
      await expectStatus(revoke(admin, finalAssignment), 200);
      assert.equal((await readFile(first, sharedFile.id)).status, 404);
      assert.equal((await call('GET', '/documents/' + sharedFile.id + '/download', first.id)).status, 200);
      console.log('Headless lesson documents contract PASS: draft links, dual access, binary headers, archive and course revocation');
      await expectStatus(readExam(first), 404);
      await expectStatus(startExam(first), 404);
      await expectStatus(sendExam(first, {}, replacement.attempt.id), 404);
      assert.ok((await expectStatus(call('GET', '/membership/learning-history', first.id), 200)).
        records.some(record => record.kind === 'exam' && record.title === 'Aktarım sınavı' && record.score === 70));
      console.log('Headless exams contract PASS: snapshot copy, private keys, weighted score, idempotent attempts and scoped access');
      console.log('Headless exam timer contract PASS: preserved duration, gated questions, concurrent start, resume, expiry and retake');

      const createRevisionFixture = async name => (await expectStatus(call('POST', authoring, admin.id,
        { title: name + ' ' + unique }), 200)).course;
      const sourceVersion = await createRevisionFixture('Sürüm kopyalama kaynağı');
      const nextVersion = await createRevisionFixture('Yeni sürüm');
      const sourceVersionPath = authoring + '/' + sourceVersion.id;
      const nextVersionPath = authoring + '/' + nextVersion.id;
      const readVersion = async path => (await expectStatus(call('GET', path, admin.id), 200)).course;
      const prepareVersion = (actor, id) => call('PUT', nextVersionPath + '/version-copy', actor.id, { sourceId: id });
      const continueVersion = () => call('POST', nextVersionPath + '/version-copy/continue', admin.id);
      const readVersions = (actor, courseId, page = '1') =>
        call('GET', '/admin/membership/headless-course/' + courseId + '/versions?page=' + page, actor?.id);
      const compareVersions = (actor, courseId = nextVersion.id, page = '1') =>
        call('GET', '/admin/membership/headless-course/' + courseId + '/version-comparison?page=' + page, actor?.id);
      await expectStatus(continueVersion(), 409);
      await expectStatus(prepareVersion(chair, sourceVersion.id), 403);
      await expectStatus(prepareVersion(admin, sourceVersion.id), 409);
      assert.equal((await expectStatus(prepareVersion(admin, draft.id), 409)).code, 'HEADLESS_REVISION_CONTENT');
      assert.equal((await readVersion(nextVersionPath)).versionCopy, null);
      await expectStatus(call('POST', sourceVersionPath + '/modules', admin.id, { title: 'Hazırlık' }), 200);
      await expectStatus(call('POST', sourceVersionPath + '/modules', admin.id, { title: 'Kapanış' }), 200);
      const [sourceModule] = (await readVersion(sourceVersionPath)).modules;
      const sourceLessonsPath = sourceVersionPath + '/modules/' + sourceModule.id + '/lessons';
      for (let index = 1; index <= 7; index++) {
        await expectStatus(call('POST', sourceLessonsPath, admin.id,
          { title: 'Ders ' + index, content: '## Örnek\nİçerik ' + index, format: 'structured', videoUrl: index === 1 ? canonicalVideo : null }), 200);
      }
      const [firstSourceLesson] = (await readVersion(sourceVersionPath)).modules[0].lessons;
      await expectStatus(call('PUT', sourceVersionPath + '/lessons/' + firstSourceLesson.id + '/documents/' + sharedFile.id,
        admin.id, { attached: true }), 200);
      const { rows: [sourceVersionExam] } = await pool.query(`INSERT INTO membership_headless_lms_exams
        (course_id,course_title,source_exam_id,title,pass_score,questions,duration_minutes,ceu_enabled,created_by)
        SELECT $1,$2,source_exam_id,title,pass_score,questions,duration_minutes,ceu_enabled,$3
        FROM membership_headless_lms_exams WHERE id=$4 RETURNING id,source_exam_id`,
      [sourceVersion.id, sourceVersion.title, admin.id, boundExam.id]);
      await expectStatus(call('PUT', sourceVersionPath + '/publication', admin.id), 200);
      await expectStatus(assign(admin, 'member', first.id, sourceVersion.id), 200);
      const memberVersion = '/membership/headless-courses/' + sourceVersion.id;
      const originalLessonPath = memberVersion + '/lessons/' + firstSourceLesson.id;
      await expectStatus(call('POST', originalLessonPath + '/open', first.id), 200);
      await expectStatus(call('PUT', originalLessonPath + '/completion', first.id), 200);
      await pool.query(`INSERT INTO membership_headless_lms_exam_attempts(exam_id,member_id,request_id,score,passed)
        VALUES($1,$2,gen_random_uuid(),75,true),($1,$2,gen_random_uuid(),80,true),($1,$3,gen_random_uuid(),90,true)`,
      [sourceVersionExam.id, first.id, chair.id]);
      await expectStatus(readVersions(undefined, sourceVersion.id), 401);
      await expectStatus(readVersions(chair, sourceVersion.id), 403);
      await expectStatus(readVersions(first, sourceVersion.id), 403);
      await expectStatus(readVersions(admin, sourceVersion.id, '0'), 400);

      assert.deepEqual(await expectStatus(prepareVersion(admin, sourceVersion.id), 200), { complete: false });
      assert.deepEqual(await expectStatus(prepareVersion(admin, sourceVersion.id), 200), { complete: false });
      assert.deepEqual((await readVersion(nextVersionPath)).versionCopy,
        { sourceId: sourceVersion.id, sourceTitle: sourceVersion.title, complete: false });
      await expectStatus(compareVersions(admin), 409);
      const historyResponse = await readVersions(admin, sourceVersion.id);
      assert.equal(historyResponse.headers.get('cache-control'), 'private, no-store');
      const pendingHistory = await expectStatus(Promise.resolve(historyResponse), 200);
      assert.equal(pendingHistory.isCommon, false);
      assert.deepEqual(pendingHistory.progress, { eligibleMembers: 1, membersWithLessonProgress: 1, membersWithExamResults: 1 });
      assert.deepEqual(pendingHistory.successors.map(({ id, status, copyComplete }) => ({ id, status, copyComplete })),
        [{ id: nextVersion.id, status: 'draft', copyComplete: false }]);
      await expectStatus(readVersions(admin, nextVersion.id), 404);
      assert.equal((await expectStatus(call('PUT', nextVersionPath + '/publication', admin.id), 409)).code, 'HEADLESS_REVISION_PENDING');
      await expectStatus(call('POST', nextVersionPath + '/modules', admin.id, { title: 'Düzenleme' }), 409);
      assert.deepEqual(await expectStatus(continueVersion(), 200), { complete: false });
      assert.equal((await readVersion(nextVersionPath)).modules.length, 2);
      const writingKey = process.env.HEADLESS_LMS_AUTHORING_KEY;
      try {
        process.env.HEADLESS_LMS_AUTHORING_KEY = 'invalid-fixture-key';
        await expectStatus(continueVersion(), 503);
      } finally {
        process.env.HEADLESS_LMS_AUTHORING_KEY = writingKey;
      }
      assert.deepEqual(await expectStatus(continueVersion(), 200), { complete: false });
      assert.equal((await readVersion(nextVersionPath)).modules[0].lessons.length, 6);
      assert.deepEqual(await expectStatus(continueVersion(), 200), { complete: false });
      assert.deepEqual(await expectStatus(continueVersion(), 200), { complete: true });
      assert.deepEqual(await expectStatus(continueVersion(), 200), { complete: true });
      const completedVersion = await readVersion(nextVersionPath);
      assert.equal(completedVersion.versionCopy.complete, true);
      assert.equal(completedVersion.publicationState, 'ready');
      assert.deepEqual(completedVersion.modules.map(item => item.title), ['Hazırlık', 'Kapanış']);
      assert.deepEqual(completedVersion.modules[0].lessons.map(item => item.title),
        Array.from({ length: 7 }, (_, index) => 'Ders ' + (index + 1)));
      const [firstCopiedLesson] = completedVersion.modules[0].lessons;
      assert.notEqual(firstCopiedLesson.id, firstSourceLesson.id);
      assert.equal(firstCopiedLesson.content, firstSourceLesson.content);
      assert.equal(firstCopiedLesson.videoUrl, canonicalVideo);
      assert.deepEqual(firstCopiedLesson.documents, [sharedFile]);
      await expectStatus(compareVersions(undefined), 401);
      await expectStatus(compareVersions(first), 403);
      await expectStatus(compareVersions(admin, sourceVersion.id), 409);
      const initialComparison = await expectStatus(compareVersions(admin), 200);
      assert.deepEqual(initialComparison.counts, { added: 0, updated: 0, sourceOnly: 0, unchanged: 7 });
      assert.deepEqual(initialComparison.changes, []);
      const [nextModule, closingModule] = completedVersion.modules;
      const nextLessons = nextVersionPath + '/modules/' + nextModule.id + '/lessons';
      const edit = { title: 'İlk ders yeni başlık', content: '## Yeni rehber\nYeni sürüm metni.', format: 'structured',
        revision: firstCopiedLesson.revision };
      await expectStatus(call('PUT', nextLessons + '/' + firstCopiedLesson.id, admin.id, edit), 200);
      const linkedPath = nextVersionPath + '/lessons/' + firstCopiedLesson.id + '/documents/';
      await expectStatus(call('PUT', linkedPath + sharedFile.id, admin.id, { attached: false }), 200);
      await expectStatus(call('PUT', linkedPath + hiddenFile.id, admin.id, { attached: true }), 200);
      await expectStatus(call('POST', nextVersionPath + '/modules/' + closingModule.id + '/lessons', admin.id,
        { title: 'Kapanışa ek ders', content: 'Yeni bölüm.' }), 200);
      const copiedOrder = nextModule.lessons.map(item => item.id);
      const [firstCopiedId, secondCopiedId, ...remainingIds] = copiedOrder;
      await expectStatus(call('PUT', nextVersionPath + '/order', admin.id,
        { moduleId: nextModule.id, currentIds: copiedOrder, orderedIds: [secondCopiedId, firstCopiedId, ...remainingIds] }), 200);
      const seventhRoute = '/api/courses/' + nextVersion.id + '/activities/' + copiedOrder.at(-1);
      const { settings } = await catalogueReader()(seventhRoute);
      const { e4nRevisionSourceLesson: replacedIdentity, ...replacementSettings } = settings;
      assert.ok(replacedIdentity);
      await courseWriter()('/api/courses/' + nextVersion.id + '/modules/' + nextModule.id + '/activities/' + copiedOrder.at(-1),
        'PATCH', { settings: { ...replacementSettings, title: 'Yeni yedinci ders', e4nRevisionSourceLesson: null } });
      const comparisonResponse = await compareVersions(admin);
      assert.equal(comparisonResponse.headers.get('cache-control'), 'private, no-store');
      const changedComparison = await expectStatus(Promise.resolve(comparisonResponse), 200);
      assert.deepEqual(changedComparison.counts, { added: 2, updated: 2, sourceOnly: 1, unchanged: 4 });
      assert.deepEqual(changedComparison.changes.find(item => item.lessonId === firstCopiedLesson.id), {
        lessonId: firstCopiedLesson.id, title: edit.title, moduleTitle: 'Hazırlık', status: 'updated',
        fields: ['title', 'content', 'order'], previousTitle: firstCopiedLesson.title,
        addedDocuments: [hiddenFile.title], removedDocuments: [sharedFile.title],
      });
      assert.ok(changedComparison.changes.some(item => item.lessonId === replacedIdentity && item.status === 'sourceOnly'));
      assert.deepEqual((await expectStatus(compareVersions(admin, nextVersion.id, '2'), 200)).changes, []);
      assert.equal((await expectStatus(call('GET', originalLessonPath, first.id), 200)).lesson.title, firstSourceLesson.title);
      const [copiedExam] = completedVersion.exams;
      assert.notEqual(copiedExam.id, sourceVersionExam.id);
      const { rows: [examCopyIdentity] } = await pool.query('SELECT source_exam_id FROM membership_headless_lms_exams WHERE id=$1', [copiedExam.id]);
      assert.equal(examCopyIdentity.source_exam_id, sourceVersionExam.source_exam_id);
      const { rows: [copySnapshot] } = await pool.query('SELECT snapshot FROM membership_headless_lms_course_revisions WHERE draft_id=$1', [nextVersion.id]);
      assert.equal(copySnapshot.snapshot, null);
      await expectStatus(call('PUT', nextVersionPath + '/publication', admin.id), 200);
      assert.deepEqual(await expectStatus(compareVersions(admin), 200), changedComparison);
      const priorVersionHistory = await expectStatus(readVersions(admin, sourceVersion.id), 200);
      assert.deepEqual(priorVersionHistory.successors.map(({ title, status, copyComplete }) => ({ title, status, copyComplete })),
        [{ title: nextVersion.title, status: 'published', copyComplete: true }]);
      const nextVersionHistory = await expectStatus(readVersions(admin, nextVersion.id), 200);
      assert.deepEqual(nextVersionHistory.source, { id: sourceVersion.id, title: sourceVersion.title });
      assert.deepEqual(nextVersionHistory.progress, { eligibleMembers: 0, membersWithLessonProgress: 0, membersWithExamResults: 0 });
      const nextMemberPath = '/membership/headless-courses/' + nextVersion.id;
      await expectStatus(call('GET', nextMemberPath, first.id), 404);
      const { course: originalProgram } = await expectStatus(call('GET', memberVersion, first.id), 200);
      assert.equal(originalProgram.resumeLessonId, firstSourceLesson.id);
      assert.equal(originalProgram.modules[0].lessons[0].completed, true);
      await expectStatus(assign(admin, 'member', first.id, nextVersion.id), 200);
      const { course: copiedMemberProgram } = await expectStatus(call('GET', nextMemberPath, first.id), 200);
      assert.equal(copiedMemberProgram.resumeLessonId, null);
      assert.equal(copiedMemberProgram.modules[0].lessons[0].completed, false);
      assert.equal(copiedMemberProgram.exams[0].lastResult, null);
      const coverage = await expectStatus(assign(admin, 'group', group, sourceVersion.id), 200);
      const { rows: [{ count: groupMembers }] } = await pool.query(`SELECT count(DISTINCT o.user_id)::int AS count
        FROM membership_offers o JOIN users u ON u.id=o.user_id
        JOIN group_members gm ON gm.user_id=o.user_id AND gm.group_id=o.group_id AND gm.status='ACTIVE'
        WHERE o.group_id=$1 AND o.activation_status='NEW_MEMBER' AND o.activated_at IS NOT NULL
          AND u.account_status='ACTIVE' AND u.role IS DISTINCT FROM 'ADMIN'`, [group]);
      assert.ok(groupMembers > 0);
      assert.equal((await expectStatus(readVersions(admin, sourceVersion.id), 200)).progress.eligibleMembers, groupMembers);
      await expectStatus(revoke(admin, coverage), 200);
      assert.equal((await expectStatus(readVersions(admin, sourceVersion.id), 200)).progress.eligibleMembers, 1);
      const { selectedCourseId: commonCourse } = await expectStatus(call('GET', '/admin/membership/headless-course', admin.id), 200);
      assert.equal((await expectStatus(readVersions(admin, commonCourse), 200)).isCommon, true);
      await pool.query(`INSERT INTO membership_headless_lms_course_revisions(draft_id,source_id,source_title,created_by,completed_at)
        SELECT 'missing-' || gen_random_uuid(),$1,$2,$3,clock_timestamp() FROM generate_series(1,12)`,
      [sourceVersion.id, sourceVersion.title, admin.id]);
      const firstPage = await expectStatus(readVersions(admin, sourceVersion.id), 200);
      assert.equal(firstPage.successors.length, 12);
      assert.equal(firstPage.hasNext, true);
      assert.ok(firstPage.successors.every(item => item.status === 'unavailable'));
      const secondPage = await expectStatus(readVersions(admin, sourceVersion.id, '2'), 200);
      assert.equal(secondPage.hasNext, false);
      assert.deepEqual(secondPage.successors.map(item => item.id), [nextVersion.id]);
      console.log('Headless course revision contract PASS: resumable draft, source preservation, isolated progress, documents, exam identity and explicit assignment');
      console.log('Headless version history contract PASS: source lineage, scoped unique counts, common course, draft status and pagination');
      console.log('Headless version comparison contract PASS: stable source matching, edits, reorder, added and source-only lessons, documents and published parity');
    }
  }

  const prepareFallback = async name => {
    const candidate = await createUser(name, name);
    const visitId = await grantAndVisit(admin, candidate);
    await expectStatus(verify(chair.id, visitId), 200);
    const candidateOffer = (await expectStatus(approve(chair.id, visitId), 200)).offerId;
    await expectStatus(accept(candidate.id, candidateOffer), 200);
    const receipt = await expectStatus(pay(candidate.id, candidateOffer), 200);
    settle(receipt.invoiceId);
    return { candidate, offerId: candidateOffer, receipt };
  };
  const titleOnly = await createUser('Unauthorised title fixture', 'Title fixture field', { status: 'ACTIVE' });
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','MEMBER')", [titleOnly.id, group]);
  const chairFallback = await prepareFallback('Chair fallback member');
  const adminFallback = await prepareFallback('Admin fallback member');
  const unassignedFallback = await prepareFallback('Unassigned fallback member');
  const assignedTaskUser = async setup => (await pool.query(
    'SELECT assignee_id FROM membership_intro_tasks WHERE offer_id=$1', [setup.offerId])).rows[0].assignee_id;
  const getTask = (actor, setup) => call('GET', '/membership/intro-tasks/' + setup.offerId, actor.id);
  const activateFallback = async setup => {
    const { membershipActivation } = await expectStatus(status(setup.candidate.id, setup.receipt), 200);
    assert.equal(membershipActivation.status, 'NEW_MEMBER');
  };
  const firstTaskNotifications = async actor => (await pool.query(`SELECT count(*)::int AS count FROM notifications
    WHERE user_id=$1 AND title='Yeni üye için ilk birebir'`, [actor.id])).rows[0].count;

  const chairBefore = await firstTaskNotifications(chair);
  const adminBefore = await firstTaskNotifications(admin);
  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [coordinator.id]);
  await activateFallback(chairFallback);
  assert.equal(await assignedTaskUser(chairFallback), chair.id);
  const chairTask = (await expectStatus(getTask(chair, chairFallback), 200)).task;
  assert.equal(chairTask.assignee_role, 'PRESIDENT');
  assert.equal(chairTask.assignee_name, 'Group president');
  assert.equal((await readOrientation(chairFallback.candidate)).assignedRole, 'PRESIDENT');
  await expectStatus(getTask(titleOnly, chairFallback), 404);
  await expectStatus(getTask(coordinator, chairFallback), 404);

  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [chair.id]);
  await pool.query("UPDATE group_members SET role='MEMBER' WHERE user_id=$1 AND group_id=$2", [chair.id, group]);
  await pool.query("UPDATE users SET group_title='PRESIDENT' WHERE id=$1", [titleOnly.id]);
  await activateFallback(adminFallback);
  await activateFallback(adminFallback);
  assert.equal(await assignedTaskUser(adminFallback), admin.id);
  assert.equal((await expectStatus(getTask(admin, adminFallback), 200)).task.assignee_role, 'ADMIN');
  assert.equal((await readOrientation(adminFallback.candidate)).assignedRole, 'ADMIN');
  assert.equal((await readOrientation(chairFallback.candidate)).assignedName, null);
  assert.equal((await expectStatus(getTask(admin, chairFallback), 200)).task.assignee_role, null);
  await expectStatus(getTask(outsider, adminFallback), 404);
  await expectStatus(getTask(titleOnly, adminFallback), 404);

  await pool.query("UPDATE users SET account_status='RESTRICTED' WHERE id=$1", [admin.id]);
  await activateFallback(unassignedFallback);
  assert.equal(await assignedTaskUser(unassignedFallback), null);
  assert.equal((await readOrientation(unassignedFallback.candidate)).assignedRole, null);
  await pool.query('UPDATE users SET group_title=NULL WHERE id=$1', [titleOnly.id]);
  await pool.query("UPDATE group_members SET role='PRESIDENT' WHERE user_id=$1 AND group_id=$2", [chair.id, group]);
  await pool.query("UPDATE users SET account_status='ACTIVE' WHERE id=ANY($1::uuid[])", [[chair.id, coordinator.id, admin.id]]);
  assert.equal((await expectStatus(getTask(admin, unassignedFallback), 200)).task.assignee_id, null);
  assert.equal((await readOrientation(chairFallback.candidate)).assignedName, 'Group president');
  const fallbackStartsAt = new Date(Date.now() + 172800000).toISOString();
  await expectStatus(call('POST', '/membership/intro-tasks/' + chairFallback.offerId + '/schedule', chair.id, {
    hostId: coordinatorBackup.id, startAt: fallbackStartsAt, phoneConfirmed: true,
  }), 200);
  const fallbackPlan = await readOrientation(chairFallback.candidate);
  assert.equal(fallbackPlan.assignedName, 'Group president');
  assert.equal(fallbackPlan.firstBirebirHostName, 'Coordinator candidate');
  assert.equal(fallbackPlan.firstBirebirAt, fallbackStartsAt);
  assert.equal(await assignedTaskUser(chairFallback), chair.id);
  assert.equal(await assignedTaskUser(adminFallback), admin.id);
  assert.equal(await firstTaskNotifications(chair), chairBefore + 1);
  assert.equal(await firstTaskNotifications(admin), adminBefore + 1);

  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
  assert.deepEqual(await expectStatus(call('GET', introQueuePath, admin.id), 200), { enabled: false });
  assert.deepEqual(await readDegreeReview(), { enabled: false });
  await expectStatus(submitIntro(first), 404);
  assert.equal(await readOrientation(first), null);
  assert.deepEqual(await expectStatus(journey(chair), 200), { enabled: false });
  assert.deepEqual((await expectStatus(personalGroups(previous), 200)).groups.map(item => item.id), [otherGroup]);
  await expectStatus(groupRecords(previous, otherGroup, 'members'), 200);
  assert.equal((await expectStatus(myBusinessProfile(previous), 200)).profile.answers.q01, 'Historical answer kept');
  assert.equal((await expectStatus(call('GET', eventPath, previous.id), 200)).effective_price, 50);

  const latePayment = await expectStatus(pay(previous.id), 200);
  const legacySnapshot = async () => (await pool.query(`SELECT to_jsonb(u) AS account,
    (SELECT jsonb_agg(to_jsonb(gm) ORDER BY group_id) FROM group_members gm WHERE gm.user_id=u.id) AS group_records,
    (SELECT count(*)::int FROM membership_offers WHERE user_id=u.id) AS offers,
    (SELECT count(*)::int FROM membership_intro_tasks t JOIN membership_offers o ON o.id=t.offer_id WHERE o.user_id=u.id) AS intro_tasks
    FROM users u WHERE u.id=$1`, [previous.id])).rows[0];
  const historyBefore = await legacySnapshot();
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'paused';
  const beforeVerification = await expectStatus(status(previous.id, latePayment), 200);
  assert.equal(beforeVerification.status, 'PENDING');
  assert.equal(beforeVerification.membershipReviewRequired, undefined);
  settle(latePayment.invoiceId);
  const callback = () => call('GET', '/payment/sipay-callback/success?invoice_id=' + latePayment.invoiceId, previous.id);
  const [callbackPage, ...receiptChecks] = await Promise.all([
    expectStatus(callback(), 200), ...Array.from({ length: 3 }, () => expectStatus(status(previous.id, latePayment), 200)),
  ]);
  assert.match(callbackPage, /"status":"pending"/);
  assert.doesNotMatch(callbackPage, /"status":"success"/);
  for (const result of receiptChecks) {
    assert.equal(result.status, 'PENDING');
    assert.equal(result.paymentVerified, true);
    assert.equal(result.membershipReviewRequired, true);
    assert.equal(result.membershipActivation, undefined);
  }
  const receiptRow = async () => (await pool.query('SELECT status,membership_review_at,membership_offer_id FROM payment_transactions WHERE merchant_oid=$1',
    [latePayment.invoiceId])).rows[0];
  const reconciled = await receiptRow();
  assert.equal(reconciled.status, 'SUCCESS');
  assert.equal(reconciled.membership_offer_id, null);
  assert.ok(Number.isFinite(reconciled.membership_review_at.getTime()));
  assert.deepEqual(await legacySnapshot(), historyBefore);
  assert.deepEqual((await expectStatus(personalGroups(previous), 200)).groups, []);
  assert.equal((await expectStatus(call('GET', '/membership/offer', previous.id), 200)).offer, null);
  const adminReviews = (await expectStatus(call('GET', reviewDirectory, admin.id), 200)).paymentReviews;
  assert.deepEqual(adminReviews.map(({ id, user_id }) => ({ id, user_id })), [{ id: latePayment.invoiceId, user_id: previous.id }]);
  assert.equal(adminReviews[0].kind, 'LEGACY_PAYMENT');
  await expectStatus(call('GET', reviewDirectory, previous.id), 403);
  const ownRecords = await expectStatus(call('GET', '/membership-records', previous.id), 200);
  assert.equal(ownRecords.payments.find(row => row.id === latePayment.invoiceId).status, 'SUCCESS');
  assert.equal(new Date(ownRecords.payments.find(row => row.id === latePayment.invoiceId).membership_review_at).toISOString(),
    reconciled.membership_review_at.toISOString());

  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
  assert.deepEqual(await activityAccess(first), { mode: 'legacy' });
  await expectStatus(call('POST', '/one-to-ones', previous.id, {}), 400);
  assert.equal((await expectStatus(status(previous.id, latePayment), 200)).membershipReviewRequired, true);
  assert.deepEqual(await receiptRow(), reconciled);
  assert.deepEqual(await legacySnapshot(), historyBefore);
  const legacyRegistration = await expectStatus(call('POST', '/auth/register', null, {
    ...signupFields, email: 'legacy-registration-contract@example.invalid', taxNumber: '0000000432',
  }), 201);
  assert.equal(legacyRegistration.nextStep, undefined);
  assert.equal(legacyRegistration.account_status, 'UNSUBSCRIBED');
  assert.equal((await expectStatus(call('GET', reviewDirectory, admin.id), 200)).paymentReviews.length, 1);
  const legacyOnly = await createUser('Legacy checkout control', 'Legacy only');
  const legacyPayment = await expectStatus(pay(legacyOnly.id), 200);
  settle(legacyPayment.invoiceId);
  assert.equal((await expectStatus(status(legacyOnly.id, legacyPayment), 200)).status, 'SUCCESS');
  const legacyAccount = (await pool.query('SELECT account_status,subscription_plan FROM users WHERE id=$1', [legacyOnly.id])).rows[0];
  assert.deepEqual(legacyAccount, { account_status: 'ACTIVE', subscription_plan: '4_MONTHS' });
  assert.equal((await expectStatus(call('GET', reviewDirectory, admin.id), 200)).paymentReviews.length, 1);
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';

  const learningHistory = '/membership/learning-history';
  const history = (actor, cursor) => call('GET', learningHistory + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), actor.id);
  const { rows: [study] } = await pool.query(
    "INSERT INTO courses(title,status) VALUES('Önceki E-Akademi eğitimi','ACTIVE') RETURNING id");
  const { rows: [studyExam] } = await pool.query(
    "INSERT INTO exams(course_id,title) VALUES($1,'Önceki sınav') RETURNING id", [study.id]);
  await pool.query(`INSERT INTO enrollments(course_id,user_id,enrolled_at) VALUES
    ($1,$2,NULL),($1,$3,now()),($1,$4,now())`, [study.id, second.id, previous.id, admin.id]);
  const { rows: attempts } = await pool.query(`INSERT INTO exam_attempts(exam_id,user_id,started_at,completed_at,score,passed,answers)
    VALUES ($1,$2,'2025-09-01T14:00Z','2025-09-01T15:00Z',86,true,'{"private":"example-answer"}'),
      ($1,$2,'2025-08-29T14:00Z','2025-08-29T15:00Z',42,false,'{}'),
      ($1,$2,'2025-08-28T14:00Z',NULL,99,true,'{}'),
      ($1,$3,now(),now(),57,false,'{}') RETURNING id, score`, [studyExam.id, second.id, first.id]);
  await pool.query(`INSERT INTO education(user_id,title,hours,completed_date,type,notes)
    SELECT $1,'Eski eğitim kredisi ' || item,1.5,'2025-08-04T12:30:57.123456Z','WEBINAR','LMS Sınav Başarısı'
    FROM generate_series(1,19) item`, [second.id]);
  await pool.query(`INSERT INTO education(user_id,title,hours,completed_date,type,notes)
    VALUES($1,'Dış eğitim örneği',9,now(),'BOOK','Eğitim girişi')`, [second.id]);
  const response = await history(second);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const firstHistory = await expectStatus(Promise.resolve(response), 200);
  assert.equal(firstHistory.enabled, true);
  assert.equal(firstHistory.records.length, 20);
  assert.deepEqual(firstHistory.records.slice(0, 3).map(row => [row.completed,row.score,row.passed]),
    [[true,86,true],[true,42,false],[false,null,null]]);
  assert.equal(firstHistory.records[0].courseTitle, 'Önceki E-Akademi eğitimi');
  assert.ok(!JSON.stringify(firstHistory).includes('example-answer'));
  assert.ok(firstHistory.records.some(row => row.kind === 'ceu' && row.hours === '1.5'));
  assert.ok(firstHistory.nextCursor);
  await pool.query(`INSERT INTO education(user_id,title,hours,completed_date,type,notes)
    VALUES($1,'Yeni eklenen eğitim kredisi',2,'2025-10-01T12:00Z','WEBINAR','LMS Sınav Başarısı')`, [second.id]);
  const restHistory = await expectStatus(history(second, firstHistory.nextCursor), 200);
  const combined = [...firstHistory.records, ...restHistory.records];
  assert.equal(restHistory.nextCursor, null);
  assert.equal(combined.length, 23);
  assert.equal(new Set(combined.map(item => item.kind + ':' + item.id)).size, 23);
  assert.equal(combined.at(-1).occurredAt, null);
  assert.equal(combined.at(-1).kind, 'enrollment');
  assert.ok(!combined.some(item => ['Dış eğitim örneği', 'Yeni eklenen eğitim kredisi'].includes(item.title)));
  assert.equal((await expectStatus(history(second), 200)).records[0].title, 'Yeni eklenen eğitim kredisi');
  const otherHistory = await expectStatus(history(first), 200);
  assert.ok(otherHistory.records.some(item => item.id === attempts.find(row => row.score === 57).id));
  assert.ok(otherHistory.records.every(item => !combined.some(own => own.id === item.id)));
  await expectStatus(history(first, firstHistory.nextCursor), 409);
  await expectStatus(history(second, 'unknown'), 400);
  for (const actor of [previous, admin]) assert.deepEqual(await expectStatus(history(actor), 200), { enabled: false });
  await pool.query("UPDATE group_members SET status='INACTIVE' WHERE user_id=$1 AND group_id=$2", [second.id, group]);
  try {
    assert.deepEqual(await expectStatus(history(second), 200), { enabled: false });
  } finally {
    await pool.query("UPDATE group_members SET status='ACTIVE' WHERE user_id=$1 AND group_id=$2", [second.id, group]);
  }
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
  try {
    assert.deepEqual(await expectStatus(history(second), 200), { enabled: false });
  } finally {
    process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  }
  const { rows: [creditTotals] } = await pool.query(`SELECT count(*)::int AS count, sum(hours)::text AS hours
    FROM education WHERE user_id=$1 AND notes='LMS Sınav Başarısı'`, [second.id]);
  assert.deepEqual(creditTotals, { count: 20, hours: '30.5' });
  console.log('Learning history contract PASS: pilot access, private results, CEU preservation and stable pagination');
  const extraGroups = Array.from({ length: 3 }, () => randomUUID());
  await pool.query(`INSERT INTO groups(id,name,status,meeting_time,meeting_dates)
    SELECT id,'Pagination group ' || seq,'ACTIVE','18:00','[]'::jsonb
    FROM unnest($1::uuid[]) WITH ORDINALITY AS fixture(id,seq)`, [extraGroups]);
  const { rows: paginationTasks } = await pool.query(`WITH fixture AS (
    SELECT gen_random_uuid() AS id,seq,
      CASE WHEN seq<=26 THEN $1::uuid ELSE ($4::uuid[])[(seq-27)/26+1] END AS group_id
    FROM generate_series(1,103) seq
  ), candidates AS (
    INSERT INTO users(id,name,email,profession,account_status,role)
    SELECT id,'Pagination member ' || seq, id || '@example.invalid', 'Pagination profession ' || seq, 'ACTIVE','MEMBER'
    FROM fixture
    RETURNING id
  ), active_memberships AS (
    INSERT INTO group_members(user_id,group_id,status,role)
    SELECT id,group_id,'ACTIVE','MEMBER' FROM candidates JOIN fixture USING(id) RETURNING user_id,group_id
  ), offers AS (
    INSERT INTO membership_offers(user_id,group_id,profession,prices,terms_version,terms_text,
      expires_at,activation_status,activated_at)
    SELECT user_id,group_id,'Pagination profession',$3,'fixture-v1','Local fixture',
      now()+interval '1 day','NEW_MEMBER',now()
    FROM active_memberships RETURNING id,group_id
  )
  INSERT INTO membership_intro_tasks(offer_id,assignee_id)
  SELECT id,CASE WHEN group_id=$1 THEN $2::uuid END FROM offers RETURNING offer_id AS id,assignee_id`,
  [group, coordinator.id, membershipPrices, extraGroups]);
  const pagingPath = '/membership/intro-tasks?groupId=' + group;
  const pagedTasks = (actor, query = '') => call('GET', pagingPath + query, actor.id);
  const gatherTasks = async (actor, includeCompleted = false, allGroups = false) => {
    let next = null;
    const all = [];
    for (let pageNumber = 0; pageNumber < 8; pageNumber++) {
      const query = new URLSearchParams();
      if (!allGroups) query.set('groupId', group);
      if (includeCompleted) query.set('includeCompleted', 'true');
      if (next) query.set('after', next);
      const response = await expectStatus(call('GET', '/membership/intro-tasks?' + query, actor.id), 200);
      assert.ok(response.tasks.length <= 25);
      if (response.next) assert.equal(response.tasks.length, 25);
      all.push(...response.tasks);
      next = response.next;
      if (!next) break;
    }
    assert.equal(next, null);
    assert.equal(new Set(all.map(task => task.id)).size, all.length);
    return all;
  };
  const generatedIds = new Set(paginationTasks.filter(task => task.assignee_id === coordinator.id).map(task => task.id));
  const coordinatorTasks = await gatherTasks(coordinator);
  assert.deepEqual(new Set(coordinatorTasks.filter(task => task.member_name.startsWith('Pagination member ')).map(task => task.id)), generatedIds);
  assert.ok(coordinatorTasks.every(task => task.assignee_id === coordinator.id && task.group_id === group));
  const chairTasks = await gatherTasks(chair);
  const adminTasks = await gatherTasks(admin);
  assert.deepEqual(adminTasks.map(task => task.id), chairTasks.map(task => task.id));
  assert.ok([...generatedIds].every(id => chairTasks.some(task => task.id === id)));
  const allAdminTasks = await gatherTasks(admin, false, true);
  assert.ok(paginationTasks.every(({ id }) => allAdminTasks.some(task => task.id === id)));
  assert.equal(chairTasks.some(task => task.id === offer), false);
  const fullTasks = await gatherTasks(chair, true);
  const completedIndex = fullTasks.findIndex(task => task.id === offer);
  assert.ok(completedIndex >= generatedIds.size);
  const firstPageForChair = await expectStatus(pagedTasks(chair), 200);
  for (const actor of [outsider, first, coordinatorBackup]) {
    assert.deepEqual((await expectStatus(pagedTasks(actor), 200)).tasks, []);
    await expectStatus(pagedTasks(actor, '&after=' + firstPageForChair.next), 400);
  }
  await expectStatus(pagedTasks(chair, '&after=invalid'), 400);
  await expectStatus(pagedTasks(chair, '&status=INVALID'), 400);
  const planning = await expectStatus(pagedTasks(coordinator, '&status=TO_PLAN'), 200);
  assert.equal(planning.tasks.length, 25);
  assert.ok(planning.next);
  const planningRemainder = await expectStatus(pagedTasks(coordinator, '&status=TO_PLAN&after=' + planning.next), 200);
  assert.deepEqual(new Set([...planning.tasks, ...planningRemainder.tasks]
    .filter(task => task.member_name.startsWith('Pagination member ')).map(task => task.id)), generatedIds);
  assert.ok([...planning.tasks, ...planningRemainder.tasks].every(task => task.task_status === 'TO_PLAN'
    && task.assignee_id === coordinator.id && task.group_id === group));
  await expectStatus(pagedTasks(coordinator, '&after=' + planning.next), 400);
  await expectStatus(pagedTasks(chair, '&status=COMPLETED&after=' + planning.next), 400);
  assert.deepEqual((await expectStatus(pagedTasks(outsider, '&status=TO_PLAN'), 200)).tasks, []);
  const completedTasks = (await expectStatus(pagedTasks(chair, '&status=COMPLETED'), 200)).tasks;
  assert.ok(completedTasks.some(task => task.id === offer));
  assert.ok(completedTasks.every(task => task.task_status === 'COMPLETED'));
  const movedTask = firstPageForChair.tasks.at(-1).id;
  await pool.query("UPDATE membership_intro_tasks SET completed_at=now() WHERE offer_id=$1", [movedTask]);
  try {
    await expectStatus(pagedTasks(chair, '&after=' + firstPageForChair.next), 400);
  } finally {
    await pool.query("UPDATE membership_intro_tasks SET completed_at=NULL WHERE offer_id=$1", [movedTask]);
  }
  assert.ok((await expectStatus(pagedTasks(chair, '&after=' + firstPageForChair.next), 200)).tasks.length);
  console.log('Intro task pagination contract PASS: more than 100 tasks, scoped cursors, active work first and complete task access');

  const reviewGroup = randomUUID();
  const reviewChair = await createUser('Review queue president', 'Fixture', { status: 'ACTIVE' });
  await pool.query("INSERT INTO groups(id,name,status) VALUES($1,'Review queue group','ACTIVE')", [reviewGroup]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','PRESIDENT')",
    [reviewChair.id, reviewGroup]);
  const { rows: [reviewProgram] } = await pool.query(`INSERT INTO membership_orientation_programs(version,rules_text,minimum_birebirs,videos)
    SELECT 'review-queue-fixture',rules_text,1,videos FROM membership_orientation_programs WHERE version='pilot-1' RETURNING id`);
  const { rows: reviewFixtures } = await pool.query(`WITH candidates AS (
      INSERT INTO users(id,name,email,profession,account_status,role,business_profile)
      SELECT id,'Review queue member '||number,id||'@example.invalid','Review profession '||number,
        'ACTIVE','MEMBER','{"status":"completed"}'::jsonb
      FROM (SELECT generate_series(1,28) AS number,gen_random_uuid() AS id) sample RETURNING id,profession
    ), enrollments AS (
      INSERT INTO group_members(user_id,group_id,status,role)
      SELECT id,$1,'ACTIVE','MEMBER' FROM candidates RETURNING user_id,group_id
    ), offers AS (
      INSERT INTO membership_offers(user_id,group_id,profession,prices,terms_version,terms_text,expires_at,activation_status,activated_at)
      SELECT user_id,group_id,profession,$3,'fixture-v1','Local fixture',now()+interval '1 day','NEW_MEMBER',now()-interval '2 hours'
      FROM enrollments JOIN candidates ON candidates.id=enrollments.user_id RETURNING id,user_id
    ), meetings AS (
      INSERT INTO one_to_ones(requester_id,partner_id,meeting_date,status)
      SELECT user_id,$2,now()-interval '1 hour','COMPLETED' FROM offers RETURNING id,requester_id
    ), first_tasks AS (
      INSERT INTO membership_intro_tasks(offer_id,assignee_id,meeting_id,completed_at)
      SELECT offers.id,$2,meetings.id,now()-interval '1 hour' FROM offers JOIN meetings ON requester_id=user_id
    ), records AS (
      INSERT INTO membership_orientation_records(offer_id,program_id,rules_accepted_at)
      SELECT id,$4,now() FROM offers RETURNING offer_id
    )
    INSERT INTO membership_orientation_video_completions(offer_id,video_id)
    SELECT records.offer_id,(video->>'id')::uuid FROM records
    JOIN membership_orientation_programs p ON p.id=$4 CROSS JOIN jsonb_array_elements(p.videos) video
    RETURNING offer_id`, [reviewGroup, reviewChair.id, membershipPrices, reviewProgram.id]);
  const expectedReviews = [...new Set(reviewFixtures.map(row => row.offer_id))].sort();
  assert.equal(expectedReviews.length, 28);
  const groupReviewPath = reviewQueue + '?groupId=' + reviewGroup;
  const reviewPage = await expectStatus(call('GET', groupReviewPath, reviewChair.id), 200);
  assert.deepEqual(reviewPage.reviews.map(row => row.id), expectedReviews.slice(0, 25));
  assert.equal(reviewPage.next, expectedReviews[24]);
  const nextReviewPage = groupReviewPath + '&after=' + reviewPage.next;
  const anchorPath = reviewQueue + '/' + reviewPage.next;
  const anchorReview = await expectStatus(call('GET', anchorPath, reviewChair.id), 200);
  assert.equal(anchorReview.evidence.ready, true);
  await expectStatus(call('POST', anchorPath + '/approve', reviewChair.id, {
    reviewRevision: anchorReview.reviewRevision, feedbackReviewed: true,
  }), 200);
  const laterReviews = await expectStatus(call('GET', nextReviewPage, reviewChair.id), 200);
  assert.deepEqual(laterReviews.reviews.map(row => row.id), expectedReviews.slice(25));
  assert.equal(laterReviews.next, null);
  assert.deepEqual((await expectStatus(call('GET', groupReviewPath, outsider.id), 200)).reviews, []);
  await expectStatus(call('GET', nextReviewPage, outsider.id), 400);
  await expectStatus(call('GET', reviewQueue + '?groupId=' + group + '&after=' + reviewPage.next, reviewChair.id), 400);
  await expectStatus(call('GET', groupReviewPath + '&after=invalid', reviewChair.id), 400);
  console.log('Orientation review queue contract PASS: tied cursors, closed anchor, all pending reviews and group scope');
  const recoveryGroup = randomUUID();
  const recoveryChair = await createUser('Recovery president', 'Recovery chair field', { status: 'ACTIVE' });
  const recoveryCandidate = await createUser('Recovery candidate', 'Recovery member field');
  await pool.query(`INSERT INTO groups(id,name,status,meeting_time,meeting_dates)
    VALUES($1,'Recovery group','ACTIVE','18:00',to_jsonb(ARRAY[$2::text,$3::text]))`, [recoveryGroup, days.own_date, days.other_date]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','PRESIDENT')", [recoveryChair.id, recoveryGroup]);
  const right = await expectStatus(call('POST', '/groups/' + recoveryGroup + '/visit-rights', admin.id,
    { email: recoveryCandidate.email, introConfirmed: true }), 200);
  const bookPath = '/membership/visit-rights/' + right.rightId + '/book';
  const reserve = (date, expectedLastVisitId) => expectStatus(call('POST', bookPath, recoveryCandidate.id, { date, expectedLastVisitId }), 200);
  const initialVisit = (await reserve(days.own_date)).visitId;
  const visitPath = id => '/groups/' + recoveryGroup + '/visitors/' + id;
  const reopen = (id, actor, outcome, note) => call('POST', visitPath(id) + '/reopen-membership-visit', actor, { outcome, note });
  await expectStatus(reopen(initialVisit, outsider.id, 'CANCELLED'), 403);
  await expectStatus(reopen(initialVisit, admin.id, 'NO_SHOW'), 409);
  await Promise.all([
    expectStatus(reopen(initialVisit, admin.id, 'CANCELLED', 'Toplantı ertelendi'), 200),
    expectStatus(reopen(initialVisit, recoveryChair.id, 'CANCELLED', 'Toplantı ertelendi'), 200),
  ]);
  assert.equal((await offerState(recoveryCandidate)).visitRight.last_closed_visit_status, 'CANCELLED');
  await expectStatus(call('POST', bookPath, recoveryCandidate.id, { date: days.own_date }), 409);
  const reservations = await Promise.all(Array.from({ length: 3 }, () => reserve(days.other_date, initialVisit)));
  assert.ok(reservations.every(item => item.visitId === reservations[0].visitId));
  const missedId = reservations[0].visitId;
  await pool.query("UPDATE visitors SET visited_at=now()-interval '1 minute' WHERE id=$1", [missedId]);
  await expectStatus(reopen(missedId, recoveryChair.id, 'NO_SHOW'), 200);
  await expectStatus(reopen(initialVisit, admin.id, 'CANCELLED'), 200);
  const historyAfterNoShow = await expectStatus(call('GET', '/groups/' + recoveryGroup + '/membership-journey', admin.id), 200);
  assert.equal(historyAfterNoShow.funnel.totals.booked, 1);
  assert.equal(historyAfterNoShow.funnel.totals.visited, 0);
  assert.ok(historyAfterNoShow.rows[0].events.some(item => item.kind === 'VISIT_CANCELLED' && item.note === 'Toplantı ertelendi'));
  assert.ok(historyAfterNoShow.rows[0].events.some(item => item.kind === 'VISIT_NO_SHOW'));
  const verifiedId = (await reserve(days.own_date, missedId)).visitId;
  await pool.query("UPDATE visitors SET visited_at=now()-interval '1 minute' WHERE id=$1", [verifiedId]);
  await expectStatus(call('POST', visitPath(verifiedId) + '/verify-membership-visit', recoveryChair.id, {}), 200);
  await expectStatus(reopen(verifiedId, admin.id, 'CANCELLED'), 409);
  const approvePath = visitPath(verifiedId) + '/membership-approval';
  const original = (await expectStatus(call('POST', approvePath, recoveryChair.id, {}), 200)).offerId;
  const accepted = await expectStatus(accept(recoveryCandidate.id, original), 200);
  const inFlight = await expectStatus(pay(recoveryCandidate.id, original), 200);
  const giftWithPendingPayment = await expectStatus(call('POST',
    '/admin/membership/candidates/' + recoveryCandidate.id + '/place-member', admin.id,
    {groupId:recoveryGroup,plan:'4_MONTHS'}), 409);
  assert.equal(giftWithPendingPayment.code, 'OFFER_PAYMENT_REVIEW_REQUIRED');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM group_members WHERE user_id=$1', [recoveryCandidate.id])).rows[0].n, 0);
  await pool.query("UPDATE membership_offers SET expires_at=now()-interval '1 second' WHERE id=$1", [original]);
  const renew = actor => call('POST', approvePath, actor, { previousOfferId: original });
  assert.equal((await expectStatus(renew(admin.id), 409)).code, 'OFFER_PAYMENT_REVIEW_REQUIRED');
  assert.equal((await expectStatus(renew(recoveryChair.id), 409)).code, 'OFFER_PAYMENT_REVIEW_REQUIRED');
  const queue = await expectStatus(call('GET', '/admin/membership-records?view=payment-reviews&paymentReview=' + inFlight.invoiceId, admin.id), 200);
  assert.equal(queue.reviews[0].kind, 'EXPIRED_OFFER_PAYMENT');
  await pool.query("UPDATE payment_transactions SET status='FAILED' WHERE merchant_oid=$1", [inFlight.invoiceId]);
  process.env.MEMBERSHIP_OFFER_TERMS_VERSION = 'fixture-renewed';
  const renewed = await Promise.all(Array.from({ length: 3 }, () => expectStatus(renew(recoveryChair.id), 200)));
  process.env.MEMBERSHIP_OFFER_TERMS_VERSION = 'fixture-v1';
  assert.ok(renewed.every(item => item.offerId === renewed[0].offerId && item.offerId !== original));
  const newOffer = renewed[0].offerId;
  const state = await offerState(recoveryCandidate);
  assert.equal(state.offer.id, newOffer);
  assert.equal(state.offer.accepted_at, null);
  assert.equal(state.offer.terms_version, 'fixture-renewed');
  await expectStatus(pay(recoveryCandidate.id, original), 404);
  await expectStatus(pay(recoveryCandidate.id, newOffer), 403);
  await expectStatus(accept(recoveryCandidate.id, newOffer, 'fixture-renewed'), 200);
  const { rows: [beforeRenewal] } = await pool.query('SELECT accepted_at,superseded_at FROM membership_offers WHERE id=$1', [original]);
  assert.equal(beforeRenewal.accepted_at.toISOString(), accepted.acceptedAt);
  assert.ok(beforeRenewal.superseded_at);
  const latestHistory = await expectStatus(call('GET', '/groups/' + recoveryGroup + '/membership-journey', admin.id), 200);
  assert.equal(latestHistory.rows.length, 1);
  assert.equal(latestHistory.funnel.totals.offered, 1);
  assert.equal(latestHistory.rows[0].events.filter(event => event.kind === 'OFFER_ISSUED').length, 2);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND title='Üyelik teklifiniz hazır'",
    [recoveryCandidate.id])).rows[0].n, 2);
  console.log('Visit and offer recovery contract PASS: cancellation, no-show, history, concurrent retries, payment review, renewed consent and one funnel entry');

  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'paused';
  const repairGroup = (await pool.query("INSERT INTO groups(name,status) VALUES('Membership repair fixture','ACTIVE') RETURNING id")).rows[0].id;
  const legacyChair = await createUser('Legacy chair', 'Legacy chair profession', { status: 'ACTIVE', role: 'PRESIDENT', title: 'PRESIDENT' });
  const successor = await createUser('Successor', 'Successor profession');
  await pool.query("UPDATE users SET subscription_plan='12_MONTHS', subscription_end_date=now()+interval '8 months' WHERE id=$1", [legacyChair.id]);
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','MEMBER')", [legacyChair.id,repairGroup]);
  const readMemberState = async userId => (await pool.query(`SELECT u.subscription_plan,u.subscription_end_date,u.role,gm.role AS group_role,gm.joined_at
    FROM users u JOIN group_members gm ON gm.user_id=u.id WHERE u.id=$1 AND gm.group_id=$2`, [userId,repairGroup])).rows[0];
  const originalState = await readMemberState(legacyChair.id);
  const restorePath = '/admin/membership/members/' + legacyChair.id + '/restore';
  const repairDetail = '/admin/groups/' + repairGroup + '/detail';
  const groupMembersPath = '/groups/' + repairGroup + '/members';
  const presidentPath = '/admin/groups/' + repairGroup + '/president';
  await expectStatus(call('GET', groupMembersPath, legacyChair.id), 403);
  const pendingRepair = (await expectStatus(call('GET', repairDetail, admin.id), 200)).members.find(row => row.id === legacyChair.id);
  assert.equal(pendingRepair.can_restore_membership, true);
  assert.equal(pendingRepair.group_role, 'MEMBER');
  await expectStatus(call('POST', restorePath, legacyChair.id, {groupId:repairGroup}), 403);
  await expectStatus(call('PUT', presidentPath, legacyChair.id, {userId:legacyChair.id,expectedUserId:legacyChair.id}), 403);
  await expectStatus(call('PUT', presidentPath, admin.id, {userId:successor.id,expectedUserId:legacyChair.id}), 400);

  const restores = await Promise.all(Array.from({length:2}, () =>
    expectStatus(call('POST', restorePath, admin.id, {groupId:repairGroup}), 200)));
  assert.equal(restores.filter(row => row.created).length, 1);
  assert.deepEqual(await readMemberState(legacyChair.id), originalState);
  const {rows: [restored]} = await pool.query(`SELECT o.id, o.terms_version,o.accepted_at,count(t.offer_id)::int AS tasks
    FROM membership_offers o LEFT JOIN membership_intro_tasks t ON t.offer_id=o.id
    WHERE o.user_id=$1 GROUP BY o.id`, [legacyChair.id]);
  assert.equal(restored.terms_version, 'admin-uzlastirma');
  assert.equal(restored.accepted_at, null);
  assert.equal(restored.tasks, 1);
  assert.equal((await expectStatus(call('GET', repairDetail, admin.id), 200)).members[0].can_restore_membership, false);
  await expectStatus(call('GET', groupMembersPath, legacyChair.id), 200);
  await expectStatus(call('PUT', presidentPath, admin.id, {userId:legacyChair.id,expectedUserId:legacyChair.id}), 200);
  const privateSettings = {
    meeting_link: 'https://example.invalid/private-meeting',
    visitor_email_subject: 'Fixture visitor subject',
    visitor_email_template: 'Fixture visitor template',
  };
  await pool.query(`UPDATE groups SET meeting_link=$2,visitor_email_subject=$3,visitor_email_template=$4 WHERE id=$1`,
    [repairGroup, ...Object.values(privateSettings)]);
  const groupFrom = rows => rows.find(row => row.id === repairGroup);
  const readSettings = ({meeting_link, visitor_email_subject, visitor_email_template}) =>
    ({meeting_link, visitor_email_subject, visitor_email_template});
  const ownerGroupsResponse = await call('GET', '/user/groups', legacyChair.id);
  assert.equal(ownerGroupsResponse.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(readSettings(groupFrom(await expectStatus(ownerGroupsResponse, 200))), privateSettings);
  const legacyOwnerPath = '/user/groups?userId=' + legacyChair.id.toUpperCase();
  assert.deepEqual(readSettings(groupFrom(await expectStatus(call('GET', legacyOwnerPath, legacyChair.id), 200))), privateSettings);
  await expectStatus(call('GET', '/user/groups'), 401);
  await expectStatus(call('GET', '/user/groups?userId=invalid', legacyChair.id), 400);
  await expectStatus(call('GET', legacyOwnerPath, outsider.id), 403);
  const hiddenSettings = {meeting_link: null, visitor_email_subject: null, visitor_email_template: null};
  for (const reader of [outsider, first]) {
    assert.deepEqual(readSettings(groupFrom(await expectStatus(call('GET', '/groups', reader.id), 200))), hiddenSettings);
    assert.deepEqual(readSettings(await expectStatus(call('GET', '/groups/' + repairGroup, reader.id), 200)), hiddenSettings);
  }
  for (const reader of [legacyChair, admin]) {
    assert.deepEqual(readSettings(groupFrom(await expectStatus(call('GET', '/groups', reader.id), 200))), privateSettings);
    assert.deepEqual(readSettings(await expectStatus(call('GET', '/groups/' + repairGroup, reader.id), 200)), privateSettings);
  }
  const visitorFixture = (await pool.query(`INSERT INTO visitors(inviter_id,name,email,phone,visited_at,status,group_id)
    VALUES($1,'Fixture visitor','fixture-visitor@example.invalid','05000000000',now(),'PENDING',$2) RETURNING id`, [admin.id, repairGroup])).rows[0].id;
  const visitorsPath = '/groups/' + repairGroup + '/visitors';
  await expectStatus(call('GET', visitorsPath), 401);
  await expectStatus(call('GET', '/groups/invalid/visitors', admin.id), 400);
  for (const reader of [outsider, first]) await expectStatus(call('GET', visitorsPath, reader.id), 403);
  for (const reader of [legacyChair, admin]) {
    const row = (await expectStatus(call('GET', visitorsPath, reader.id), 200)).find(item => item.id === visitorFixture);
    assert.equal(row.phone, '05000000000');
    assert.equal(row.email, 'fixture-visitor@example.invalid');
  }
  await expectStatus(call('GET', '/admin/membership/unlinked-members', outsider.id), 403);
  const unlinked = await createUser('Kaydı eksik üye', 'Fixture unlinked', { status: 'ACTIVE' });
  await pool.query("INSERT INTO group_members(user_id,group_id,status,role) VALUES($1,$2,'ACTIVE','MEMBER')", [unlinked.id, repairGroup]);
  const unlinkedIds = async () => (await expectStatus(call('GET', '/admin/membership/unlinked-members', admin.id), 200)).members.map(row => row.id);
  assert.ok((await unlinkedIds()).includes(unlinked.id));
  await expectStatus(call('GET', visitorsPath, unlinked.id), 403);
  await expectStatus(call('POST', '/admin/membership/candidates/' + unlinked.id + '/place-member', admin.id, { groupId: repairGroup, plan: '12_MONTHS' }), 200);
  assert.ok(!(await unlinkedIds()).includes(unlinked.id));
  const memberView = (await expectStatus(call('GET', visitorsPath, unlinked.id), 200)).find(row => row.id === visitorFixture);
  assert.equal(memberView.name, 'Fixture visitor');
  assert.ok(!('phone' in memberView) && !('email' in memberView));
  await pool.query('DELETE FROM group_members WHERE user_id=$1 AND group_id=$2', [unlinked.id, repairGroup]);
  await pool.query('DELETE FROM visitors WHERE id=$1', [visitorFixture]);
  console.log('Group privacy contract PASS: owner-scoped memberships and scoped settings on both group reads.');
  assert.deepEqual(await readMemberState(legacyChair.id), {...originalState, group_role:'PRESIDENT'});
  for (const suffix of ['members','events','visitors','activities','substitutes','referrals']) {
    assert.ok(Array.isArray(await expectStatus(call('GET', '/groups/' + repairGroup + '/' + suffix, legacyChair.id), 200)));
  }
  const degreePath = degreeReviewPath + '/' + restored.id + '/approve';
  await expectStatus(call('POST', degreePath, admin.id, {degree:'III'}), 200);
  await expectStatus(call('POST', degreePath, admin.id, {degree:'III'}), 200);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM membership_degree_grants WHERE user_id=$1 AND degree=$2', [legacyChair.id,'III'])).rows[0].n, 1);

  const directPath = '/admin/membership/candidates/' + successor.id + '/place-member';
  const directBody = {groupId:repairGroup,plan:'4_MONTHS'};
  await expectStatus(call('POST', directPath, admin.id, directBody), 200);
  const directState = await readMemberState(successor.id);
  await expectStatus(call('POST', directPath, admin.id, directBody), 200);
  await expectStatus(call('POST', directPath, admin.id, {...directBody,plan:'12_MONTHS'}), 409);
  assert.deepEqual(await readMemberState(successor.id), directState);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM membership_offers WHERE user_id=$1', [successor.id])).rows[0].n, 1);
  await expectStatus(call('PUT', presidentPath, admin.id, {userId:successor.id,expectedUserId:null}), 409);
  assert.equal((await readMemberState(legacyChair.id)).group_role, 'PRESIDENT');
  await expectStatus(call('PUT', presidentPath, admin.id, {userId:successor.id,expectedUserId:legacyChair.id}), 200);
  assert.equal((await readMemberState(legacyChair.id)).group_role, 'MEMBER');
  assert.deepEqual(await readMemberState(successor.id), {...directState, role:'PRESIDENT',group_role:'PRESIDENT'});
  console.log('Admin membership contract PASS: legacy repair, scoped presidency, activation and degree retries, unchanged subscription and access boundaries.');

  console.log('Membership offer contract PASS: visit to Degree I, scoped event pricing and late legacy payment review.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (apiServer) await new Promise(resolve => apiServer.close(resolve));
  if (gateway.listening) await new Promise(resolve => gateway.close(resolve));
  await pool.end();
}
