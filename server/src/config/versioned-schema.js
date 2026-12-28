import { membershipPilotEnabled } from '../membership-pilot.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from './db.js';
import { runMigrations } from './migrate.js';
import { readPublicSchemaCatalog } from './schema-catalog.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const initSource = readFileSync(path.join(serverDir, 'init.sql'), 'utf8');
const seedMarker = '-- SEED DATA (Örnek Veriler)';
if (!initSource.includes(seedMarker)) throw new Error('init.sql seed boundary was not found');
const initSql = initSource.split(seedMarker)[0];
const runtimeSource = readFileSync(path.join(serverDir, 'migrations/0002_runtime_extensions.js'), 'utf8');
const legacySql = readFileSync(path.join(serverDir, 'migrations/0003_legacy_tables.sql'), 'utf8');
const notificationSql = readFileSync(path.join(serverDir, 'migrations/0004_notifications_contract.sql'), 'utf8');
const publicVisitorInviterSql = readFileSync(path.join(serverDir, 'migrations/0005_public_visitor_inviter.sql'), 'utf8');
const registrationConsentsSql = readFileSync(path.join(serverDir, 'migrations/0006_registration_consents.sql'), 'utf8');

const meetingRequestsSql = readFileSync(path.join(serverDir, 'migrations/0007_meeting_requests.sql'), 'utf8');
const paymentInitiationSql = readFileSync(path.join(serverDir, 'migrations/0008_payment_initiation.sql'), 'utf8');
const supportMutationsSql = readFileSync(path.join(serverDir, 'migrations/0009_support_mutations.sql'), 'utf8');
const scoreHistorySql = readFileSync(path.join(serverDir, 'migrations/0010_score_history.sql'), 'utf8');

const directMessagesSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261004160911_direct_messages.sql'), 'utf8');

function checksum(source) {
  return createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex');
}

// The reviewed October production rollout recorded 0002 before the visitor
// status constraint changed. Its original ledger entry remains valid.
const historicalRuntimeExtensionsChecksum = '25e07848b65fc8349d1a94fd9acfb01aac4317ae960bbe40d3e201bb31b8f69a';

const documentsSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261005055302_document_library.sql'), 'utf8');

const invoicesSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261005062305_invoice_files.sql'), 'utf8');
const groupSettingsSql = readFileSync(path.join(serverDir, 'migrations/0014_group_meeting_settings.sql'), 'utf8');
const groupMembershipStateSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261005141434_group_membership_state.sql'), 'utf8');
const groupCapacityInvariantSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261007111807_group_capacity_invariant.sql'), 'utf8');
const subscriptionReminderDeliverySql = readFileSync(path.join(serverDir, 'supabase/migrations/20261007115111_subscription_reminder_delivery.sql'), 'utf8');
const webJobRunsSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261007165758_web_job_runs.sql'), 'utf8');
const shuffleExecutionSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261007172331_shuffle_execution_history.sql'), 'utf8');
const membershipHistorySql = readFileSync(path.join(serverDir, 'supabase/migrations/20261007181257_group_membership_history.sql'), 'utf8');
const eventRegistrationStatusSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261008081425_event_registration_status.sql'), 'utf8');
const eventAttendanceVerificationSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261008092049_event_attendance_verification.sql'), 'utf8');
const selfProfileFieldsSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261008145443_self_profile_fields.sql'), 'utf8');
const groupMeetingAttendanceSql = readFileSync(path.join(serverDir, 'supabase/migrations/20261008191226_group_meeting_attendance.sql'), 'utf8');
const normalRegistrationSql=readFileSync(path.join(serverDir,'supabase/migrations/20261009083750_open_normal_registration.sql'),'utf8');
const membershipContextSql=readFileSync(path.join(serverDir,'supabase/migrations/20261009073843_membership_operation_context.sql'),'utf8');
const companyBillingSql=readFileSync(path.join(serverDir,'supabase/migrations/20261009115143_required_company_billing.sql'),'utf8');
const groupApplicationSql=readFileSync(path.join(serverDir,'supabase/migrations/20261009140000_group_application_workflow.sql'),'utf8');
const membershipOfferSql=readFileSync(path.join(serverDir,'migrations/0029_membership_offer_checkout.sql'),'utf8');
const membershipVisitRightsSql=readFileSync(path.join(serverDir,'migrations/0030_membership_visit_rights.sql'),'utf8');
const membershipIntroScheduleSql=readFileSync(path.join(serverDir,'migrations/0031_membership_intro_schedule.sql'),'utf8');
const membershipIntroCompletionSql=readFileSync(path.join(serverDir,'migrations/0032_membership_intro_completion.sql'),'utf8');
const membershipOrientationSql=readFileSync(path.join(serverDir,'migrations/0033_membership_orientation.sql'),'utf8');
const membershipOrientationApprovalSql=readFileSync(path.join(serverDir,'migrations/0034_membership_orientation_approval.sql'),'utf8');
const membershipIntroFollowupsSql=readFileSync(path.join(serverDir,'migrations/0035_membership_intro_followups.sql'),'utf8');
const membershipOrientationReminderSql=readFileSync(path.join(serverDir,'migrations/0036_membership_orientation_reminder.sql'),'utf8');
const membershipJourneyTimelineSql=readFileSync(path.join(serverDir,'migrations/0037_membership_journey_timeline.sql'),'utf8');
const membershipPaymentReviewSql=readFileSync(path.join(serverDir,'migrations/0038_membership_payment_review.sql'),'utf8');
const membershipTrainingContributionSql=readFileSync(path.join(serverDir,'migrations/0039_membership_training_contribution_index.sql'),'utf8');
const membershipIntroRequestsSql=readFileSync(path.join(serverDir,'migrations/0040_membership_intro_requests.sql'),'utf8');
const membershipIntroAppointmentsSql=readFileSync(path.join(serverDir,'migrations/0050_membership_intro_appointments.sql'),'utf8');
const membershipRecoverySql=readFileSync(path.join(serverDir,'migrations/0051_membership_visit_and_offer_recovery.sql'),'utf8');
const kabumiBookingsSql = readFileSync(path.join(serverDir, 'migrations/0052_kabumi_bookings.sql'), 'utf8');
const memberFormsSql = readFileSync(path.join(serverDir, 'migrations/0054_member_forms.sql'), 'utf8');
const degreeGrantsSql = readFileSync(path.join(serverDir, 'migrations/0055_membership_degree_grants.sql'), 'utf8');
const introHostsSql = readFileSync(path.join(serverDir, 'migrations/0057_intro_hosts.sql'), 'utf8');
const introBookingMeetSql = readFileSync(path.join(serverDir, 'migrations/0058_intro_booking_meet.sql'), 'utf8');
const introCalendarSql = readFileSync(path.join(serverDir, 'migrations/0056_intro_calendar_and_crm.sql'), 'utf8');
const membershipHeadlessLmsCourseSql=readFileSync(path.join(serverDir,'migrations/0041_membership_headless_lms_course.sql'),'utf8');
const membershipHeadlessLmsAssignmentsSql=readFileSync(path.join(serverDir,'migrations/0042_membership_headless_lms_assignments.sql'),'utf8');
const membershipHeadlessLmsLessonCompletionsSql=readFileSync(path.join(serverDir,'migrations/0043_membership_headless_lms_lesson_completions.sql'),'utf8');
const membershipHeadlessLmsCourseResumeSql=readFileSync(path.join(serverDir,'migrations/0044_membership_headless_lms_course_resume.sql'),'utf8');
const membershipHeadlessLmsExamsSql=readFileSync(path.join(serverDir,'migrations/0045_membership_headless_lms_exams.sql'),'utf8');
const membershipHeadlessLmsExamTimersSql=readFileSync(path.join(serverDir,'migrations/0046_membership_headless_lms_exam_timers.sql'),'utf8');
const membershipHeadlessLmsExamCeuSql=readFileSync(path.join(serverDir,'migrations/0047_membership_headless_lms_exam_ceu.sql'),'utf8');
const membershipHeadlessLmsLessonDocumentsSql=readFileSync(path.join(serverDir,'migrations/0048_membership_headless_lms_lesson_documents.sql'),'utf8');
const membershipHeadlessLmsCourseRevisionsSql=readFileSync(path.join(serverDir,'migrations/0049_membership_headless_lms_course_revisions.sql'),'utf8');
const versions = [
  { version: '0001_init_schema', checksum: checksum(initSql), apply: client => client.query(initSql) },
  { version: '0002_runtime_extensions', checksum: checksum(runtimeSource), apply: client => runMigrations(client) },
  { version: '0003_legacy_tables', checksum: checksum(legacySql), apply: client => client.query(legacySql) },
  { version: '0004_notifications_contract', checksum: checksum(notificationSql), apply: client => client.query(notificationSql) },
  { version: '0005_public_visitor_inviter', checksum: checksum(publicVisitorInviterSql), apply: client => client.query(publicVisitorInviterSql) },
  { version: '0006_registration_consents', checksum: checksum(registrationConsentsSql), apply: client => client.query(registrationConsentsSql) },
  { version: '0007_meeting_requests', checksum: checksum(meetingRequestsSql), apply: client => client.query(meetingRequestsSql) },
  { version: '0008_payment_initiation', checksum: checksum(paymentInitiationSql), apply: client => client.query(paymentInitiationSql) },
  { version: '0009_support_mutations', checksum: checksum(supportMutationsSql), apply: client => client.query(supportMutationsSql) },
  { version: '0010_score_history', checksum: checksum(scoreHistorySql), apply: client => client.query(scoreHistorySql) },
  { version: '0011_direct_messages', checksum: checksum(directMessagesSql), apply: client => client.query(directMessagesSql) },
  { version: '0012_document_library', checksum: checksum(documentsSql), apply: client => client.query(documentsSql) },
  { version: '0013_invoice_files', checksum: checksum(invoicesSql), apply: client => client.query(invoicesSql) },
  { version: '0014_group_meeting_settings', checksum: checksum(groupSettingsSql), apply: client => client.query(groupSettingsSql) },
  { version: '0015_group_membership_state', checksum: checksum(groupMembershipStateSql), apply: client => client.query(groupMembershipStateSql) },
  { version: '0016_group_capacity_invariant', checksum: checksum(groupCapacityInvariantSql), apply: client => client.query(groupCapacityInvariantSql) },
  { version: '0017_subscription_reminder_delivery', checksum: checksum(subscriptionReminderDeliverySql), apply: client => client.query(subscriptionReminderDeliverySql) },
  { version: '0018_web_job_runs', checksum: checksum(webJobRunsSql), apply: client => client.query(webJobRunsSql) },
  { version: '0019_shuffle_execution_history', checksum: checksum(shuffleExecutionSql), apply: client => client.query(shuffleExecutionSql) },
  { version: '0020_group_membership_history', checksum: checksum(membershipHistorySql), apply: client => client.query(membershipHistorySql) },
  { version: '0021_event_registration_status', checksum: checksum(eventRegistrationStatusSql), apply: client => client.query(eventRegistrationStatusSql) },
  { version: '0022_event_attendance_verification', checksum: checksum(eventAttendanceVerificationSql), apply: client => client.query(eventAttendanceVerificationSql) },
  { version: '0023_self_profile_fields', checksum: checksum(selfProfileFieldsSql), apply: client => client.query(selfProfileFieldsSql) },
  { version: '0024_group_meeting_attendance', checksum: checksum(groupMeetingAttendanceSql), apply: client => client.query(groupMeetingAttendanceSql) },
  { version: '0025_membership_operation_context', checksum: checksum(membershipContextSql), apply: client => client.query(membershipContextSql) },
  { version: '0026_open_normal_registration', checksum: checksum(normalRegistrationSql), apply: client => client.query(normalRegistrationSql) },
  { version: '0027_required_company_billing', checksum: checksum(companyBillingSql), apply: client => client.query(companyBillingSql) },
  { version: '0028_group_application_workflow', checksum: checksum(groupApplicationSql), apply: client => client.query(groupApplicationSql) },
  { version: '0029_membership_offer_checkout', checkoutPilot: true, checksum: checksum(membershipOfferSql), apply: client => client.query(membershipOfferSql) },
  { version: '0030_membership_visit_rights', checkoutPilot: true, checksum: checksum(membershipVisitRightsSql), apply: client => client.query(membershipVisitRightsSql) },
  { version: '0031_membership_intro_schedule', checkoutPilot: true, checksum: checksum(membershipIntroScheduleSql), apply: client => client.query(membershipIntroScheduleSql) },
  { version: '0032_membership_intro_completion', checkoutPilot: true, checksum: checksum(membershipIntroCompletionSql), apply: client => client.query(membershipIntroCompletionSql) },
  { version: '0033_membership_orientation', checkoutPilot: true, checksum: checksum(membershipOrientationSql), apply: client => client.query(membershipOrientationSql) },
  { version: '0034_membership_orientation_approval', checkoutPilot: true, checksum: checksum(membershipOrientationApprovalSql), apply: client => client.query(membershipOrientationApprovalSql) },
  { version: '0035_membership_intro_followups', checkoutPilot: true, checksum: checksum(membershipIntroFollowupsSql), apply: client => client.query(membershipIntroFollowupsSql) },
  { version: '0036_membership_orientation_reminder', checkoutPilot: true, checksum: checksum(membershipOrientationReminderSql), apply: client => client.query(membershipOrientationReminderSql) },
  { version: '0037_membership_journey_timeline', checkoutPilot: true, checksum: checksum(membershipJourneyTimelineSql), apply: client => client.query(membershipJourneyTimelineSql) },
  { version: '0038_membership_payment_review', checkoutPilot: true, checksum: checksum(membershipPaymentReviewSql), apply: client => client.query(membershipPaymentReviewSql) },
  { version: '0039_membership_training_contribution_index', checkoutPilot: true, checksum: checksum(membershipTrainingContributionSql), apply: client => client.query(membershipTrainingContributionSql) },
  { version: '0040_membership_intro_requests', checkoutPilot: true, checksum: checksum(membershipIntroRequestsSql), apply: client => client.query(membershipIntroRequestsSql) },
  { version: '0041_membership_headless_lms_course', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsCourseSql), apply: client => client.query(membershipHeadlessLmsCourseSql) },
  { version: '0042_membership_headless_lms_assignments', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsAssignmentsSql), apply: client => client.query(membershipHeadlessLmsAssignmentsSql) },
  { version: '0043_membership_headless_lms_lesson_completions', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsLessonCompletionsSql), apply: client => client.query(membershipHeadlessLmsLessonCompletionsSql) },
  { version: '0044_membership_headless_lms_course_resume', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsCourseResumeSql), apply: client => client.query(membershipHeadlessLmsCourseResumeSql) },
  { version: '0045_membership_headless_lms_exams', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsExamsSql), apply: client => client.query(membershipHeadlessLmsExamsSql) },
  { version: '0046_membership_headless_lms_exam_timers', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsExamTimersSql), apply: client => client.query(membershipHeadlessLmsExamTimersSql) },
  { version: '0047_membership_headless_lms_exam_ceu', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsExamCeuSql), apply: client => client.query(membershipHeadlessLmsExamCeuSql) },
  { version: '0048_membership_headless_lms_lesson_documents', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsLessonDocumentsSql), apply: client => client.query(membershipHeadlessLmsLessonDocumentsSql) },
  { version: '0049_membership_headless_lms_course_revisions', checkoutPilot: true, checksum: checksum(membershipHeadlessLmsCourseRevisionsSql), apply: client => client.query(membershipHeadlessLmsCourseRevisionsSql) },
  { version: '0050_membership_intro_appointments', checkoutPilot: true, checksum: checksum(membershipIntroAppointmentsSql), apply: client => client.query(membershipIntroAppointmentsSql) },
  { version: '0051_membership_visit_and_offer_recovery', checkoutPilot: true, checksum: checksum(membershipRecoverySql), apply: client => client.query(membershipRecoverySql) },
  { version: '0052_kabumi_bookings', checkoutPilot: true, checksum: checksum(kabumiBookingsSql), apply: client => client.query(kabumiBookingsSql) },
  // 0053 (ödeme incelemesi) birleştirilirken bu satırın altına eklenmeli; üretimde 0054 önce uygulandı.
  { version: '0054_member_forms', checkoutPilot: true, checksum: checksum(memberFormsSql), apply: client => client.query(memberFormsSql) },
  { version: '0055_membership_degree_grants', checkoutPilot: true, checksum: checksum(degreeGrantsSql), apply: client => client.query(degreeGrantsSql) },
  { version: '0056_intro_calendar_and_crm', checkoutPilot: true, checksum: checksum(introCalendarSql), apply: client => client.query(introCalendarSql) },
  { version: '0057_intro_hosts', checkoutPilot: true, checksum: checksum(introHostsSql), apply: client => client.query(introHostsSql) },
  { version: '0058_intro_booking_meet', checkoutPilot: true, checksum: checksum(introBookingMeetSql), apply: client => client.query(introBookingMeetSql) },
];

