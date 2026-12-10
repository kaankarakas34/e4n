import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { inspectOwnership } from '../tools/route-ownership.mjs';

const { DB_HOST, DB_USER, DB_NAME, DATABASE_URL, POSTGRES_URL } = process.env;
assert.equal(DB_HOST, '127.0.0.1');
assert.equal(DB_USER, 'e4n_test');
assert.match(DB_NAME, /^e4n_admin_access_contract\w*$/);
assert.ok(!DATABASE_URL && !POSTGRES_URL);
const secret = 'isolated-admin-access-fixture';
Object.assign(process.env, {
  NODE_ENV: 'test', VERCEL: '1', JWT_SECRET: secret,
  MEMBERSHIP_OFFER_CHECKOUT: 'paused',
  MEMBERSHIP_OFFER_VISITS_FROM: new Date(Date.now() - 3600000).toISOString(),
  KABUMI_WEBHOOK_SECRET: 'local-kabumi-fixture',
});
const { default: pool } = await import('../src/config/db.js');
const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
await applyVersionedSchema();
const { default: app } = await import('../src/index.js');
const server = createServer(app);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;

const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
const actor = (email, role, accountStatus) => one(`INSERT INTO users(name,email,profession,role,account_status)
  VALUES('Authorization fixture',$1,$2,$3,$4) RETURNING id,role`, [email, email.split('@')[0], role, accountStatus]);
function request(method, path, user, payload = {}) {
  const authorization = user ? { Authorization: 'Bearer ' + jwt.sign({ id: user.id, role: user.role }, secret) } : {};
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  return fetch(base + path, {
    method, headers: { ...authorization, ...(write ? { 'Content-Type': 'application/json' } : {}) },
    ...(write ? { body: JSON.stringify(payload) } : {}),
  });
}
async function status(method, path, user, expected, payload) {
  const response = await request(method, path, user, payload);
  assert.equal(response.status, expected, method + ' ' + path);
  return response;
}

