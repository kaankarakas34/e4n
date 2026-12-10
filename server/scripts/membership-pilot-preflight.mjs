import { parseArgs } from 'node:util';
import pg from 'pg';
import { isOrientationVideoUrl, membershipPilotEnabled, membershipPaymentsPaused, upcomingPilotVisitDates } from '../src/membership-pilot.js';
import { isUuid, readGroupCapacity } from '../src/group-capacity.js';

const requiredTables = [
  'users', 'groups', 'group_members', 'visitors', 'notifications', 'one_to_ones',
  'payment_transactions', 'membership_intro_requests', 'membership_visit_rights',
  'membership_visit_checks', 'membership_offers', 'membership_intro_tasks',
  'membership_intro_followups', 'membership_orientation_programs', 'membership_orientation_records',
  'membership_orientation_video_completions', 'membership_orientation_approvals', 'achievements', 'user_achievements',
  'kabumi_bookings', 'kabumi_webhook_deliveries',
];
const requiredColumns = [
  ['users', 'business_profile', 'jsonb'],
  ['users', 'group_title', null],
  ['groups', 'meeting_dates', 'jsonb'],
  ['groups', 'meeting_time', 'time'],
  ['one_to_ones', 'updated_at', 'timestamptz'],
  ['payment_transactions', 'membership_offer_id', 'uuid'],
  ['payment_transactions', 'request_key', 'uuid'],
  ['payment_transactions', 'request_fingerprint', null],
  ['payment_transactions', 'initiation_state', null],
  ['payment_transactions', 'membership_review_at', 'timestamptz'],
  ['membership_offers', 'issued_at', 'timestamptz'],
  ['membership_offers', 'activation_blocked_at', 'timestamptz'],
  ['membership_intro_tasks', 'meeting_id', 'uuid'],
  ['membership_intro_tasks', 'scheduled_by', 'uuid'],
  ['membership_intro_tasks', 'completed_by', 'uuid'],
  ['membership_intro_tasks', 'training_contributor_id', 'uuid'],
  ['membership_orientation_programs', 'videos', 'jsonb'],
  ['membership_orientation_records', 'review_notified_at', 'timestamptz'],
  ['user_achievements', 'achievement_id', 'uuid'],
  ['user_achievements', 'earned_at', 'timestamptz'],
  ['kabumi_bookings', 'source_sent_at', 'timestamptz'],
].map(([table_name, column_name, expected_type]) => ({ table_name, column_name, expected_type }));
const sipaySettings = ['SIPAY_API_URL', 'SIPAY_APP_ID', 'SIPAY_APP_SECRET', 'SIPAY_MERCHANT_KEY'];

function readSettings(env, now) {
  const offerHours = Number(env.MEMBERSHIP_OFFER_VALID_HOURS);
  const cutover = Date.parse(env.MEMBERSHIP_OFFER_VISITS_FROM ?? '');
  return {
    pilotEnabled: membershipPilotEnabled(env),
    paymentsPaused: membershipPaymentsPaused(env),
    visitCutoverConfigured: Number.isFinite(cutover),
    visitCutoverInFuture: cutover > +now,
    offerTermsConfigured: Boolean(env.MEMBERSHIP_OFFER_TERMS_VERSION?.trim() && env.MEMBERSHIP_OFFER_TERMS_TEXT?.trim()),
    offerValidityConfigured: Number.isSafeInteger(offerHours) && offerHours >= 1 && offerHours <= 8760,
    missingSipaySettings: sipaySettings.filter(name => !env[name]?.trim()),
  };
}

function summarizeOrientationProgram(program) {
  if (!program) return null;
  const { version, minimumBirebirs } = program;
  const videos = Array.isArray(program.videos) ? program.videos : [];
  const seen = new Set();
  let invalidVideoCount = 0;
  for (const video of videos) {
    const id = video?.id;
    if (!isUuid(id) || id !== id.toLowerCase() || seen.has(id) ||
        typeof video.title !== 'string' || !video.title.trim() || !isOrientationVideoUrl(video.url)) {
      invalidVideoCount++;
    }
    if (isUuid(id)) seen.add(id);
  }
  return { version, minimumBirebirs, videoCount: videos.length, invalidVideoCount };
}

