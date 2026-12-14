import { groupError } from './group-capacity.js';

const PAGE_SIZE = 25;
export const candidateVisitEligibility = cutover => `v.status IN ('PENDING','INVITED','ATTENDED')
  AND r.granted_at>=${cutover} AND v.visited_at>=${cutover} AND btrim(u.profession)<>''`;
export const visitOffered = 'EXISTS(SELECT 1 FROM membership_offers o WHERE o.visit_id=v.id)';
const activationReasons = new Map([
  ['GROUP_INACTIVE', 'Grup aktif değil.'],
  ['GROUP_CAPACITY_FULL', 'Grupta boş yer kalmadı.'],
  ['MEMBERSHIP_SEAT_CONFLICT', 'Adayın veya meslek kategorisinin aktif grup kaydı var.'],
  ['OFFER_REVIEW_REQUIRED', 'Teklif veya ziyaret kaydı incelenmeli.'],
  ['MEMBERSHIP_REVIEW_REQUIRED', 'Adayın hesabı incelenmeli.'],
]);

export function membershipActivationReason(issue) {
  return activationReasons.get(issue) ?? 'Üyelik aktivasyonu incelenmeli.';
}

function currentStage(row, paid) {
  if (row.member_approved_at) return 'MEMBER';
  if (row.activated_at) return 'NEW_MEMBER';
  if (row.activation_status === 'BLOCKED') return 'ACTIVATION_BLOCKED';
  if (paid) return 'PAYMENT_CONFIRMED';
  const paymentStatus = row.payment_attempts.at(-1)?.status;
  if (paymentStatus === 'PENDING') return 'PAYMENT_PENDING';
  if (row.offer_ended) return 'OFFER_ENDED';
  if (paymentStatus === 'FAILED') return 'PAYMENT_FAILED';
  if (row.accepted_at) return 'PAYMENT_REQUIRED';
  if (row.offer_id) return 'OFFER_PENDING';
  if (row.visit_confirmed_at) return 'MEMBERSHIP_DECISION';
  if (row.visit_status === 'NO_SHOW') return 'VISIT_NO_SHOW';
  if (row.visit_scheduled_at) return row.visit_in_future ? 'VISIT_SCHEDULED' : 'VISIT_CONFIRMATION';
  return 'BOOKING_REQUIRED';
}

