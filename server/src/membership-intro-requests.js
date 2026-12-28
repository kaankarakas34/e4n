import { groupError, isUuid } from './group-capacity.js';
import { getMembershipReferral, recordMembershipReferral, resolveReferrer } from './membership-referrals.js';
import { kabumiAppointmentsEnabled } from './kabumi-webhook.js';

// Grubu olmayan eski hesaplar da adaydır (ürün kararı, 10 Aralık 2026): hesap yaşı sorulmaz.
// $2 (pilot başlangıcı) çağıranların parametre sırası bozulmasın diye sorguda kalır.
export const candidateAccountFilter = `$2::timestamptz IS NOT NULL AND u.role='MEMBER'
  AND u.account_status IN ('ACTIVE','UNSUBSCRIBED','PENDING')`;

export const awaitingVisit = `NOT EXISTS (
    SELECT 1 FROM group_members gm WHERE gm.user_id=u.id AND gm.status='ACTIVE'
  ) AND NOT EXISTS (
    SELECT 1 FROM membership_visit_rights r WHERE r.user_id=u.id
  )`;

const kabumiBooking = `(SELECT jsonb_build_object(
    'status',booking.status,'startsAt',booking.starts_at,'endsAt',booking.ends_at,
    'meetUrl',CASE WHEN booking.status='confirmed' THEN booking.meet_url END,
    'hosts',(SELECT coalesce(jsonb_agg(host->>'name'),'[]'::jsonb) FROM jsonb_array_elements(booking.hosts) host))
  FROM kabumi_bookings booking
  WHERE request.id IS NOT NULL AND booking.is_intro AND booking.guest_email=lower(btrim(u.email))
    AND (booking.user_id IS NULL OR booking.user_id=u.id)
  ORDER BY (booking.status='confirmed' AND booking.ends_at>=now()) DESC,
    booking.source_sent_at DESC,booking.kabumi_booking_id DESC LIMIT 1)`;

// Görüşme artık E4N takviminden seçilir; eski Kabumi randevusu yalnız E4N kaydı yoksa gösterilir.
const introAppointment = () => `,coalesce((SELECT jsonb_build_object(
    'status',CASE WHEN booking.state='cancelled' THEN 'cancelled' ELSE 'confirmed' END,
    'startsAt',slot.starts_at,'endsAt',slot.ends_at,
    'meetUrl',CASE WHEN booking.state='confirmed' THEN nullif(coalesce(booking.meet_url,slot.meet_url),'') END,'hosts',jsonb_build_array(host.name))
  FROM intro_bookings booking JOIN intro_slots slot ON slot.id=booking.slot_id JOIN intro_hosts host ON host.id=slot.host_id
  JOIN public_visitors visitor ON visitor.id=booking.visitor_id
  WHERE request.id IS NOT NULL AND lower(btrim(visitor.email))=lower(btrim(u.email))
  ORDER BY (booking.state='confirmed') DESC,booking.created_at DESC LIMIT 1)
  ${kabumiAppointmentsEnabled() ? ',' + kabumiBooking : ''}) AS "introAppointment"`;

export async function readIntroRequest(client, userId, cutover, { localAppointmentPilot = false } = {}) {
  const { rows: [result] } = await client.query(`SELECT request.requested_at AS "requestedAt"
    ${introAppointment()}
    ${localAppointmentPilot ? `,CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
      'startsAt',a.starts_at,'endsAt',a.ends_at) END AS "localAppointment"` : ''}
    FROM users u LEFT JOIN membership_intro_requests request ON request.user_id=u.id
    ${localAppointmentPilot ? `LEFT JOIN membership_intro_appointments a ON a.request_id=request.id
      AND a.state='SCHEDULED'` : ''}
    WHERE u.id=$1 AND ${candidateAccountFilter} AND ${awaitingVisit}`, [userId, cutover]);
  if (!result) return null;
  const { requestedAt, localAppointment, introAppointment: booking } = result;
  return { requestedAt, ...(localAppointment ? { localAppointment } : {}), ...(booking ? { introAppointment: booking } : {}) };
}

// Pilot başladıktan sonra kayıt olup henüz tanışma saati seçmemiş adaylar (admin görür).
export async function listWaitingCandidates(pool, actorId, cutover) {
  const { rows } = await pool.query(`SELECT u.id,u.name,u.email,u.phone,u.created_at AS "createdAt"
    FROM users u
    WHERE EXISTS(SELECT 1 FROM users actor WHERE actor.id=$1 AND actor.role='ADMIN' AND actor.account_status='ACTIVE')
      AND ${candidateAccountFilter} AND ${awaitingVisit} AND u.created_at >= $2::timestamptz
      AND NOT EXISTS(SELECT 1 FROM membership_intro_requests r WHERE r.user_id=u.id)
    ORDER BY u.created_at DESC,u.id LIMIT 100`, [actorId, cutover]);
  return { candidates: rows };
}