async function readPilotPreflight(client) {
  const { rows: missing } = await client.query(
    "SELECT name FROM unnest($1::text[]) AS required(name) WHERE to_regclass('public.' || name) IS NULL ORDER BY name",
    [requiredTables],
  );
  const { rows: columnProblems } = await client.query(`
    SELECT required.table_name || '.' || required.column_name AS column,
      required.expected_type AS "expectedType",
      format_type(a.atttypid,a.atttypmod) AS "actualType"
    FROM jsonb_to_recordset($1::jsonb) AS required(table_name text, column_name text, expected_type text)
    JOIN pg_class c ON c.oid=to_regclass('public.' || required.table_name)
    LEFT JOIN pg_attribute a ON a.attrelid=c.oid AND a.attname=required.column_name AND a.attnum>0 AND NOT a.attisdropped
    WHERE a.attnum IS NULL OR (required.expected_type IS NOT NULL AND a.atttypid<>to_regtype(required.expected_type)::oid)
    ORDER BY required.table_name,required.column_name`, [JSON.stringify(requiredColumns)]);
  const now = new Date();
  const report = {
    checkedAt: now.toISOString(),
    settings: readSettings(process.env, now),
    missingDatabaseTables: missing.map(({ name }) => name),
    databaseColumnProblems: columnProblems,
    database: null,
  };
  if (missing.length || columnProblems.length) return report;

  const { rows: [accounts] } = await client.query(
    "SELECT count(*)::int AS total, count(*) FILTER (WHERE role='ADMIN' AND account_status='ACTIVE')::int AS active_admins FROM users",
  );
  const { rows: groups } = await client.query(`SELECT g.id,g.name,g.meeting_dates,g.meeting_time::text,
      to_char(now() AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD HH24:MI:SS') AS local_now,
      count(gm.user_id) FILTER (WHERE gm.role='PRESIDENT' AND u.account_status='ACTIVE')::int AS active_presidents,
      count(gm.user_id) FILTER (WHERE u.role IS DISTINCT FROM 'ADMIN' AND NOT EXISTS (
        SELECT 1 FROM membership_offers o
        WHERE o.user_id=gm.user_id AND o.group_id=g.id AND o.activation_status='NEW_MEMBER'
      ))::int AS legacy_active_memberships
    FROM groups g
    LEFT JOIN group_members gm ON gm.group_id=g.id AND gm.status='ACTIVE'
    LEFT JOIN users u ON u.id=gm.user_id
    WHERE g.status='ACTIVE'
    GROUP BY g.id
    ORDER BY g.name,g.id`);
  const capacityByGroup = new Map((await readGroupCapacity(client, groups.map(group => group.id)))
    .map(capacity => [capacity.id, capacity]));
  const { rows: [program] } = await client.query(`SELECT version,minimum_birebirs AS "minimumBirebirs",videos
    FROM membership_orientation_programs ORDER BY published_at DESC,id DESC LIMIT 1`);
  const { rows: [payments] } = await client.query(`SELECT count(*) FILTER (WHERE p.membership_offer_id IS NOT NULL AND p.status='PENDING')::int AS "pendingOfferPayments",
      count(*) FILTER (WHERE p.status='PENDING' AND p.initiation_state IS DISTINCT FROM 'NOT_SENT')::int AS "unsettledGatewayPayments",
      count(*) FILTER (WHERE o.id IS NOT NULL AND o.activation_status IS DISTINCT FROM 'NEW_MEMBER'
        AND p.status IN ('SUCCESS','PAID'))::int AS "verifiedWithoutActivation",
      count(*) FILTER (WHERE to_jsonb(p)->>'membership_review_at' IS NOT NULL
        AND p.status IN ('SUCCESS','PAID'))::int AS "legacyReviews"
    FROM payment_transactions p
    LEFT JOIN membership_offers o ON o.id=p.membership_offer_id AND o.user_id=p.user_id
    WHERE p.action_type='membership'`);
  return {
    ...report,
    database: {
      accountCount: accounts.total,
      activeAdminCount: accounts.active_admins,
      groups: groups.map(group => {
        const capacity = capacityByGroup.get(group.id);
        return {
          id: group.id,
          name: group.name,
          activePresidents: group.active_presidents,
          legacyActiveMemberships: group.legacy_active_memberships,
          occupiedSeats: capacity.member_records,
          availableSeats: capacity.available_seats,
          roleAmbiguous: capacity.role_ambiguous,
          upcomingVisitDays: new Set(upcomingPilotVisitDates(group)).size,
        };
      }),
      orientationProgram: summarizeOrientationProgram(program),
      payments,
    },
  };
}