function summarize(row) {
  const paid = row.payment_verified;
  const status = currentStage(row, paid);
  const events = [
    row.intro_requested_at && ['INTRO_REQUESTED', row.intro_requested_at],
    row.intro_appointment_created_at && ['INTRO_APPOINTMENT_SCHEDULED', row.intro_appointment_created_at,
      { scheduledFor: row.intro_appointment_starts_at, scheduledUntil: row.intro_appointment_ends_at }],
    ['VISIT_RIGHT_GRANTED', row.granted_at, row.intro_confirmed ? { introConfirmed: true } : undefined],
    ...row.closed_visits.flatMap(visit => [
      ['VISIT_SCHEDULED', visit.booked_at, { scheduledFor: visit.scheduled_for }],
      [visit.status === 'CANCELLED' ? 'VISIT_CANCELLED' : 'VISIT_NO_SHOW', visit.closed_at,
        { scheduledFor: visit.scheduled_for, ...(visit.note ? { note: visit.note } : {}) }],
    ]),
    row.visit_scheduled_at && ['VISIT_SCHEDULED', row.visit_booked_at, { scheduledFor: row.visit_scheduled_at }],
    row.visit_status === 'NO_SHOW' && ['VISIT_NO_SHOW', null],
    row.visit_confirmed_at && ['VISIT_CONFIRMED', row.visit_confirmed_at],
    ...row.previous_offers.flatMap(offer => [
      ['OFFER_ISSUED', offer.issued_at],
      ...(offer.accepted_at ? [['OFFER_ACCEPTED', offer.accepted_at]] : []),
      ['OFFER_ENDED', offer.expires_at],
    ]),
    row.offer_id && ['OFFER_ISSUED', row.offer_issued_at],
    row.accepted_at && ['OFFER_ACCEPTED', row.accepted_at],
    status === 'OFFER_ENDED' && ['OFFER_ENDED', row.offer_ended_at],
    ...row.payment_attempts.flatMap((attempt, index) => {
      const details = { paymentAttempt: index + 1 };
      const paymentEvents = [['PAYMENT_STARTED', attempt.created_at, details]];
      if (attempt.status === 'FAILED') {
        paymentEvents.push(['PAYMENT_FAILED', attempt.updated_at, details]);
      }
      if (['SUCCESS', 'PAID'].includes(attempt.status)) {
        paymentEvents.push(['PAYMENT_CONFIRMED', attempt.updated_at, details]);
      }
      return paymentEvents;
    }),
    (row.activation_blocked_at || status === 'ACTIVATION_BLOCKED') && ['ACTIVATION_BLOCKED', row.activation_blocked_at],
    row.activated_at && ['NEW_MEMBER', row.activated_at],
    row.first_meeting_date && ['FIRST_MEETING_SCHEDULED', row.first_meeting_created_at,
      { scheduledFor: row.first_meeting_date }],
    row.first_birebir_at && ['FIRST_MEETING_COMPLETED', row.first_birebir_at],
    ...row.follow_up_records.flatMap((meeting, index) => {
      const details = { followUp: index + 1 };
      const planned = ['FOLLOW_UP_SCHEDULED', meeting.planned_at, {
        ...details,
        ...(meeting.scheduled_for ? { scheduledFor: meeting.scheduled_for } : {}),
      }];
      return meeting.completed_at ? [planned, ['FOLLOW_UP_COMPLETED', meeting.completed_at, details]] : [planned];
    }),
    row.required_videos > 0 && row.declared_videos === row.required_videos
      && ['ORIENTATION_VIDEOS_DECLARED', row.last_video_declaration_at],
    row.rules_accepted_at && ['RULES_ACCEPTED', row.rules_accepted_at],
    row.review_notified_at && ['CHAIR_REVIEW_NOTIFIED', row.review_notified_at],
    row.member_approved_at && ['MEMBER', row.member_approved_at],
  ];
  return {
    id: row.id,
    name: row.name,
    status,
    offerId: row.activated_at ? row.offer_id : null,
    activationReason: status === 'ACTIVATION_BLOCKED'
      ? membershipActivationReason(row.activation_issue)
      : null,
    events: events.filter(Boolean)
      .sort(([, left], [, right]) => left && right ? Date.parse(left) - Date.parse(right) : Number(!left) - Number(!right))
      .map(([kind, at, details]) => ({ kind, at, ...details })),
    ...(row.required_videos > 0 ? {
      orientationVideos: { declared: row.declared_videos, required: row.required_videos },
    } : {}),
    ...(row.is_admin ? { adminUserId: row.user_id } : {}),
    ...(row.open_support_count > 0 ? { openSupport: { count: row.open_support_count, userId: row.user_id } } : {}),
    ...(row.review_offer_id ? { reviewOfferId: row.review_offer_id } : {}),
    ...(row.due_visit_id ? { visitActionId: row.due_visit_id } : {}),
  };
}