// Grupta aktif olduğu hâlde üyelik kaydı açılmamış, bu yüzden aday ekranı gören üyeler (admin görür).
export async function listUnlinkedMembers(pool, actorId) {
  const { rows } = await pool.query(`SELECT u.id,u.name,u.email,g.id AS "groupId",g.name AS "groupName",
      (u.account_status='ACTIVE' AND u.subscription_plan IS NOT NULL AND u.subscription_end_date>now()) IS TRUE AS subscribed
    FROM users u JOIN group_members gm ON gm.user_id=u.id AND gm.status='ACTIVE'
    JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
    WHERE EXISTS(SELECT 1 FROM users actor WHERE actor.id=$1 AND actor.role='ADMIN' AND actor.account_status='ACTIVE')
      AND u.role='MEMBER' AND u.account_status IN ('ACTIVE','UNSUBSCRIBED','PENDING')
      AND NOT EXISTS(SELECT 1 FROM membership_offers o WHERE o.user_id=u.id
        AND o.activation_status='NEW_MEMBER' AND o.superseded_at IS NULL)
    ORDER BY g.name,u.name,u.id LIMIT 100`, [actorId]);
  return { members: rows };
}

export async function saveIntroRequest(client, userId, cutover, ref) {
  const existing = await readIntroRequest(client, userId, cutover);
  if (!existing) throw groupError('INTRO_REQUEST_UNAVAILABLE', 'Bu hesap için yeni tanışma isteği açılamıyor.', 403);
  if (existing.requestedAt) return existing;
  if (isUuid(ref) && ref.toLowerCase() !== userId.toLowerCase() && !await getMembershipReferral(client, userId)) {
    const referrer = await resolveReferrer(client, { ref }).catch(error => {
      if (error.status === 400) return null;
      throw error;
    });
    await recordMembershipReferral(client, { userId, referrer, source: 'INTRO_REQUEST', referralCode: ref });
  }

  const { rows: [created] } = await client.query(`INSERT INTO membership_intro_requests(user_id)
    VALUES($1) RETURNING id, requested_at AS "requestedAt"`, [userId]);
  await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
    SELECT id,'SYSTEM','Yeni tanışma isteği',
      'Bir aday E4N tanışma görüşmesi istedi. Tanışma isteğini açarak inceleyin.',$1
    FROM users WHERE role='ADMIN' AND account_status='ACTIVE' ORDER BY id`,
  ['/admin?introRequest=' + created.id + '#tanisma-istekleri']);
  return { requestedAt: created.requestedAt };
}

const introPageSize = 50;

export async function listIntroRequests(pool, actorId, cutover, {
  after, requestId, localAppointmentPilot = false, appointmentStatus = null, appointmentEmail = false,
  groupId = null,
}) {
  const pageSize = requestId === null ? introPageSize : 1;
  const includeAppointment = requestId !== null && localAppointmentPilot;
  const includeStatus = requestId === null && localAppointmentPilot;
  const params = [actorId, cutover, after, requestId, pageSize + 1];
  if (includeStatus) params.push(appointmentStatus);
  const groupParameter = groupId === null ? null : '$' + params.push(groupId);
  const groupScope = groupParameter ? ` AND request.appointment_group_id=${groupParameter}::uuid` : '';
  const { rows: [result] } = await pool.query(`WITH permitted AS (
    SELECT 1 FROM users actor WHERE actor.id=$1 AND actor.account_status='ACTIVE' AND
      ${groupParameter ? `EXISTS(SELECT 1 FROM group_members gm JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
        WHERE gm.group_id=${groupParameter}::uuid AND gm.user_id=actor.id AND gm.status='ACTIVE' AND gm.role='PRESIDENT')`
        : "actor.role='ADMIN'"}
  ), anchor AS (
    SELECT request.requested_at,request.id FROM membership_intro_requests request
    WHERE request.id=$3::uuid AND EXISTS(SELECT 1 FROM permitted)${groupScope}
  ), pending AS (
    SELECT request.id, u.id AS "userId", u.name, u.email, u.phone, request.requested_at AS "requestedAt"
      ${introAppointment()}
      ${includeAppointment && appointmentEmail ? ',request.appointment_group_id AS "appointmentGroupId"' : ''}
      ${includeAppointment && appointmentEmail ? `,(SELECT jsonb_build_object(
        'id',old.id,'emailDelivery',CASE WHEN old.cancellation_email_delivery='SENDING'
          AND old.cancellation_email_attempted_at < now()-interval '15 minutes' THEN 'UNKNOWN'
          ELSE old.cancellation_email_delivery END,
        'startsAt',old.starts_at,'endsAt',old.ends_at)
        FROM membership_intro_appointments old WHERE old.request_id=request.id AND old.state='CANCELLED'
        ORDER BY old.cancelled_at DESC,old.id LIMIT 1) AS "lastCancellation"` : ''}
      ${includeAppointment ? `,CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
        'id',a.id,'startsAt',a.starts_at,'endsAt',a.ends_at,'state',a.state
        ${appointmentEmail ? `,'emailDelivery',CASE WHEN a.email_delivery='SENDING'
          AND a.email_attempted_at < now()-interval '15 minutes' THEN 'UNKNOWN' ELSE a.email_delivery END,
          'cancellationPending',a.cancellation_requested_at IS NOT NULL,
          'meetUrl',CASE WHEN a.cancellation_requested_at IS NULL THEN a.meet_url END,
          'hostName',(SELECT name FROM users WHERE id=a.host_id),
          'creatorName',(SELECT name FROM users WHERE id=a.created_by)` : ''}) END AS "localAppointment"` : ''}
      ${includeStatus ? `,coalesce(a.state,'UNPLANNED') AS "appointmentStatus"` : ''}
    FROM membership_intro_requests request JOIN users u ON u.id=request.user_id
    ${localAppointmentPilot ? `LEFT JOIN membership_intro_appointments a ON a.request_id=request.id
      AND a.state IN ('HELD','SCHEDULED')` : ''}
    WHERE request.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM permitted)
      AND ${candidateAccountFilter} AND ${awaitingVisit}${groupScope}
      AND ($3::uuid IS NULL OR (request.requested_at,request.id) > (SELECT requested_at,id FROM anchor))
      AND ($4::uuid IS NULL OR request.id=$4)
      ${includeStatus ? `AND ($6::text IS NULL OR coalesce(a.state,'UNPLANNED')=$6)` : ''}
    ORDER BY request.requested_at,request.id LIMIT $5
  ) SELECT EXISTS(SELECT 1 FROM permitted) AS permitted, ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS cursor_valid,
    coalesce((SELECT jsonb_agg(pending ORDER BY "requestedAt",id) FROM pending),'[]'::jsonb) AS requests`,
  params);
  if (!result.permitted) throw groupError('INTRO_REQUESTS_FORBIDDEN', 'Bu tanışma isteklerini görüntüleme yetkiniz yok.', 403);
  if (!result.cursor_valid) throw groupError('INTRO_CURSOR_INVALID', 'Tanışma istekleri listesini yenileyin.', 400);
  const requests = result.requests.slice(0, pageSize);
  return { requests, next: result.requests.length > pageSize ? requests.at(-1).id : null };
}

export async function assignIntroAppointmentGroup(client, actorId, requestId, groupId, cutover) {
  const { rowCount: admin } = await client.query(
    "SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [actorId]);
  if (!admin) throw groupError('INTRO_APPOINTMENT_FORBIDDEN', 'Grup ataması için aktif admin hesabı gerekli.', 403);
  const { rows: [current] } = await client.query(`
    SELECT request.appointment_group_id FROM membership_intro_requests request JOIN users u ON u.id=request.user_id
    WHERE request.id=$1 AND ${candidateAccountFilter} AND ${awaitingVisit} FOR UPDATE OF request
  `, [requestId, cutover]);
  if (!current) throw groupError('INTRO_APPOINTMENT_REQUEST_CLOSED', 'Bu tanışma isteği artık planlanamıyor.', 404);
  if (current.appointment_group_id === groupId) return { groupId };
  const { rowCount: open } = await client.query(`
    SELECT 1 FROM membership_intro_appointments WHERE request_id=$1 AND state IN ('HELD','SCHEDULED')
  `, [requestId]);
  if (open) throw groupError('INTRO_APPOINTMENT_ALREADY_OPEN', 'Bu isteğin açık bir randevusu var.', 409);
  const { rowCount: group } = await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE'", [groupId]);
  if (!group) throw groupError('GROUP_INACTIVE', 'Aktif bir grup seçin.', 404);
  await client.query('UPDATE membership_intro_requests SET appointment_group_id=$2 WHERE id=$1', [requestId, groupId]);
  await client.query(`
    INSERT INTO notifications(user_id,type,title,message,action_url)
    SELECT gm.user_id,'SYSTEM','Yeni tanışma isteği','Adayla telefonda görüşerek tanışma saatini kaydedin.',$2
    FROM group_members gm JOIN users u ON u.id=gm.user_id AND u.account_status='ACTIVE'
    WHERE gm.group_id=$1 AND gm.role='PRESIDENT' AND gm.status='ACTIVE'
  `, [groupId, '/group-management?tab=membership-intro-requests&group=' + groupId + '&introRequest=' + requestId + '#tanisma-istekleri']);
  return { groupId };
}