try {
  const member = await actor('access-member@example.invalid', 'MEMBER', 'ACTIVE');
  const chair = await actor('access-chair@example.invalid', 'MEMBER', 'ACTIVE');
  const admin = await actor('access-admin@example.invalid', 'ADMIN', 'ACTIVE');
  const inactive = await actor('access-inactive@example.invalid', 'ADMIN', 'RESTRICTED');
  const group = await one("INSERT INTO groups(name,status) VALUES ('Authorized group','ACTIVE') RETURNING id");
  const otherGroup = await one("INSERT INTO groups(name,status) VALUES ('Unrelated group','ACTIVE') RETURNING id");
  await pool.query(`INSERT INTO group_members(user_id,group_id,status,role)
    VALUES($1,$2,'ACTIVE','PRESIDENT'),($3,$2,'ACTIVE','MEMBER')`, [chair.id, group.id, member.id]);
  const { active, errors } = inspectOwnership();
  assert.deepEqual(errors, []);
  const removedPath = '/api/admin/power-team-settings';
  const adminRoutes = active.filter(route => route.path.startsWith('/api/admin/'));
  assert.ok(adminRoutes.some(route => route.method === 'POST'));
  assert.ok(adminRoutes.some(route => route.method === 'DELETE'));
  for (const route of adminRoutes) {
    const url = route.path.replace(/:[^/]+/g, member.id);
    await status(route.method, url, member, route.path === removedPath ? 410 : 403);
  }

  const legacyAdminRoutes = [
    ['POST','/api/reports/finalize-period'], ['POST','/api/reports/score-adjustment'],
    ['GET','/api/reports/low-score-evaluations'], ['POST','/api/reports/apply-low-score-removals'],
    ['PUT','/api/users/:id'], ['POST','/api/professions'], ['PUT','/api/professions/:id'],
    ['DELETE','/api/professions/:id'], ['POST','/api/visitors/:id/convert'], ['GET','/api/public-visitors'],
    ['POST','/api/events'], ['PUT','/api/events/:id'], ['DELETE','/api/events/:id'],
    ['POST','/api/lms/courses'], ['PUT','/api/lms/courses/:id'], ['DELETE','/api/lms/courses/:id'],
    ['POST','/api/lms/courses/:id/lessons'], ['PUT','/api/lms/lessons/:id'], ['DELETE','/api/lms/lessons/:id'],
    ['POST','/api/lms/lessons/:id/materials'], ['DELETE','/api/lms/materials/:id'],
    ['POST','/api/lms/exams'], ['DELETE','/api/lms/exams/:id'],
    ['POST','/api/groups'], ['PUT','/api/groups/:id'], ['DELETE','/api/groups/:id'],
    ['POST','/api/shuffle/save'], ['GET','/api/memberships'], ['POST','/api/memberships'],
    ['PUT','/api/memberships/:id'], ['POST','/api/memberships/extend'], ['POST','/api/memberships/:id/remind'],
    ['GET','/api/payments/history'],
  ];
  for (const [method, path] of legacyAdminRoutes) {
    assert.ok(active.some(route => route.method === method && route.path === path), path);
    await status(method, path.replace(':id', group.id), member, 403);
  }
  await status('GET', '/api/admin/system-settings', null, 401);
  await status('GET', '/API/ADMIN/KABUMI/BOOKINGS', member, 403);
  const previousAdminClaim = { ...member, role: 'ADMIN' };
  await status('GET', '/api/admin/system-settings', previousAdminClaim, 403);
  await status('POST', '/api/admin/system-settings', inactive, 403);
  await status('GET', '/api/payments/history', previousAdminClaim, 403);
  await status('GET', '/api/admin/system-settings', admin, 200);
  await status('GET', '/api/admin/kabumi/bookings', admin, 200);
  await status('GET', '/api/users/me', member, 200);
  await status('GET', '/api/admin/group-catalog', chair, 403);
  await status('GET', '/api/groups/' + group.id + '/membership-approvals', chair, 200);
  await status('GET', '/api/groups/' + otherGroup.id + '/membership-approvals', chair, 403);
  await status('POST', '/api/groups/' + group.id + '/visit-rights', member, 403,
    { email: 'someone@example.invalid', introConfirmed: true });
  await status('POST', '/api/documents', member, 403);
  await status('PUT', '/api/groups/' + group.id + '/members/' + chair.id, member, 403, { status: 'INACTIVE' });
  const assignment = { userId: member.id, groupTitle: 'EDUCATION_COORD', expectedUserId: null };
  await status('POST', '/api/admin/assign-role', chair, 403,
    { userId: member.id, contextId: group.id, type: 'GROUP', role: 'MEMBER', groupTitle: 'EDUCATION_COORD' });
  await status('PUT', '/api/groups/' + group.id + '/responsibilities', member, 403, assignment);
  await status('PUT', '/api/groups/' + otherGroup.id + '/responsibilities', chair, 403, assignment);
  await status('PUT', '/api/groups/' + group.id + '/responsibilities', chair, 400, { ...assignment, groupTitle: 'PRESIDENT' });
  await status('PUT', '/api/groups/' + group.id + '/responsibilities', chair, 200, assignment);
  assert.deepEqual(await one('SELECT role,group_title FROM users WHERE id=$1', [member.id]),
    { role: 'MEMBER', group_title: 'EDUCATION_COORD' });
  await status('GET', '/api/reports/score-ledger?userId=' + chair.id, member, 403);

  const activeCourse = await one("INSERT INTO courses(title,status) VALUES ('Published fixture','ACTIVE') RETURNING id");
  const draft = await one("INSERT INTO courses(title,status) VALUES ('Draft fixture','DRAFT') RETURNING id");
  const lesson = await one("INSERT INTO lessons(course_id,title) VALUES($1,'Draft lesson') RETURNING id", [draft.id]);
  await pool.query("INSERT INTO materials(lesson_id,type,title,url) VALUES($1,'doc','Draft material','https://example.invalid/private')",
    [lesson.id]);
  const exam = await one("INSERT INTO exams(course_id,title) VALUES($1,'Draft exam') RETURNING id", [draft.id]);
  const publishedExam = await one("INSERT INTO exams(course_id,title) VALUES($1,'Published exam') RETURNING id", [activeCourse.id]);
  await pool.query(`INSERT INTO questions(exam_id,type,question_text,options,correct_answers,score)
    SELECT id,'single','Fixture question','["A","B"]','["A"]',1 FROM exams WHERE id=ANY($1::uuid[])`, [[exam.id, publishedExam.id]]);
  await status('GET', '/api/courses/' + draft.id, member, 403);
  await status('GET', '/api/lms/courses/' + draft.id, member, 403);
  await status('GET', '/api/lms/courses/' + activeCourse.id, member, 200);
  await status('GET', '/api/lms/courses/' + draft.id, admin, 200);
  await status('POST', '/api/lms/courses/' + draft.id + '/enroll', member, 403);
  await status('POST', '/api/lms/exams/' + exam.id + '/attempts', member, 404);
  for (const path of [
    '/api/lms/courses/' + draft.id + '/lessons',
    '/api/lms/courses/' + draft.id + '/exams',
    '/api/lms/lessons/' + lesson.id + '/materials',
    '/api/lms/exams/' + exam.id + '/questions',
  ]) {
    assert.deepEqual(await (await status('GET', path, member, 200)).json(), []);
    assert.equal((await (await status('GET', path, admin, 200)).json()).length, 1);
  }
  assert.ok(!(await (await status('GET', '/api/lms/exams', member, 200)).json()).some(row => row.id === exam.id));
  assert.deepEqual(await (await status('GET', '/api/lms/exams/' + exam.id + '/questions', previousAdminClaim, 200)).json(), []);
  const publishedQuestions = '/api/lms/exams/' + publishedExam.id + '/questions';
  const memberQuestions = await (await status('GET', publishedQuestions, member, 200)).json();
  assert.equal(memberQuestions.length, 1);
  assert.ok(!('correct_answers' in memberQuestions[0]) && !('correct' in memberQuestions[0]));
  assert.ok((await (await status('GET', publishedQuestions, admin, 200)).json())[0].correct_answers);
  console.log('Admin access PASS:', adminRoutes.length, 'admin routes,', legacyAdminRoutes.length,
    'legacy admin routes, current roles, chair scope, and member-only published learning.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await new Promise(resolve => server.close(resolve));
  await pool.end();
}