function readCheckArguments() {
  const { values: { check, group } } = parseArgs({
    options: { check: { type: 'string' }, group: { type: 'string' } },
  });
  if (check === undefined && group === undefined) return null;
  if (!['paused', 'sales'].includes(check) || !isUuid(group)) throw new Error('Invalid pilot check arguments');
  return { expectedMode: check, groupId: group.toLowerCase() };
}

function evaluateReadiness(report, check) {
  const { settings, database } = report;
  const sales = check.expectedMode === 'sales';
  const modeMatches = sales ? settings.pilotEnabled && !settings.paymentsPaused : settings.paymentsPaused;
  const checks = [
    [modeMatches, 'PILOT_MODE_MISMATCH'],
    [settings.visitCutoverConfigured, 'VISIT_CUTOVER_MISSING'],
    [!settings.visitCutoverInFuture, 'VISIT_CUTOVER_IN_FUTURE'],
    [report.missingDatabaseTables.length === 0, 'PILOT_TABLES_MISSING'],
    [report.databaseColumnProblems.length === 0, 'PILOT_SCHEMA_COLUMNS_INVALID'],
  ];
  if (sales) checks.push(
    [settings.offerTermsConfigured, 'OFFER_TERMS_MISSING'],
    [settings.offerValidityConfigured, 'OFFER_VALIDITY_INVALID'],
  );
  if (sales || database?.payments.unsettledGatewayPayments > 0) {
    checks.push([settings.missingSipaySettings.length === 0, 'SIPAY_SETTINGS_MISSING']);
  }
  if (database) {
    const group = database.groups.find(item => item.id === check.groupId);
    checks.push(
      [database.activeAdminCount > 0, 'ACTIVE_ADMIN_MISSING'],
      [Boolean(database.orientationProgram), 'ORIENTATION_PROGRAM_MISSING'],
      [Boolean(group), 'PILOT_GROUP_NOT_ACTIVE'],
    );
    if (database.orientationProgram) {
      checks.push([database.orientationProgram.videoCount > 0 && database.orientationProgram.invalidVideoCount === 0,
        'ORIENTATION_PROGRAM_VIDEOS_INVALID']);
    }
    if (group) {
      checks.push([group.activePresidents > 0, 'ACTIVE_PRESIDENT_MISSING']);
      if (sales) checks.push(
        [!group.roleAmbiguous, 'GROUP_ROLE_AMBIGUOUS'],
        [group.availableSeats > 0, 'GROUP_SEATS_FULL'],
        [group.upcomingVisitDays > 0, 'GROUP_VISIT_DATE_MISSING'],
      );
    }
  }
  const blockers = checks.filter(([passed]) => !passed).map(([, code]) => code);
  return { ...check, ready: blockers.length === 0, blockers };
}

async function main() {
  let check;
  try {
    check = readCheckArguments();
  } catch {
    console.error('Usage: node server/scripts/membership-pilot-preflight.mjs [--check=paused|sales --group=<group-uuid>]');
    process.exitCode = 1;
    return;
  }
  const url = process.env.E4N_PREFLIGHT_DATABASE_URL;
  if (!url) {
    console.error('E4N_PREFLIGHT_DATABASE_URL is required for the database being reviewed.');
    process.exitCode = 1;
    return;
  }
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 5000 });
  let client;
  try {
    client = await pool.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL statement_timeout='15s'");
    const report = await readPilotPreflight(client);
    await client.query('ROLLBACK');
    if (check) {
      report.readiness = evaluateReadiness(report, check);
      if (!report.readiness.ready) process.exitCode = 2;
    }
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
    console.error('Pilot preflight could not read the specified database (' + code + ').');
    process.exitCode = 1;
  } finally {
    client?.release();
    await pool.end();
  }
}

await main();