// Captured twice from init.sql without demo seeds on isolated PostgreSQL 17.11.
// This is only a known legacy Docker starting point, not the live Supabase schema.
const legacyInitCatalogChecksum = 'd7a001bc5a1dbb9361108c811ae610f8266da31a5e84fdc0530949f8ae616f09';
const legacyInitSourceChecksum = 'e0946a07494ee6bbce09bfc0d7c5bb934d0937b1db7d7b902d1b5090ced9c947';
// 9 October production backup, restored with all public rows/ACL before review.
const reviewedProductionCatalogChecksum = 'ebf1356134a29ea627d185931083ed730d6550fb9d0c5fa55b3b517b985bedc5';
// PG17.6 deparses the same 18 varchar-array CHECKs with an outer text[] cast.
// Both complete catalogs were compared against the same restored data backup.
const reviewedLiveCatalogChecksum = 'dbf0b95589036323d57af0b2c70b25386d7511cac9da85bec55024350402549c';
const productionBaselineAccessSql = readFileSync(path.join(serverDir,'supabase/migrations/20261009125645_production_baseline_access.sql'),'utf8');

// Rehearsal only. Live Supabase requires a separately reviewed migration path.
export async function applyVersionedSchema({ dbPool = pool, adoptLegacyInit = false, reconcileReviewedProduction = false } = {}) {
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(4020, 1)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
      )
    `);
    const { rows: appliedRows } = await client.query('SELECT version, checksum FROM schema_migrations');
    const appliedByVersion = new Map(appliedRows.map(row => [row.version, row.checksum]));
    let adoptedLegacyInit = false;
    let reconciledProductionCatalog = null;
    if (appliedRows.length === 0) {
      const { rows } = await client.query(`
        SELECT COUNT(*)::int AS count FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations'
      `);
      if (rows[0].count !== 0) {
        if (reconcileReviewedProduction) {
          if (versions[0].checksum !== legacyInitSourceChecksum) throw new Error('Reviewed reconciliation init source changed');
          const catalog = await readPublicSchemaCatalog(client);
          const catalogChecksum=checksum(JSON.stringify(catalog));
          if (![reviewedProductionCatalogChecksum,reviewedLiveCatalogChecksum].includes(catalogChecksum)) throw new Error('Production catalog drifted from reviewed backup');
          // Execute the idempotent init reconciliation; do not stamp unexecuted migrations.
          // Existing columns, rows, privileges and RLS remain in place.
          reconciledProductionCatalog = catalogChecksum;
        } else {
        if (!adoptLegacyInit) throw new Error('Existing unversioned schema requires reviewed baseline adoption');
        if (versions[0].checksum !== legacyInitSourceChecksum) {
          throw new Error('init.sql changed since the legacy adoption baseline was reviewed');
        }
        const catalog = await readPublicSchemaCatalog(client);
        if (checksum(JSON.stringify(catalog)) !== legacyInitCatalogChecksum) {
          throw new Error('Existing schema does not match the known init.sql baseline');
        }
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)',
          [versions[0].version, versions[0].checksum]);
        appliedByVersion.set(versions[0].version, versions[0].checksum);
        adoptedLegacyInit = true;
        }
      }
    }
    for (const version of appliedByVersion.keys()) {
      if (!versions.some(item => item.version === version)) throw new Error(`Unknown schema version: ${version}`);
    }
    let missingEarlierVersion = false;
    for (const item of versions) {
      if (!appliedByVersion.has(item.version)) missingEarlierVersion = true;
      else if (missingEarlierVersion) throw new Error(`Out-of-order schema history at ${item.version}`);
    }

    const newlyApplied = [];
    for (const item of versions) {
      const recorded = appliedByVersion.get(item.version);
      if (recorded) {
        const reviewedHistoricalRuntime = item.version === '0002_runtime_extensions' && recorded === historicalRuntimeExtensionsChecksum;
        if (recorded !== item.checksum && !reviewedHistoricalRuntime) throw new Error(`Schema version checksum changed: ${item.version}`);
        continue;
      }
      if (item.checkoutPilot && !membershipPilotEnabled()) continue;
      await item.apply(client);
      await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [item.version, item.checksum]);
      newlyApplied.push(item.version);
    }
    if (reconciledProductionCatalog) {
      await client.query(productionBaselineAccessSql);
      await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS baseline_catalog_sha256 TEXT; ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS execution_origin TEXT; ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS baseline_access_sha256 TEXT');
      await client.query("UPDATE schema_migrations SET baseline_catalog_sha256=$1, execution_origin='reviewed_production_reconciliation', baseline_access_sha256=$2 WHERE version='0001_init_schema'",[reconciledProductionCatalog,checksum(productionBaselineAccessSql)]);
    }
    await client.query('COMMIT');
    return { applied: newlyApplied, adoptedLegacyInit, reconciledProductionCatalog, totalVersions: appliedByVersion.size + newlyApplied.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
