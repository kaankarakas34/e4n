import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 49152 || port > 65535) {
  throw new Error('Pass the port of an isolated loopback test server.');
}
const host = '127.0.0.1';
const user = 'e4ntest';
const database = 'e4n_pilot_preflight_fixture';
const root = new pg.Client({ host, port, user, database: 'postgres', connectionTimeoutMillis: 3000 });
await root.connect();
try {
  await root.query('CREATE DATABASE e4n_pilot_preflight_fixture');
} finally {
  await root.end();
}

const pool = new pg.Pool({ host, port, user, database, connectionTimeoutMillis: 3000 });
const script = fileURLToPath(new URL('../scripts/membership-pilot-preflight.mjs', import.meta.url));
const admin = 'a0000000-0000-4000-8000-000000000001';
const chair = 'a0000000-0000-4000-8000-000000000002';
const group = 'b0000000-0000-4000-8000-000000000001';
const video = 'c0000000-0000-4000-8000-000000000001';
const secondVideo = 'c0000000-0000-4000-8000-000000000002';
const env = {
  ...process.env,
  E4N_PREFLIGHT_DATABASE_URL: `postgresql://${user}@${host}:${port}/${database}`,
  MEMBERSHIP_OFFER_VISITS_FROM: '2026-01-01T00:00:00Z',
  MEMBERSHIP_OFFER_TERMS_VERSION: 'fixture',
  MEMBERSHIP_OFFER_TERMS_TEXT: 'Preflight fixture terms.',
  MEMBERSHIP_OFFER_VALID_HOURS: '24',
  SIPAY_API_URL: 'http://127.0.0.1:1',
  SIPAY_APP_ID: 'fixture-app',
  SIPAY_APP_SECRET: 'fixture-secret',
  SIPAY_MERCHANT_KEY: 'fixture-merchant',
};

function check(mode = 'sales', expectedCode = 0) {
  const result = spawnSync(process.execPath, [script, '--check=' + mode, '--group=' + group], {
    env: { ...env, MEMBERSHIP_OFFER_CHECKOUT: mode === 'sales' ? 'true' : 'paused' },
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(result.status, expectedCode, result.stderr || result.stdout || String(result.error));
  assert.doesNotMatch(result.stdout, /fixture-secret|private-video-detail|Preflight fixture terms/);
  const report = JSON.parse(result.stdout);
  assert.equal(report.readiness.ready, expectedCode === 0);
  return report;
}

try {
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'false';
  const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
  assert.equal((await applyVersionedSchema({ dbPool: pool })).totalVersions, 28);
  assert.ok(check('sales', 2).readiness.blockers.includes('PILOT_TABLES_MISSING'));
  process.env.MEMBERSHIP_OFFER_CHECKOUT = 'true';
  assert.equal((await applyVersionedSchema({ dbPool: pool })).totalVersions, 52);

  const missing = check('paused', 2);
  assert.deepEqual(missing.missingDatabaseTables, []);
  assert.deepEqual(missing.databaseColumnProblems, [{ column: 'users.business_profile', expectedType: 'jsonb', actualType: null }]);
  assert.deepEqual(missing.readiness.blockers, ['PILOT_SCHEMA_COLUMNS_INVALID']);

  await pool.query('ALTER TABLE users ADD COLUMN business_profile text');
  const wrongType = check('sales', 2);
  assert.deepEqual(wrongType.databaseColumnProblems, [{ column: 'users.business_profile', expectedType: 'jsonb', actualType: 'text' }]);
  await pool.query('ALTER TABLE users ALTER COLUMN business_profile TYPE jsonb USING business_profile::jsonb');

  await pool.query(`INSERT INTO users(id,name,email,profession,role,account_status)
    VALUES($1,'Fixture Admin','admin@example.invalid','Fixture','ADMIN','ACTIVE'),
          ($2,'Fixture Chair','chair@example.invalid','Fixture','MEMBER','ACTIVE')`, [admin, chair]);
  await pool.query(`INSERT INTO groups(id,name,status,meeting_time,meeting_dates)
    VALUES($1,'Fixture Group','ACTIVE','17:00',
    jsonb_build_array((now() AT TIME ZONE 'Europe/Istanbul')::date + 1))`, [group]);
  await pool.query(`INSERT INTO group_members(user_id,group_id,role,status)
    VALUES($1,$2,'PRESIDENT','ACTIVE')`, [chair, group]);
  assert.ok(check('sales', 2).readiness.blockers.includes('ORIENTATION_PROGRAM_MISSING'));

  const validVideo = { id: video, title: 'Fixture Video', url: 'https://example.invalid/video' };
  const invalidVideos = [
    validVideo,
    { ...validVideo, title: 'Duplicate Video' },
    { id: secondVideo, title: 'Invalid URL', url: 'https://private-video-detail@example.invalid/video' },
    null,
  ];
  await pool.query(`INSERT INTO membership_orientation_programs(version,rules_text,minimum_birebirs,videos,published_by)
    VALUES('pilot-fixture','Fixture Rules',1,$1,$2)`, [JSON.stringify(invalidVideos), admin]);
  const blocked = check('sales', 2);
  assert.deepEqual(blocked.readiness.blockers, ['ORIENTATION_PROGRAM_VIDEOS_INVALID']);
  assert.deepEqual(blocked.database.orientationProgram, {
    version: 'pilot-fixture', minimumBirebirs: 1, videoCount: 4, invalidVideoCount: 3,
  });
  assert.deepEqual(check('paused', 2).readiness.blockers, blocked.readiness.blockers);

  await pool.query(`UPDATE membership_orientation_programs SET videos=$1 WHERE version='pilot-fixture'`, [JSON.stringify([validVideo])]);
  const readState = async () => (await pool.query(`SELECT
    (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id) FROM users row) AS accounts,
    (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id) FROM groups row) AS groups,
    (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id) FROM membership_orientation_programs row) AS programs`)).rows;
  const before = await readState();
  assert.equal(check().database.orientationProgram.invalidVideoCount, 0);
  check('paused');
  assert.deepEqual(await readState(), before);
  console.log('Pilot preflight contract PASS: 28 to 52, missing and mistyped columns, invalid videos, sales and paused, unchanged database');
} finally {
  await pool.end();
}
