import { randomInt } from 'node:crypto';
import { groupError, isUuid } from './group-capacity.js';
import { candidateAccountFilter } from './membership-intro-requests.js';
import { validIntroMeetUrl } from './membership-intro-calendar.js';

const openStates = "('HELD','SCHEDULED')";
const lockConflict = new Set(['23P01', '23505']);
const serverDate = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/;

function inputPeriod(start, end, now) {
  const from = typeof start === 'string' && serverDate.test(start) ? new Date(start) : NaN;
  const to = typeof end === 'string' && serverDate.test(end) ? new Date(end) : NaN;
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || +from <= now || +to <= +from || +to - +from > 120 * 60_000) {
    throw groupError('INTRO_APPOINTMENT_PERIOD', 'Gelecekte, en fazla iki saatlik bir aralık seçin.', 400);
  }
  return [from.toISOString(), to.toISOString()];
}

const readOpen = async (db, requestId) => (await db.query(
  "SELECT * FROM membership_intro_appointments WHERE request_id=$1 AND state IN " + openStates, [requestId],
)).rows[0];

async function requireOperator(db, actorId, requestId, groupId) {
  const { rowCount } = await (groupId ? db.query(`
    SELECT 1 FROM membership_intro_requests r
    JOIN groups g ON g.id=r.appointment_group_id AND g.status='ACTIVE'
    JOIN group_members gm ON gm.group_id=g.id AND gm.status='ACTIVE' AND gm.role='PRESIDENT'
    JOIN users actor ON actor.id=gm.user_id AND actor.account_status='ACTIVE'
    WHERE r.id=$2 AND g.id=$3 AND actor.id=$1
  `, [actorId, requestId, groupId]) : db.query(
    "SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [actorId]));
  if (!rowCount) throw groupError('INTRO_APPOINTMENT_FORBIDDEN', 'Bu tanışma isteğini planlama yetkiniz yok.', 403);
}

async function eligibleRequest(db, requestId, cutover) {
  const { rowCount } = await db.query(`SELECT 1 FROM membership_intro_requests r JOIN users u ON u.id=r.user_id
    WHERE r.id=$1 AND ${candidateAccountFilter}
      AND NOT EXISTS (SELECT 1 FROM group_members gm WHERE gm.user_id=u.id AND gm.status='ACTIVE')
      AND NOT EXISTS (SELECT 1 FROM membership_visit_rights vr WHERE vr.user_id=u.id)
    FOR UPDATE OF r`, [requestId, cutover]);
  if (!rowCount) throw groupError('INTRO_APPOINTMENT_REQUEST_CLOSED', 'Bu tanışma isteği artık planlanamıyor.', 404);
}

async function tx(pool, run) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

function samePeriod(row, start, end) {
  return +new Date(row.starts_at) === +new Date(start) && +new Date(row.ends_at) === +new Date(end);
}

function publicAppointment(row) {
  return { id: row.id, hostId: row.host_id, startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(), state: row.state, meetUrl: row.meet_url };
}

async function refreshScheduledMeet({ pool, calendar, cutover }, { actorId, requestId, groupId, start, end }, appointment) {
  if (appointment.meet_url || typeof calendar.read !== 'function') return publicAppointment(appointment);

  let event;
  try {
    event = await calendar.read(appointment.id, { start, end });
  } catch {
    // The booking is already confirmed. A failed link read leaves it available for a later retry.
    return publicAppointment(appointment);
  }
  if (event?.eventId !== appointment.provider_event_id || !validIntroMeetUrl(event.meetUrl)) {
    return publicAppointment(appointment);
  }

  return tx(pool, async db => {
    await eligibleRequest(db, requestId, cutover);
    await requireOperator(db, actorId, requestId, groupId);
    const { rows: [resolved] } = await db.query(`UPDATE membership_intro_appointments
      SET meet_url=coalesce(meet_url,$3)
      WHERE id=$1 AND provider_event_id=$2 AND state='SCHEDULED' AND starts_at=$4 AND ends_at=$5
      RETURNING *`, [appointment.id, event.eventId, event.meetUrl, start, end]);
    if (!resolved) throw groupError('INTRO_APPOINTMENT_CHANGED', 'Tanışma randevusu değişti. İsteği yeniden açın.', 409);
    return publicAppointment(resolved);
  });
}

export async function scheduleIntroAppointment({ pool, calendar, hostCalendars, cutover, now = Date.now(), pick = randomInt },
                                               { actorId, requestId, groupId = null, start, end }) {
  if (!isUuid(requestId) || (groupId !== null && !isUuid(groupId))) {
    throw groupError('INTRO_APPOINTMENT_REQUEST_INVALID', 'Geçerli bir tanışma isteği açın.', 400);
  }
  const [from, to] = inputPeriod(start, end, now);
  const retry = await tx(pool, async db => {
    await requireOperator(db, actorId, requestId, groupId);
    await eligibleRequest(db, requestId, cutover);
    return readOpen(db, requestId);
  });
  let hold = retry;
  if (!hold) {
    const validHostIds = Object.keys(hostCalendars ?? {}).filter(id => isUuid(id));
    const { rows: active } = await pool.query(
      "SELECT id FROM users WHERE id=ANY($1::uuid[]) AND (role='ADMIN' OR id=$2) AND account_status='ACTIVE' ORDER BY id",
      [validHostIds, groupId ? actorId : null],
    );
    if (!active.length) throw groupError('INTRO_APPOINTMENT_HOSTS_UNCONFIGURED', 'Tanışma sorumluları henüz tanımlı değil.', 503);
    const available = await calendar.freeHosts({
      hostCalendars: Object.fromEntries(active.map(({ id }) => [id, hostCalendars[id]])), start: from, end: to,
    });
    const valid = new Set(active.map(({ id }) => id));
    const options = [...new Set(available.filter(id => valid.has(id)))];
    while (options.length && !hold) {
      const [hostId] = options.splice(pick(options.length), 1);
      try {
        hold = await tx(pool, async db => {
          await eligibleRequest(db, requestId, cutover);
          await requireOperator(db, actorId, requestId, groupId);
          const existing = await readOpen(db, requestId);
          if (existing) return existing;
          const { rows: [created] } = await db.query(`INSERT INTO membership_intro_appointments
            (request_id,host_id,created_by,starts_at,ends_at)
            SELECT $1,id,$3,$4,$5 FROM users WHERE id=$2 AND (role='ADMIN' OR id=$6)
              AND account_status='ACTIVE' RETURNING *`,
          [requestId, hostId, actorId, from, to, groupId ? actorId : null]);
          return created;
        });
      } catch (error) {
        if (!lockConflict.has(error.code)) throw error;
      }
    }
  }
  if (!hold) throw groupError('INTRO_APPOINTMENT_SLOT_UNAVAILABLE', 'Bu aralık dolu veya müsaitlik doğrulanamadı.', 409);
  if (hold.cancellation_requested_at) throw groupError('INTRO_APPOINTMENT_CANCEL_PENDING', 'Bu randevu için iptal işlemi devam ediyor.', 409);
  if (!samePeriod(hold, from, to)) {
    throw groupError('INTRO_APPOINTMENT_ALREADY_OPEN', 'Bu adayın başka saatte açık randevusu var.', 409);
  }
  if (hold.state === 'SCHEDULED') {
    return refreshScheduledMeet({ pool, calendar, cutover }, { actorId, requestId, groupId, start: from, end: to }, hold);
  }
  // Keep the hold if the provider response is ambiguous. It can be retried with the same event ID.
  const event = await calendar.create({ appointmentId: hold.id, start: from, end: to });
  if (!event?.eventId) throw groupError('INTRO_APPOINTMENT_PROVIDER_UNCONFIRMED', 'Takvim kaydı henüz doğrulanmadı.', 503);
  const { rows: [updated] } = await pool.query(`UPDATE membership_intro_appointments
    SET state='SCHEDULED',provider_event_id=$2,meet_url=coalesce(meet_url,$3)
    WHERE id=$1 AND state='HELD' RETURNING *`, [hold.id, event.eventId, validIntroMeetUrl(event.meetUrl) ? event.meetUrl : null]);
  if (updated) return publicAppointment(updated);
  const confirmed = await readOpen(pool, requestId);
  if (confirmed?.id === hold.id && confirmed.provider_event_id === event.eventId) return publicAppointment(confirmed);
  throw groupError('INTRO_APPOINTMENT_PROVIDER_UNCONFIRMED', 'Takvim kaydı henüz doğrulanmadı.', 503);
}

export async function cancelIntroAppointment({ pool, calendar, cutover }, { actorId, requestId, appointmentId, groupId = null }) {
  if (![requestId, appointmentId].every(isUuid) || (groupId !== null && !isUuid(groupId))) {
    throw groupError('INTRO_APPOINTMENT_REQUEST_INVALID', 'Geçerli bir tanışma randevusu açın.', 400);
  }
  const appointment = await tx(pool, async db => {
    await requireOperator(db, actorId, requestId, groupId);
    await eligibleRequest(db, requestId, cutover);
    const { rows: [found] } = await db.query(`
      SELECT *, (email_attempted_at > now()-interval '15 minutes') AS recent_email_attempt
      FROM membership_intro_appointments WHERE id=$1 AND request_id=$2 FOR UPDATE
    `, [appointmentId, requestId]);
    if (!found || !['SCHEDULED', 'CANCELLED'].includes(found.state)) {
      throw groupError('INTRO_APPOINTMENT_CANCEL_UNAVAILABLE', 'İptal edilebilecek doğrulanmış bir randevu bulunamadı.', 404);
    }
    if (found.state === 'CANCELLED') return found;
    if (found.email_delivery === 'SENDING' && found.recent_email_attempt) {
      throw groupError('INTRO_APPOINTMENT_EMAIL_PENDING', 'Randevu e-postası işleniyor. Sonucunu yenileyin.', 409);
    }
    await db.query(`
      UPDATE membership_intro_appointments SET cancellation_requested_at=coalesce(cancellation_requested_at,now())
      WHERE id=$1
    `, [appointmentId]);
    return found;
  });
  if (appointment.state === 'CANCELLED') return;
  await calendar.cancel({
    appointmentId, start: appointment.starts_at.toISOString(), end: appointment.ends_at.toISOString(),
  });
  await pool.query(`
    UPDATE membership_intro_appointments SET state='CANCELLED',cancelled_at=now(),cancelled_by=$2
    WHERE id=$1 AND state='SCHEDULED' AND cancellation_requested_at IS NOT NULL
  `, [appointmentId, actorId]);
}