export async function readMembershipJourney(pool, { groupId, actorId, startsAt, after, localAppointmentPilot = false }) {
  const { rows: [result] } = await pool.query(`WITH permitted AS (
      SELECT g.id,actor.role='ADMIN' AS is_admin,g.status='ACTIVE' AND chair.user_id IS NOT NULL AS can_review
      FROM groups g JOIN users actor ON actor.id=$2 AND actor.account_status='ACTIVE'
      LEFT JOIN group_members chair ON chair.group_id=g.id AND chair.user_id=actor.id
        AND chair.status='ACTIVE' AND chair.role='PRESIDENT'
      WHERE g.id=$1 AND (actor.role='ADMIN' OR chair.user_id IS NOT NULL)
    ), cohort AS (
      SELECT r.id,r.user_id,g.id AS group_id,g.is_admin,g.can_review,r.granted_at,intro.requested_at AS intro_requested_at,
        intro.id AS intro_request_id,
        r.granted_by IS NOT NULL AS intro_confirmed,v.id AS visit_id,
        v.created_at AS visit_booked_at,v.visited_at AS visit_scheduled_at,v.status AS visit_status,
        v.visited_at>now() AS visit_in_future,c.confirmed_at AS visit_confirmed_at,
        EXISTS (SELECT 1 FROM visitors historic WHERE historic.membership_visit_right_id=r.id
          AND historic.membership_visit_closed_at IS NOT NULL) AS previously_booked,
        o.id AS offer_id,o.issued_at AS offer_issued_at,o.accepted_at,o.activated_at,o.activation_status,o.activation_issue,o.activation_blocked_at,
        EXISTS (SELECT 1 FROM membership_offers historic WHERE historic.visit_id=v.id AND historic.user_id=r.user_id
          AND historic.superseded_at IS NOT NULL AND historic.accepted_at IS NOT NULL) AS previously_accepted,
        least(o.revoked_at,o.expires_at) AS offer_ended_at,
        (o.revoked_at IS NOT NULL OR o.expires_at<=now()) AS offer_ended,
        EXISTS(SELECT 1 FROM payment_transactions verified
          WHERE verified.membership_offer_id=o.id AND verified.user_id=r.user_id
            AND verified.status IN ('SUCCESS','PAID')) AS payment_verified,
        approval.approved_at AS member_approved_at
      FROM permitted g JOIN membership_visit_rights r ON r.group_id=g.id
      LEFT JOIN membership_intro_requests intro ON intro.user_id=r.user_id AND intro.requested_at<=r.granted_at
      LEFT JOIN visitors v ON v.id=r.booked_visit_id AND v.group_id=g.id AND v.inviter_id=r.user_id
      LEFT JOIN membership_visit_checks c ON c.visit_id=v.id
      LEFT JOIN membership_offers o ON o.visit_id=v.id AND o.group_id=g.id AND o.user_id=r.user_id AND o.superseded_at IS NULL
      LEFT JOIN membership_orientation_approvals approval ON approval.offer_id=o.id
      WHERE r.granted_at>=$3 AND r.granted_at<=now() AND r.user_id IS NOT NULL
    ), funnel AS (
      SELECT count(*)::int AS granted,
        count(*) FILTER (WHERE visit_scheduled_at IS NOT NULL OR previously_booked)::int AS booked,
        count(visit_confirmed_at)::int AS visited,
        count(offer_id)::int AS offered,
        count(*) FILTER (WHERE accepted_at IS NOT NULL OR previously_accepted)::int AS accepted,
        count(*) FILTER (WHERE payment_verified)::int AS paid,
        count(activated_at)::int AS activated,
        count(member_approved_at)::int AS approved
      FROM cohort
    ), selected AS (
      SELECT c.* FROM cohort c LEFT JOIN cohort cursor ON cursor.id=$4
      WHERE $4::uuid IS NULL OR (c.granted_at,c.id)<(cursor.granted_at,cursor.id)
      ORDER BY c.granted_at DESC,c.id DESC LIMIT $5
    ), page_payments AS (
      SELECT r.id,
        jsonb_agg(jsonb_build_object('status',p.status,'created_at',p.created_at,'updated_at',p.updated_at)
          ORDER BY p.created_at ASC NULLS FIRST,p.merchant_oid) AS attempts
      FROM selected r JOIN payment_transactions p ON p.membership_offer_id=r.offer_id AND p.user_id=r.user_id
      GROUP BY r.id
    ), page_follow_ups AS (
      SELECT r.id,
        jsonb_agg(jsonb_build_object('planned_at',f.phone_confirmed_at,'scheduled_for',meeting.meeting_date,'completed_at',f.completed_at)
          ORDER BY f.phone_confirmed_at,f.id) AS records
      FROM selected r JOIN membership_intro_followups f ON f.offer_id=r.offer_id
      LEFT JOIN one_to_ones meeting ON meeting.id=f.meeting_id AND meeting.requester_id=r.user_id
      GROUP BY r.id
    ), page AS (
      SELECT r.*,u.name,
        ${localAppointmentPilot ? `appointment.created_at AS intro_appointment_created_at,
          appointment.starts_at AS intro_appointment_starts_at,appointment.ends_at AS intro_appointment_ends_at,` : ''}
        CASE WHEN r.can_review AND v.visited_at<=now() AND ${candidateVisitEligibility('$3')}
          AND NOT ${visitOffered} THEN v.id END AS due_visit_id,
        coalesce(pay.attempts,'[]'::jsonb) AS payment_attempts,
        coalesce(follow_ups.records,'[]'::jsonb) AS follow_up_records,
        coalesce((SELECT jsonb_agg(jsonb_build_object('booked_at',d.created_at,'scheduled_for',d.visited_at,
          'closed_at',d.membership_visit_closed_at,'status',d.status,'note',d.membership_visit_close_note))
          FROM visitors d WHERE d.membership_visit_right_id=r.id AND d.membership_visit_closed_at IS NOT NULL), '[]'::jsonb) AS closed_visits,
        coalesce((SELECT jsonb_agg(jsonb_build_object('issued_at',h.issued_at,'accepted_at',h.accepted_at,'expires_at',h.expires_at))
          FROM membership_offers h WHERE h.visit_id=r.visit_id AND h.user_id=r.user_id AND h.superseded_at IS NOT NULL), '[]'::jsonb) AS previous_offers,
        first_meeting.created_at AS first_meeting_created_at,first_meeting.meeting_date AS first_meeting_date,
        t.completed_at AS first_birebir_at,orientation.rules_accepted_at,orientation.review_notified_at,
        jsonb_array_length(program.videos) AS required_videos,
        video_progress.declared_videos,video_progress.last_video_declaration_at,
        CASE WHEN r.is_admin THEN (
          SELECT count(*)::int FROM tickets WHERE user_id=r.user_id AND status='OPEN'
        ) END AS open_support_count,
        CASE WHEN r.can_review AND r.activation_status='NEW_MEMBER' AND u.account_status='ACTIVE' AND EXISTS (
          SELECT 1 FROM group_members member
          WHERE member.group_id=r.group_id AND member.user_id=r.user_id AND member.status='ACTIVE'
        ) THEN r.offer_id END AS review_offer_id
      FROM selected r
      JOIN users u ON u.id=r.user_id
      ${localAppointmentPilot ? `LEFT JOIN membership_intro_appointments appointment
        ON r.is_admin AND appointment.request_id=r.intro_request_id AND appointment.state='SCHEDULED'
        AND appointment.created_at BETWEEN r.intro_requested_at AND r.granted_at` : ''}
      LEFT JOIN visitors v ON v.id=r.visit_id
      LEFT JOIN page_payments pay ON pay.id=r.id
      LEFT JOIN page_follow_ups follow_ups ON follow_ups.id=r.id
      LEFT JOIN membership_intro_tasks t ON t.offer_id=r.offer_id
      LEFT JOIN one_to_ones first_meeting ON first_meeting.id=t.meeting_id AND first_meeting.requester_id=r.user_id
      LEFT JOIN membership_orientation_records orientation ON orientation.offer_id=r.offer_id
      LEFT JOIN membership_orientation_programs program ON program.id=orientation.program_id
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS declared_videos,max(completion.declared_watched_at) AS last_video_declaration_at
        FROM membership_orientation_video_completions completion
        WHERE completion.offer_id=orientation.offer_id AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(program.videos) video
          WHERE video->>'id'=completion.video_id::text
        )
      ) video_progress ON program.id IS NOT NULL
    ) SELECT EXISTS(SELECT 1 FROM permitted) AS permitted,
      coalesce((SELECT jsonb_agg(page ORDER BY page.granted_at DESC,page.id DESC) FROM page),'[]'::jsonb) AS entries,
      (SELECT to_jsonb(funnel) FROM funnel) AS totals`,
  [groupId, actorId, startsAt, after, PAGE_SIZE + 1]);
  if (!result.permitted) throw groupError('MEMBERSHIP_JOURNEY_FORBIDDEN', 'Üyelik takibi için grup başkanı veya admin yetkisi gerekiyor.', 403);
  return {
    enabled: true,
    rows: result.entries.slice(0, PAGE_SIZE).map(summarize),
    next: result.entries.length > PAGE_SIZE ? result.entries[PAGE_SIZE - 1].id : null,
    funnel: { startsAt: startsAt.toISOString(), totals: result.totals },
  };
}
