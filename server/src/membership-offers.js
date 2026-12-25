import { membershipPilotEnabled, membershipPaymentsPaused, upcomingPilotVisitDates, validPilotVisitDate } from './membership-pilot.js';
import { randomUUID } from 'node:crypto';
import { beginGroupMutation, enforceGroupCapacity, groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { setMembershipOperationContext } from './membership-operation-context.js';
import { assignCurrentOrientationProgram } from './membership-orientation.js';
import { candidateVisitEligibility, readMembershipJourney, visitOffered } from './membership-journey.js';
import { findIntroAssignee } from './membership-intro-assignment.js';
import { hasPilotGroupAccess } from './web-groups.js';
import { assignIntroAppointmentGroup, candidateAccountFilter, listIntroRequests, listUnlinkedMembers, listWaitingCandidates, readIntroRequest, saveIntroRequest } from './membership-intro-requests.js';
import { bookGoogleIntroAppointment, bookLocalIntroAppointment, cancelGoogleIntroAppointment,
  googleIntroAppointmentPilot, localIntroAppointmentPilot } from './membership-intro-pilot.js';

const planMonths = new Map([['4_MONTHS', 4], ['8_MONTHS', 8], ['12_MONTHS', 12]]);
const enabled = () => membershipPilotEnabled();
const unavailable = () => groupError('OFFER_UNAVAILABLE', 'Geçerli üyelik teklifi bulunamadı.', 404);
const candidateVisitTables = `FROM visitors v JOIN membership_visit_rights r ON r.booked_visit_id=v.id AND r.group_id=v.group_id
  JOIN users u ON u.id=r.user_id AND u.id=v.inviter_id
  JOIN groups g ON g.id=v.group_id`;
const candidateVisit = `${candidateVisitTables} WHERE ${candidateVisitEligibility('$2')}`;
const visitVerified = `EXISTS(
  SELECT 1 FROM membership_visit_checks c WHERE c.visit_id=v.id AND c.confirmed_by IS NOT NULL)`;
const renewalPaymentPending = userId => `EXISTS (
  SELECT 1 FROM payment_transactions payment JOIN membership_offers paid_offer ON paid_offer.id=payment.membership_offer_id
  WHERE payment.user_id=${userId} AND paid_offer.user_id=${userId} AND payment.action_type='membership'
    AND paid_offer.activation_status IS DISTINCT FROM 'NEW_MEMBER'
    AND (payment.status IN ('SUCCESS','PAID') OR (payment.status='PENDING' AND payment.initiation_state<>'NOT_SENT'))
)`;
const expiredOfferToRenew = `EXISTS (SELECT 1 FROM membership_offers expired WHERE expired.visit_id=v.id
  AND expired.superseded_at IS NULL AND expired.revoked_at IS NULL AND expired.activation_status IS NULL
  AND expired.expires_at<=now() AND NOT ${renewalPaymentPending('u.id')})`;

// Ziyaret ve üyelik kararını yönetici veya ilgili grubun başkanı verir.
async function requireDecider(client, groupId, actorId) {
  if (!(await visitPermission(client, groupId, actorId)).enabled) {
    throw groupError('DECIDER_REQUIRED', 'Kararı yalnızca yönetici veya ilgili grup başkanı verebilir.', 403);
  }
}

async function visitPermission(client, groupId, actorId) {
  const { rows: [actor] } = await client.query(`SELECT role='ADMIN' AS admin, EXISTS(
    SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=u.id AND status='ACTIVE' AND role='PRESIDENT'
  ) AS president FROM users u WHERE id=$2 AND account_status='ACTIVE'`, [groupId, actorId]);
  if (!actor?.admin && !actor?.president) return { enabled: false };
  return { enabled: true, admin: actor.admin, chair: actor.president };
}

function pilotVisitsFrom() {
  const date = new Date(process.env.MEMBERSHIP_OFFER_VISITS_FROM ?? '');
  if (!Number.isFinite(+date)) throw groupError('OFFER_SETTINGS_REQUIRED', 'Ziyaret başlangıç tarihi yapılandırılmamış.', 503);
  return date;
}

async function readMyVisitRight(pool, userId, cutover) {
  const right = (await pool.query(`SELECT r.id,g.name AS group_name,r.booked_date::text,v.visited_at,
    v.status AS visit_status,g.meeting_dates,g.meeting_time::text AS meeting_time,
    last_visit.id AS last_closed_visit_id,last_visit.status AS last_closed_visit_status,
    to_char(now() AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD HH24:MI:SS') AS local_now
    FROM membership_visit_rights r JOIN groups g ON g.id=r.group_id AND g.status='ACTIVE'
    LEFT JOIN visitors v ON v.id=r.booked_visit_id
    LEFT JOIN LATERAL (
      SELECT id,status FROM visitors WHERE membership_visit_right_id=r.id AND membership_visit_closed_at IS NOT NULL
      ORDER BY membership_visit_closed_at DESC,id DESC LIMIT 1
    ) last_visit ON true WHERE r.user_id=$1 AND r.granted_at>=$2`,
  [userId, cutover])).rows[0];
  if (!right) return null;
  const dates = right.booked_date ? [] : upcomingPilotVisitDates(right);
  return { id: right.id, group_name: right.group_name, booked_date: right.booked_date,
    visited_at: right.visited_at, visit_status: right.visit_status, dates, meeting_time: right.meeting_time,
    ...(right.last_closed_visit_id ? { last_closed_visit_id: right.last_closed_visit_id,
      last_closed_visit_status: right.last_closed_visit_status } : {}) };
}

async function inGroupTransaction(pool, run) {
  const client = await pool.connect();
  try {
    await beginGroupMutation(client);
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function assertSeat(client, offer) {
  const group = await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE' FOR UPDATE", [offer.group_id]);
  if (!group.rowCount) throw groupError('GROUP_INACTIVE', 'Grup aktif değil.');
  const [capacity] = await enforceGroupCapacity(client, [offer.group_id]);
  const occupied = (await client.query(`
    SELECT EXISTS (
      SELECT 1 FROM group_members gm JOIN users u ON u.id=gm.user_id
      WHERE gm.status='ACTIVE' AND (gm.user_id=$2 OR
        (gm.group_id=$1 AND lower(btrim(u.profession))=lower(btrim($3))))
    ) AS conflicting
  `, [offer.group_id, offer.user_id, offer.profession])).rows[0];
  if (occupied.conflicting) throw groupError('MEMBERSHIP_SEAT_CONFLICT', 'Üye veya meslek için aktif grup kaydı bulunuyor.');
  if (!capacity.available_seats) throw groupError('GROUP_CAPACITY_FULL', 'Grupta boş yer kalmadı.');
  return capacity;
}

export async function claimOfferPayment(pool, { offerId, userId, plan, amount, requestKey, fingerprint }) {
  if (!enabled() || !isUuid(offerId) || !planMonths.has(plan)) throw unavailable();
  return inGroupTransaction(pool, async client => {
    const existing = (await client.query('SELECT * FROM payment_transactions WHERE request_key=$1', [requestKey])).rows[0];
    if (existing && (existing.user_id !== userId || existing.membership_offer_id !== offerId ||
      existing.request_fingerprint !== fingerprint)) {
      throw groupError('PAYMENT_KEY_CONFLICT', 'Bu ödeme anahtarı başka bir işlemde kullanılmış.');
    }
    if (existing && (existing.status !== 'PENDING' || existing.initiation_state !== 'NOT_SENT')) {
      return { transaction: existing, shouldDispatch: false };
    }
    const offer = (await client.query(`SELECT o.*, o.expires_at > now() AS current
      FROM membership_offers o JOIN users u ON u.id=o.user_id
      WHERE o.id=$1 AND o.user_id=$2 AND o.revoked_at IS NULL AND o.superseded_at IS NULL AND o.visit_id IS NOT NULL
        AND o.approved_by IS NOT NULL AND lower(btrim(u.profession))=lower(btrim(o.profession))
        AND EXISTS (SELECT 1 FROM membership_visit_checks c JOIN visitors v ON v.id=c.visit_id
          WHERE c.visit_id=o.visit_id AND c.confirmed_by IS NOT NULL AND v.status='ATTENDED')
        AND u.account_status IN ('ACTIVE','PENDING','UNSUBSCRIBED') FOR UPDATE OF o`, [offerId, userId])).rows[0];
    if (!offer?.current || offer.activation_status) throw unavailable();
    if (!offer.accepted_at) throw groupError('TERMS_REQUIRED', 'Ödeme öncesi teklif koşullarını kabul edin.', 403);
    if (Number(offer.prices[plan]) !== amount) throw groupError('OFFER_PRICE_MISMATCH', 'Tutar teklifle eşleşmiyor.', 400);
    const capacity = await assertSeat(client, offer);
    const held = (await client.query(`
      SELECT count(*) FILTER (WHERE o.group_id=$2)::int AS seats,
        coalesce(bool_or(o.user_id=$3 OR (o.group_id=$2 AND lower(btrim(o.profession))=lower(btrim($4)))),false) AS conflict
      FROM payment_transactions p JOIN membership_offers o ON o.id=p.membership_offer_id
      WHERE o.id<>$1 AND (o.group_id=$2 OR o.user_id=$3)
        AND o.activation_status IS DISTINCT FROM 'NEW_MEMBER'
        AND (p.status IN ('SUCCESS','PAID') OR
          (p.status='PENDING' AND (p.initiation_state<>'NOT_SENT' OR (o.expires_at>now() AND o.revoked_at IS NULL))))
    `, [offerId, offer.group_id, userId, offer.profession])).rows[0];
    if (held.conflict || held.seats >= capacity.available_seats) {
      throw groupError('MEMBERSHIP_SEAT_HELD', 'Bu üyelik veya kontenjan için sonuçlanmamış ödeme var.');
    }
    if (existing) {
      const claimed = await client.query(`UPDATE payment_transactions SET initiation_state='RESERVED'
        WHERE request_key=$1 AND initiation_state='NOT_SENT' AND status='PENDING' RETURNING *`, [requestKey]);
      return { transaction: claimed.rows[0] || existing, shouldDispatch: Boolean(claimed.rowCount) };
    }
    const reserved = await client.query(`INSERT INTO payment_transactions
      (merchant_oid,user_id,plan_id,amount,status,action_type,action_data,request_key,request_fingerprint,initiation_state,membership_offer_id)
      VALUES($1,$2,$3,$4,'PENDING','membership',$5,$6,$7,'RESERVED',$8)
      ON CONFLICT DO NOTHING RETURNING *`, [
      'INV-' + randomUUID(), userId, plan, amount, { user_id: userId, plan, amount }, requestKey, fingerprint, offerId,
    ]);
    if (!reserved.rowCount) throw groupError('PAYMENT_ALREADY_STARTED', 'Bu teklif için ödeme zaten başlatıldı.');
    return { transaction: reserved.rows[0], shouldDispatch: true };
  });
}

// The caller holds the group mutation lock and the verified invoice row.
// Pilot, üyeliği "yeni üye teklifi" kaydından tanır. Admin eliyle veya başka yoldan gruba yazılan üyeler için de açılır.
export async function ensureMemberOffer(client, userId, groupId, approvedBy, profession, restored = false) {
  const existing = await client.query("SELECT 1 FROM membership_offers WHERE user_id=$1 AND group_id=$2 AND activation_status='NEW_MEMBER' AND superseded_at IS NULL", [userId, groupId]);
  if (existing.rowCount) return false;
  const other = await client.query("SELECT 1 FROM membership_offers WHERE user_id=$1 AND group_id<>$2 AND activation_status='NEW_MEMBER' AND superseded_at IS NULL", [userId, groupId]);
  if (other.rowCount) throw groupError('MEMBERSHIP_TRANSFER_REQUIRED', 'Üyelik kaydı başka bir gruba bağlı. Önce üyelik devrini inceleyin.');
  const { rows: [payment] } = await client.query(`SELECT ${renewalPaymentPending('$1')} AS pending`, [userId]);
  if (payment.pending) throw groupError('OFFER_PAYMENT_REVIEW_REQUIRED', 'Üyelik için açık bir ödeme incelemesi var. Önce ödeme durumunu sonuçlandırın.');
  const source = restored ? 'admin-uzlastirma' : 'admin-hediye';
  const note = restored ? 'Mevcut üyelik admin tarafından sürece bağlandı.' : 'Hediye üyelik: admin tarafından doğrudan verildi.';
  const { rows: [offer] } = await client.query(`INSERT INTO membership_offers(user_id,group_id,approved_by,profession,prices,
      terms_version,terms_text,accepted_terms_version,accepted_at,expires_at,activation_status,activated_at)
    VALUES ($1,$2,$3,$4,'{"4_MONTHS":0,"8_MONTHS":0,"12_MONTHS":0}',$5,$6,
      CASE WHEN NOT $7::boolean THEN $5 END,CASE WHEN NOT $7::boolean THEN now() END,
      now(),'NEW_MEMBER',now()) RETURNING id`, [userId, groupId, approvedBy, profession, source, note, restored]);
  const assignee = await findIntroAssignee(client, groupId, userId);
  await client.query('INSERT INTO membership_intro_tasks(offer_id,assignee_id) VALUES($1,$2)', [offer.id, assignee]);
  await assignCurrentOrientationProgram(client, offer.id);
  if (assignee) {
    await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
      VALUES ($1,'SYSTEM','Yeni üye için ilk birebir','İlk birebir görüşmesini planlayın.',$2)`,
    [assignee, '/group-management?tab=intro-tasks&group=' + groupId + '&task=' + offer.id]);
  }
  return true;
}

async function restoreMemberOffer(client, actorId, userId, groupId) {
  if (!isUuid(userId) || !isUuid(groupId)) throw groupError('DIRECT_MEMBER_INVALID', 'Üye ve grup seçin.', 400);
  if (!(await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [actorId])).rowCount) {
    throw groupError('DIRECT_MEMBER_FORBIDDEN', 'Bu işlem için aktif admin yetkisi gerekiyor.', 403);
  }
  const { rows: [member] } = await client.query(`SELECT u.profession
    FROM users u JOIN group_members gm ON gm.user_id=u.id
    JOIN groups g ON g.id=gm.group_id
    WHERE u.id=$1 AND gm.group_id=$2 AND gm.status='ACTIVE' AND g.status='ACTIVE'
      AND u.role<>'ADMIN' AND u.account_status='ACTIVE'
      AND u.subscription_plan IS NOT NULL AND u.subscription_end_date>now()
    FOR UPDATE OF u,gm,g`, [userId, groupId]);
  if (!member?.profession?.trim()) {
    throw groupError('ACTIVE_MEMBERSHIP_REQUIRED', 'Aktif aboneliği ve bu grupta aktif kaydı bulunan bir üye seçin.');
  }
  const created = await ensureMemberOffer(client, userId, groupId, actorId, member.profession, true);
  return { groupId, created };
}

// Yönetici bir pilot adayını grupta "aktif" yaptığında, pilotun tanıdığı üye kaydı da açılır.
// Pilottan önce açılmış (eski) hesaplara ve zaten kaydı olanlara dokunmaz.
export async function ensureOfferForActivatedMember(client, userId, groupId, approvedBy) {
  if (!enabled()) return;
  const { rows: [user] } = await client.query(`SELECT profession FROM users WHERE id=$1 AND role='MEMBER'
    AND account_status='ACTIVE' AND subscription_plan IS NOT NULL AND subscription_end_date>now()
    AND created_at>=$2::timestamptz
    AND NOT EXISTS(SELECT 1 FROM membership_offers o WHERE o.user_id=users.id AND o.activation_status='NEW_MEMBER')`, [userId, pilotVisitsFrom()]);
  if (user?.profession?.trim()) await ensureMemberOffer(client, userId, groupId, approvedBy, user.profession, true);
}

// Admin, adayı tanışma/ziyaret/ödeme adımlarını atlayarak doğrudan üye yapar.
export async function placeCandidateAsMember(client, actorId, userId, groupId, plan) {
  const months = planMonths.get(plan);
  if (!isUuid(userId) || !isUuid(groupId) || !months) throw groupError('DIRECT_MEMBER_INVALID', 'Aday, grup ve süre seçin.', 400);
  if (!(await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [actorId])).rowCount) {
    throw groupError('DIRECT_MEMBER_FORBIDDEN', 'Bu işlem için yetkiniz yok.', 403);
  }
  const { rows: [user] } = await client.query(`SELECT id,profession,subscription_plan,
    coalesce(account_status='ACTIVE' AND subscription_plan IS NOT NULL AND subscription_end_date>now(),false) AS subscribed
    FROM users WHERE id=$1 AND role='MEMBER'
    AND account_status IN ('ACTIVE','UNSUBSCRIBED','PENDING') FOR UPDATE`, [userId]);
  if (!user) throw groupError('DIRECT_MEMBER_UNAVAILABLE', 'Bu hesap doğrudan üye yapılamaz.', 404);
  if (user.subscribed && user.subscription_plan !== plan) {
    throw groupError('SUBSCRIPTION_ALREADY_ACTIVE', 'Üyenin aktif aboneliği var. Süreyi değiştirmek için abonelik işlemlerini kullanın.');
  }
  if (!(await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE' FOR UPDATE", [groupId])).rowCount) {
    throw groupError('GROUP_INACTIVE', 'Grup aktif değil.');
  }
  const already = await client.query("SELECT 1 FROM group_members WHERE user_id=$1 AND group_id=$2 AND status='ACTIVE'", [userId, groupId]);
  if (!already.rowCount) {
    await assertSeat(client, { group_id: groupId, user_id: userId, profession: user.profession });
    await setMembershipOperationContext(client, actorId, 'MEMBER_STATUS');
    await client.query(`INSERT INTO group_members(user_id,group_id,status,role) VALUES ($1,$2,'ACTIVE','MEMBER')
      ON CONFLICT (user_id,group_id) DO UPDATE SET status='ACTIVE',role='MEMBER',joined_at=now()`, [userId, groupId]);
  }
  if (!user.subscribed) await client.query(`UPDATE users SET subscription_plan=$2,
    subscription_end_date=((now() AT TIME ZONE 'UTC') + make_interval(months=>$3)) AT TIME ZONE 'UTC',
    account_status='ACTIVE', last_reminder_trigger=NULL WHERE id=$1`, [userId, plan, months]);
  await ensureMemberOffer(client, userId, groupId, actorId, user.profession, user.subscribed);
  return { groupId };
}

export async function activatePaidOffer(client, invoice) {
  const offer = (await client.query('SELECT * FROM membership_offers WHERE id=$1 FOR UPDATE', [invoice.membership_offer_id])).rows[0];
  if (offer?.activation_status === 'NEW_MEMBER') return { status: 'NEW_MEMBER', groupId: offer.group_id };
  const months = planMonths.get(invoice.plan_id);
  if (!offer || !months || !offer.accepted_at || invoice.user_id !== offer.user_id ||
    Number(offer.prices[invoice.plan_id]) !== Number(invoice.amount)) {
    throw groupError('OFFER_PAYMENT_MISMATCH', 'Doğrulanan ödeme teklifle eşleşmiyor.');
  }

  await client.query('SAVEPOINT membership_activation');
  try {
    if (offer.revoked_at || offer.superseded_at || !offer.visit_id || !offer.approved_by) {
      throw groupError('OFFER_REVIEW_REQUIRED', 'Teklifin yeniden incelenmesi gerekiyor.');
    }
    const visit = await client.query(`SELECT 1 FROM membership_visit_checks c JOIN visitors v ON v.id=c.visit_id
      WHERE c.visit_id=$1 AND c.confirmed_by IS NOT NULL AND v.status='ATTENDED' FOR UPDATE OF v`, [offer.visit_id]);
    if (!visit.rowCount) throw groupError('OFFER_REVIEW_REQUIRED', 'Ziyaret kaydının yeniden incelenmesi gerekiyor.');
    const account = await client.query(`SELECT 1 FROM users WHERE id=$1
      AND account_status IN ('ACTIVE','PENDING','UNSUBSCRIBED')
      AND lower(btrim(profession))=lower(btrim($2)) FOR UPDATE`, [offer.user_id, offer.profession]);
    if (!account.rowCount) throw groupError('MEMBERSHIP_REVIEW_REQUIRED', 'Üye hesabının yeniden incelenmesi gerekiyor.');
    await assertSeat(client, offer);
    await setMembershipOperationContext(client, offer.user_id, 'MEMBER_STATUS', offer.id);
    await client.query(`INSERT INTO group_members(user_id,group_id,status,role)
      VALUES ($1,$2,'ACTIVE','MEMBER')
      ON CONFLICT (user_id,group_id) DO UPDATE SET status='ACTIVE',role='MEMBER',joined_at=now()`, [offer.user_id, offer.group_id]);
    await client.query(`UPDATE users SET subscription_plan=$2,
      subscription_end_date=((now() AT TIME ZONE 'UTC') + make_interval(months=>$3)) AT TIME ZONE 'UTC',
      account_status='ACTIVE', last_reminder_trigger=NULL,last_membership_payment_amount=$4 WHERE id=$1`,
    [offer.user_id, invoice.plan_id, months, invoice.amount]);
    const assignee = await findIntroAssignee(client, offer.group_id, offer.user_id);
    await client.query('INSERT INTO membership_intro_tasks(offer_id,assignee_id) VALUES($1,$2)', [offer.id, assignee]);
    await assignCurrentOrientationProgram(client, offer.id);
    if (assignee) {
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        VALUES ($1,'SYSTEM','Yeni üye için ilk birebir','İlk birebir görüşmesini planlayın.',$2)`,
      [assignee, '/group-management?tab=intro-tasks&group=' + offer.group_id + '&task=' + offer.id]);
    }
    await client.query(`UPDATE membership_offers SET activation_status='NEW_MEMBER',activated_at=now(),activation_issue=NULL
      WHERE id=$1`, [offer.id]);
    await client.query('RELEASE SAVEPOINT membership_activation');
    return { status: 'NEW_MEMBER', groupId: offer.group_id };
  } catch (error) {
    if (!error.status) throw error;
    await client.query('ROLLBACK TO SAVEPOINT membership_activation');
    await client.query('RELEASE SAVEPOINT membership_activation');
    await client.query(`UPDATE membership_offers
      SET activation_status='BLOCKED',activation_issue=$2,activation_blocked_at=coalesce(activation_blocked_at,now())
      WHERE id=$1`, [offer.id, error.code]);
    if (!offer.activation_blocked_at) {
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        SELECT id,'SYSTEM','Ödemesi doğrulanan üyelik inceleme bekliyor',
          'Ödeme doğrulandı. Üyelik açılışındaki engeli ödeme inceleme kuyruğundan kontrol edin.',
          $1
        FROM users WHERE role='ADMIN' AND account_status='ACTIVE' ORDER BY id`,
      ['/admin/membership-records?paymentReview=' + encodeURIComponent(invoice.merchant_oid) + '#payment-reviews']);
    }
    return { status: 'BLOCKED' };
  }
}

export function installMembershipOffers(app, { pool, authenticateToken, membershipPrices, sendEmail }) {
  const introAppointmentPilot = localIntroAppointmentPilot(process.env, pool);
  const googleAppointments = introAppointmentPilot ? null : googleIntroAppointmentPilot(process.env, sendEmail);
  const appointmentsEnabled = Boolean(introAppointmentPilot || googleAppointments);
  const route = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.status(404).json({ code: 'OFFER_CHECKOUT_DISABLED' });
    try {
      res.json(await run(req));
    } catch (error) {
      sendGroupMutationError(res, error);
    }
  };
  app.get('/api/membership/offer', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ mode: 'legacy' });
    if (req.query.view === 'activity-access') return route(async () => ({
      mode: 'offer', allowed: await hasPilotGroupAccess(pool, req.user.id),
    }))(req, res);
    return route(async () => {
      const cutover = pilotVisitsFrom();
      const [{ rows: [state] }, visitRight, introRequest] = await Promise.all([
        pool.query(`SELECT current_offer.*,row_to_json(blocked) AS blocked_payment,
            row_to_json(pending) AS pending_payment,failed.invoice_id AS failed_invoice_id
          FROM (VALUES (1)) snapshot(seed)
          LEFT JOIN LATERAL (
            SELECT o.id,g.name AS group_name,o.prices,o.terms_version,o.terms_text,o.accepted_at,
              o.expires_at,o.activation_status,
              (o.revoked_at IS NULL AND (o.expires_at>now() OR o.activation_status IS NOT NULL)) AS available
            FROM membership_offers o JOIN groups g ON g.id=o.group_id
            WHERE o.user_id=$1 AND (o.visit_id IS NOT NULL OR o.activation_status='NEW_MEMBER') AND o.approved_by IS NOT NULL AND o.superseded_at IS NULL
            ORDER BY (o.activation_status IS NOT DISTINCT FROM 'NEW_MEMBER') DESC,available DESC,o.expires_at DESC,o.id LIMIT 1
          ) current_offer ON true
          LEFT JOIN LATERAL (
            SELECT p.merchant_oid AS "invoiceId",g.name AS "groupName",p.plan_id AS plan,p.amount
            FROM membership_offers o
            JOIN payment_transactions p ON p.membership_offer_id=o.id AND p.user_id=o.user_id
            JOIN groups g ON g.id=o.group_id
            WHERE o.user_id=$1 AND o.activation_status='BLOCKED' AND p.action_type='membership'
              AND p.status IN ('SUCCESS','PAID')
              AND current_offer.activation_status IS DISTINCT FROM 'NEW_MEMBER'
            ORDER BY p.updated_at DESC NULLS LAST,p.merchant_oid DESC LIMIT 1
          ) blocked ON true
          LEFT JOIN LATERAL (
            SELECT p.merchant_oid AS "invoiceId",g.name AS "groupName",p.plan_id AS plan,p.amount,
              p.initiation_state='DISPATCHED' AS "canCheck"
            FROM payment_transactions p
            JOIN membership_offers o ON o.id=p.membership_offer_id AND o.user_id=p.user_id
            JOIN groups g ON g.id=o.group_id
            WHERE p.user_id=$1 AND p.action_type='membership' AND p.status='PENDING'
              AND p.initiation_state IN ('RESERVED','DISPATCHED')
            ORDER BY p.created_at DESC,p.merchant_oid DESC LIMIT 1
          ) pending ON true
          LEFT JOIN LATERAL (
            SELECT p.merchant_oid AS invoice_id
            FROM payment_transactions p
            WHERE p.membership_offer_id=current_offer.id AND p.user_id=$1
              AND p.action_type='membership' AND p.status='FAILED' AND p.initiation_state='DISPATCHED'
              AND current_offer.available AND current_offer.activation_status IS NULL AND current_offer.accepted_at IS NOT NULL
            ORDER BY p.created_at DESC,p.merchant_oid DESC LIMIT 1
          ) failed ON true`, [req.user.id]),
        readMyVisitRight(pool, req.user.id, cutover),
        readIntroRequest(pool, req.user.id, cutover, { localAppointmentPilot: appointmentsEnabled }),
      ]);
      const { available, blocked_payment: blocked, pending_payment: pending, failed_invoice_id: failedInvoiceId, ...offer } = state;
      return {
        mode: 'offer', offer: available ? offer : null, visitRight,
        ...(membershipPaymentsPaused() ? { checkoutPaused: true } : {}),
        ...(blocked ? { blockedPayment: { ...blocked, amount: Number(blocked.amount) } }
          : pending ? { pendingPayment: { ...pending, amount: Number(pending.amount) } }
            : failedInvoiceId ? { failedInvoiceId } : {}),
        ...(available === false ? { offerClosed: true } : {}),
        ...(!offer.id && !visitRight && introRequest ? { introRequest } : {}),
      };
    })(req, res);
  });

  app.post('/api/membership/intro-request', authenticateToken, route(async req => {
    const cutover = pilotVisitsFrom();
    return inGroupTransaction(pool, client => saveIntroRequest(client, req.user.id, cutover, req.body?.ref));
  }));
  app.get('/api/admin/membership/intro-candidates', authenticateToken, route(async req =>
    listWaitingCandidates(pool, req.user.id, pilotVisitsFrom())));
  app.get('/api/admin/membership/unlinked-members', authenticateToken, route(async req =>
    listUnlinkedMembers(pool, req.user.id)));
  app.post('/api/admin/membership/intro-candidates/:userId/request', authenticateToken, route(async req => {
    const { userId } = req.params;
    if (!isUuid(userId)) throw groupError('INTRO_CANDIDATE_INVALID', 'Geçerli bir aday seçin.', 400);
    const cutover = pilotVisitsFrom();
    if (!(await pool.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [req.user.id])).rowCount) {
      throw groupError('INTRO_REQUESTS_FORBIDDEN', 'Bu işlem için yetkiniz yok.', 403);
    }
    return inGroupTransaction(pool, client => saveIntroRequest(client, userId, cutover, undefined));
  }));
  app.post('/api/admin/membership/candidates/:userId/place-member', authenticateToken, route(async req =>
    inGroupTransaction(pool, client => placeCandidateAsMember(client, req.user.id, req.params.userId,
      req.body?.groupId, req.body?.plan))));
  app.post('/api/admin/membership/members/:userId/restore', authenticateToken, route(async req =>
    inGroupTransaction(pool, client => restoreMemberOffer(client, req.user.id, req.params.userId, req.body?.groupId))));
  const introQueue = scoped => (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false });
    if (scoped && !googleAppointments) return res.json({ enabled: false });
    return route(async () => {
      const { after = null, request: requestId = null, appointmentStatus = null } = req.query;
      const groupId = scoped ? req.query.groupId : null;
      if (scoped && !isUuid(groupId)) throw groupError('INVALID_GROUP', 'Geçerli bir grup seçin.', 400);
      if (after !== null && !isUuid(after)) {
        throw groupError('INTRO_CURSOR_INVALID', 'Tanışma istekleri listesini yenileyin.', 400);
      }
      if (requestId !== null && (!isUuid(requestId) || after !== null)) {
        throw groupError('INTRO_REQUEST_INVALID', 'Geçerli bir tanışma isteği açın.', 400);
      }
      if (appointmentStatus !== null && (!appointmentsEnabled || requestId !== null ||
          !['UNPLANNED', 'HELD', 'SCHEDULED'].includes(appointmentStatus))) {
        throw groupError('INTRO_APPOINTMENT_FILTER_INVALID', 'Geçerli bir randevu durumu seçin.', 400);
      }
      const page = await listIntroRequests(pool, req.user.id, pilotVisitsFrom(), {
        after, requestId, localAppointmentPilot: appointmentsEnabled, appointmentStatus,
        appointmentEmail: Boolean(googleAppointments), groupId,
      });
      return { enabled: true, ...(googleAppointments ? { googleAppointments: true }
        : introAppointmentPilot ? { localAppointmentPilot: true } : {}), ...page };
    })(req, res);
  };
  app.get('/api/admin/membership/intro-requests', authenticateToken, introQueue(false));
  app.get('/api/membership/intro-requests', authenticateToken, introQueue(true));
  app.post('/api/admin/membership/intro-requests/:requestId/assign-group', authenticateToken, route(async req => {
    if (!googleAppointments) throw groupError('INTRO_APPOINTMENT_UNAVAILABLE', 'Tanışma takvimi etkin değil.', 404);
    const { requestId } = req.params;
    const groupId = req.body?.groupId;
    if (!isUuid(requestId) || !isUuid(groupId)) throw groupError('INTRO_APPOINTMENT_REQUEST_INVALID', 'Geçerli bir istek ve grup seçin.', 400);
    return inGroupTransaction(pool, client => assignIntroAppointmentGroup(
      client, req.user.id, requestId, groupId.toLowerCase(), pilotVisitsFrom()));
  }));
  app.post('/api/admin/membership/intro-requests/:requestId/appointment', authenticateToken, route(async req =>
    googleAppointments ? bookGoogleIntroAppointment(googleAppointments, pool, req, pilotVisitsFrom())
      : bookLocalIntroAppointment(introAppointmentPilot, pool, req, introAppointmentPilot ? pilotVisitsFrom() : null)));
  app.post('/api/membership/intro-requests/:requestId/appointment', authenticateToken, route(async req => {
    if (!googleAppointments) throw groupError('INTRO_APPOINTMENT_UNAVAILABLE', 'Tanışma takvimi etkin değil.', 404);
    const groupId = req.body?.groupId;
    if (!isUuid(groupId)) throw groupError('INVALID_GROUP', 'Geçerli bir grup seçin.', 400);
    return bookGoogleIntroAppointment(googleAppointments, pool, req, pilotVisitsFrom(), groupId);
  }));
  const cancelAppointment = scoped => route(async req => {
    if (!googleAppointments) throw groupError('INTRO_APPOINTMENT_UNAVAILABLE', 'Tanışma takvimi etkin değil.', 404);
    const groupId = scoped ? req.body?.groupId : null;
    if (scoped && !isUuid(groupId)) throw groupError('INVALID_GROUP', 'Geçerli bir grup seçin.', 400);
    return cancelGoogleIntroAppointment(googleAppointments, pool, req, pilotVisitsFrom(), groupId);
  });
  app.post('/api/admin/membership/intro-requests/:requestId/cancel-appointment', authenticateToken, cancelAppointment(false));
  app.post('/api/membership/intro-requests/:requestId/cancel-appointment', authenticateToken, cancelAppointment(true));
  app.get('/api/groups/:id/visit-rights', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false });
    return route(async () => isUuid(req.params.id) ? visitPermission(pool, req.params.id, req.user.id) : { enabled: false })(req, res);
  });
  app.post('/api/groups/:id/visit-rights', authenticateToken, route(async req => {
    const groupId = req.params.id;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!isUuid(groupId) || !email || email.length > 255 || req.body?.introConfirmed !== true) {
      throw groupError('VISIT_RIGHT_INPUT', 'Adayın hesap e-postasını girin ve tanışma görüşmesini doğrulayın.', 400);
    }
    const cutover = pilotVisitsFrom();
    return inGroupTransaction(pool, async client => {
      if (!(await visitPermission(client, groupId, req.user.id)).enabled) {
        throw groupError('VISIT_RIGHT_FORBIDDEN', 'Ziyaret hakkını admin veya ilgili grup başkanı açabilir.', 403);
      }
      const group = await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE' FOR UPDATE", [groupId]);
      if (!group.rowCount) throw groupError('GROUP_INACTIVE', 'Grup aktif değil.');
      const candidates = (await client.query(`SELECT u.id FROM users u
        WHERE lower(btrim(u.email))=lower($1) AND ${candidateAccountFilter} LIMIT 2`, [email, cutover])).rows;
      if (candidates.length !== 1) throw groupError('VISIT_CANDIDATE_UNAVAILABLE', 'Adayın yeni kayıt hesabı bulunamadı.', 404);
      const candidateId = candidates[0].id;
      const membership = await client.query("SELECT 1 FROM group_members WHERE user_id=$1 AND status='ACTIVE'", [candidateId]);
      if (membership.rowCount) throw groupError('VISIT_CANDIDATE_MEMBER', 'Adayın aktif grup üyeliği bulunuyor.');
      const reserved = (await client.query('SELECT id,group_id FROM membership_visit_rights WHERE user_id=$1', [candidateId])).rows[0];
      if (reserved) {
        if (reserved.group_id !== groupId) throw groupError('VISIT_RIGHT_EXISTS', 'Adaya başka bir grup için ziyaret hakkı verilmiş.');
        return { rightId: reserved.id };
      }
      const grant = (await client.query(`INSERT INTO membership_visit_rights(user_id,group_id,granted_by)
        VALUES($1,$2,$3) RETURNING id`, [candidateId, groupId, req.user.id])).rows[0];
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        VALUES($1,'SYSTEM','Ziyaret hakkınız açıldı','Atanan grubun ziyaret tarihini seçin.','/membership')`, [candidateId]);
      return { rightId: grant.id };
    });
  }));
  app.post('/api/membership/visit-rights/:rightId/book', authenticateToken, route(async req => {
    const rightId = req.params.rightId;
    const date = req.body?.date;
    const expectedMeetingTime = req.body?.expectedMeetingTime;
    const expectedLastVisitId = req.body?.expectedLastVisitId ?? null;
    if (!isUuid(rightId) || !validPilotVisitDate(date)) throw groupError('VISIT_DATE_INVALID', 'Geçerli bir ziyaret tarihi seçin.', 400);
    if (expectedLastVisitId !== null && !isUuid(expectedLastVisitId)) {
      throw groupError('VISIT_BOOKING_CHANGED', 'Güncel ziyaret kaydını açın.', 400);
    }
    if (expectedMeetingTime !== undefined && (typeof expectedMeetingTime !== 'string'
      || !/^(?:[01]\d|2[0-4]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?$/.test(expectedMeetingTime))) {
      throw groupError('VISIT_TIME_INVALID', 'Geçerli bir toplantı saati seçin.', 400);
    }
    const cutover = pilotVisitsFrom();
    return inGroupTransaction(pool, async client => {
      const right = (await client.query(`SELECT r.*,r.booked_date::text AS selected_date,u.name,u.email,u.profession,u.phone,u.company,
        (SELECT id FROM visitors WHERE membership_visit_right_id=r.id AND membership_visit_closed_at IS NOT NULL
          ORDER BY membership_visit_closed_at DESC,id DESC LIMIT 1) AS last_closed_id
        FROM membership_visit_rights r JOIN users u ON u.id=r.user_id
        WHERE r.id=$1 AND r.user_id=$2 AND r.granted_at>=$3
          AND u.account_status IN ('ACTIVE','UNSUBSCRIBED','PENDING')
        FOR UPDATE OF r`, [rightId, req.user.id, cutover])).rows[0];
      if (!right) throw groupError('VISIT_RIGHT_REQUIRED', 'Geçerli ziyaret hakkı bulunamadı.', 404);
      if ((expectedLastVisitId?.toLowerCase() ?? null) !== right.last_closed_id) {
        throw groupError('VISIT_BOOKING_CHANGED', 'Ziyaret hakkınız güncellendi. Güncel tarihleri yeniden açın.');
      }
      if (right.selected_date) {
        if (right.selected_date === date && right.booked_visit_id) return { visitId: right.booked_visit_id };
        throw groupError('VISIT_ALREADY_BOOKED', 'Bu hak için daha önce tarih seçilmiş.');
      }
      const group = (await client.query(`SELECT (($2::text::date + meeting_time) AT TIME ZONE 'Europe/Istanbul') AS starts_at
        FROM groups WHERE id=$1 AND status='ACTIVE' AND meeting_dates ? $2 AND meeting_time IS NOT NULL
          AND ($3::text IS NULL OR meeting_time::text=$3)
          AND (($2::text::date + meeting_time) AT TIME ZONE 'Europe/Istanbul')>now() FOR UPDATE`,
      [right.group_id, date, expectedMeetingTime ?? null])).rows[0];
      if (!group) throw groupError('VISIT_DATE_UNAVAILABLE', 'Bu tarih atanan grubun uygun toplantılarında bulunmuyor.');
      const visit = (await client.query(`INSERT INTO visitors(inviter_id,name,email,profession,phone,company,group_id,visited_at,status,membership_visit_right_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',$9) RETURNING id`,
      [right.user_id, right.name, right.email, right.profession, right.phone, right.company, right.group_id, group.starts_at, right.id])).rows[0];
      await client.query('UPDATE membership_visit_rights SET booked_date=$2,booked_visit_id=$3 WHERE id=$1', [right.id, date, visit.id]);
      const actionUrl = '/group-management?' + new URLSearchParams({
        tab: 'applications', group: right.group_id, section: 'applications', visit: visit.id,
      });
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        SELECT actor.id,'SYSTEM','Grubunuzda ziyaret planlandı','Bir aday grubunuz için ziyaret tarihi seçti.',$2
        FROM group_members chair JOIN users actor ON actor.id=chair.user_id AND actor.account_status='ACTIVE'
        WHERE chair.group_id=$1 AND chair.status='ACTIVE' AND chair.role='PRESIDENT'`, [right.group_id, actionUrl]);
      return { visitId: visit.id };
    });
  }));
  app.post('/api/groups/:id/visitors/:visitId/reopen-membership-visit', authenticateToken, route(async req => {
    const { id: groupId, visitId } = req.params;
    const { outcome, note = '' } = req.body ?? {};
    if (![groupId, visitId].every(isUuid) || !['CANCELLED','NO_SHOW'].includes(outcome)
      || typeof note !== 'string' || note.length > 500) {
      throw groupError('VISIT_OUTCOME_INVALID', 'Ziyaret sonucunu ve kısa bir açıklama seçin.', 400);
    }
    return inGroupTransaction(pool, async client => {
      if (!(await visitPermission(client, groupId, req.user.id)).enabled) {
        throw groupError('VISIT_RIGHT_FORBIDDEN', 'Ziyaret işlemi için admin veya ilgili grup başkanı yetkisi gerekir.', 403);
      }
      const { rows: [visit] } = await client.query(`SELECT v.id,v.status,v.visited_at<=now() AS past,v.membership_visit_closed_at,
        r.id AS right_id,r.user_id,r.booked_visit_id,${visitVerified} AS verified,${visitOffered} AS offered
        FROM visitors v JOIN membership_visit_rights r ON r.id=v.membership_visit_right_id OR r.booked_visit_id=v.id
        JOIN groups g ON g.id=r.group_id AND g.status='ACTIVE'
        WHERE v.id=$1 AND v.group_id=$2 AND r.group_id=$2 AND v.inviter_id=r.user_id AND r.granted_at>=$3
        FOR UPDATE OF v,r`, [visitId, groupId, pilotVisitsFrom()]);
      if (!visit) throw groupError('VISIT_UNAVAILABLE', 'Ziyaret kaydı bulunamadı.', 404);
      if (visit.membership_visit_closed_at && visit.status === outcome) return { visitId: visit.id, reopened: true };
      if (visit.booked_visit_id !== visit.id || visit.verified || visit.offered
        || (!['PENDING','INVITED'].includes(visit.status) && visit.status !== outcome)
        || (outcome === 'NO_SHOW' && !visit.past)) {
        throw groupError('VISIT_OUTCOME_UNAVAILABLE', 'Bu ziyaret için yeniden rezervasyon açılamaz.');
      }
      await client.query(`UPDATE visitors SET status=$2,membership_visit_right_id=$3,membership_visit_closed_at=now(),
        membership_visit_closed_by=$4,membership_visit_close_note=nullif($5,'') WHERE id=$1`,
      [visit.id, outcome, visit.right_id, req.user.id, note.trim()]);
      await client.query('UPDATE membership_visit_rights SET booked_visit_id=NULL,booked_date=NULL WHERE id=$1', [visit.right_id]);
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        VALUES ($1,'SYSTEM','Yeni ziyaret tarihi seçebilirsiniz','Yeni bir grup toplantısı tarihi seçmek için Üyelik ekranını açın.','/membership')`, [visit.user_id]);
      return { visitId: visit.id, reopened: true };
    });
  }));
  app.get('/api/groups/:id/membership-approvals', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false });
    return route(async () => {
      const groupId = req.params.id;
      const { visit: selectedVisit = null } = req.query;
      if (!isUuid(groupId) || (selectedVisit !== null && !isUuid(selectedVisit))) throw unavailable();
      const permission = await visitPermission(pool, groupId, req.user.id);
      if (!permission.enabled) throw groupError('VISIT_RIGHT_FORBIDDEN', 'Ziyaret kayıtlarını görüntüleme yetkiniz yok.', 403);
      const cutover = pilotVisitsFrom();
      const visits = (await pool.query(`SELECT v.id,u.name,u.profession,v.visited_at,v.visited_at<=now() AS verification_available,
        ${visitVerified} AS attendance_verified,o.id IS NOT NULL AS approved,o.expires_at AS offer_expires_at,
        v.status AS visit_status,o.id AS offer_id,v.membership_visit_close_note AS visit_close_note,
        (r.booked_visit_id=v.id AND NOT ${visitVerified} AND o.id IS NULL AND v.status IN ('PENDING','INVITED','NO_SHOW')) AS can_reopen,
        CASE
          WHEN o.id IS NULL THEN NULL
          WHEN o.activation_status='NEW_MEMBER' THEN 'ACTIVATED'
          WHEN o.activation_status='BLOCKED' THEN 'ACTIVATION_REVIEW'
          WHEN o.revoked_at IS NOT NULL THEN 'WITHDRAWN'
          WHEN o.expires_at<=now() AND ${renewalPaymentPending('u.id')} THEN 'PAYMENT_REVIEW'
          WHEN o.expires_at<=now() THEN 'EXPIRED'
          WHEN o.accepted_at IS NOT NULL THEN 'TERMS_ACCEPTED'
          ELSE 'OFFERED'
        END AS offer_status
        FROM visitors v JOIN membership_visit_rights r ON r.group_id=v.group_id
          AND (r.booked_visit_id=v.id OR r.id=v.membership_visit_right_id)
        JOIN users u ON u.id=r.user_id AND u.id=v.inviter_id
        LEFT JOIN membership_offers o ON o.visit_id=v.id AND o.superseded_at IS NULL
        WHERE ((${candidateVisitEligibility('$2')}) OR
          (v.status IN ('NO_SHOW','CANCELLED') AND r.granted_at>=$2)) AND v.group_id=$1
        ORDER BY (v.id IS NOT DISTINCT FROM $3::uuid) DESC,approved,v.visited_at DESC,v.id LIMIT 100`,
      [groupId, cutover, selectedVisit])).rows;
      return { enabled: true, visits, admin: permission.admin };
    })(req, res);
  });
  app.get('/api/membership/visit-tasks', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false, tasks: [], hasMore: false });
    return route(async () => {
      const { after = null } = req.query;
      if (after !== null && !isUuid(after)) {
        throw groupError('MEMBERSHIP_VISIT_TASK_CURSOR_INVALID', 'Geçerli bir görev sayfası seçin.', 400);
      }
      const cutover = pilotVisitsFrom();
      const { rows } = await pool.query(`SELECT v.id,u.name,g.id AS "groupId",g.name AS "groupName",
        v.visited_at AS "visitedAt",${visitVerified} AS "attendanceVerified",${expiredOfferToRenew} AS "offerExpired"
        ${candidateVisit} AND g.status='ACTIVE' AND v.visited_at<=now()
          AND (NOT ${visitOffered} OR ${expiredOfferToRenew})
          AND EXISTS(SELECT 1 FROM group_members chair JOIN users actor ON actor.id=chair.user_id AND actor.account_status='ACTIVE'
            WHERE chair.group_id=g.id AND chair.user_id=$1 AND chair.status='ACTIVE' AND chair.role='PRESIDENT')
        AND ($3::uuid IS NULL OR (v.visited_at,v.id) > (SELECT cursor_visit.visited_at,cursor_visit.id
          FROM visitors cursor_visit JOIN group_members cursor_chair ON cursor_chair.group_id=cursor_visit.group_id
          WHERE cursor_visit.id=$3 AND cursor_chair.user_id=$1 AND cursor_chair.status='ACTIVE' AND cursor_chair.role='PRESIDENT'))
        ORDER BY v.visited_at,v.id LIMIT 26`, [req.user.id, cutover, after]);
      const tasks = rows.slice(0, 25);
      const hasMore = rows.length > 25;
      return { enabled: true, tasks, hasMore, nextCursor: hasMore ? tasks.at(-1).id : null };
    })(req, res);
  });
  app.get('/api/groups/:id/membership-journey', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false });
    return route(async () => {
      const { id: groupId } = req.params;
      const { after = null } = req.query;
      if (!isUuid(groupId) || (after !== null && !isUuid(after))) {
        throw groupError('MEMBERSHIP_JOURNEY_INVALID', 'Geçerli bir grup ve sayfa seçin.', 400);
      }
      return readMembershipJourney(pool, {
        groupId, actorId: req.user.id, startsAt: pilotVisitsFrom(), after, localAppointmentPilot: appointmentsEnabled,
      });
    })(req, res);
  });
  app.post('/api/groups/:id/visitors/:visitId/verify-membership-visit', authenticateToken, route(async req => {
    const { id: groupId, visitId } = req.params;
    if (!isUuid(groupId) || !isUuid(visitId)) throw unavailable();
    const cutover = pilotVisitsFrom();
    return inGroupTransaction(pool, async client => {
      await requireDecider(client, groupId, req.user.id);
      const visit = await client.query(`SELECT v.id ${candidateVisit} AND v.group_id=$1 AND v.id=$3 AND v.visited_at<=now()
        FOR UPDATE OF v`, [groupId, cutover, visitId]);
      if (!visit.rowCount) throw groupError('VISIT_UNAVAILABLE', 'Doğrulanabilecek ziyaret kaydı bulunamadı.', 404);
      await client.query(`INSERT INTO membership_visit_checks(visit_id,confirmed_by) VALUES($1,$2)
        ON CONFLICT (visit_id) DO NOTHING`, [visitId, req.user.id]);
      await client.query("UPDATE visitors SET status='ATTENDED' WHERE id=$1 AND status<>'ATTENDED'", [visitId]);
      return { attendanceVerified: true };
    });
  }));
  app.post('/api/groups/:id/visitors/:visitId/membership-approval', authenticateToken, route(async req => {
    const { id: groupId, visitId } = req.params;
    if (!isUuid(groupId) || !isUuid(visitId)) throw unavailable();
    const previousOfferId = req.body?.previousOfferId ?? null;
    if (previousOfferId !== null && !isUuid(previousOfferId)) throw unavailable();
    const cutover = pilotVisitsFrom();
    const terms = process.env.MEMBERSHIP_OFFER_TERMS_VERSION?.trim();
    const termsText = process.env.MEMBERSHIP_OFFER_TERMS_TEXT?.trim();
    const hours = Number(process.env.MEMBERSHIP_OFFER_VALID_HOURS);
    const prices = Object.fromEntries([...planMonths.keys()].map(plan => [plan, Number(membershipPrices[plan])]));
    if (!terms || !termsText || !Number.isSafeInteger(hours) || hours < 1 || hours > 8760 ||
        Object.values(prices).some(amount => !Number.isFinite(amount) || amount <= 0)) {
      throw groupError('OFFER_SETTINGS_REQUIRED', 'Teklif ayarları tamamlanmamış.', 503);
    }
    return inGroupTransaction(pool, async client => {
      await requireDecider(client, groupId, req.user.id);
      const candidate = (await client.query(`SELECT u.id AS user_id,u.profession
        ${candidateVisit} AND v.group_id=$1 AND v.id=$3 AND v.visited_at<=now() AND v.status='ATTENDED' AND ${visitVerified}
        FOR UPDATE OF v`, [groupId, cutover, visitId])).rows[0];
      if (!candidate) throw groupError('VERIFIED_VISIT_REQUIRED', 'Bu adayın gerçekleşmiş ziyaret kaydı bulunamadı.');
      const { rows: [existing] } = await client.query(`SELECT id,renewed_from_offer_id,revoked_at,activation_status,
        expires_at<=now() AS expired FROM membership_offers WHERE visit_id=$1 AND superseded_at IS NULL
        FOR UPDATE`, [visitId]);
      if (previousOfferId === null && existing) return { offerId: existing.id };
      if (previousOfferId !== null) {
        if (existing?.renewed_from_offer_id === previousOfferId.toLowerCase()) return { offerId: existing.id };
        if (!existing || existing.id !== previousOfferId.toLowerCase() || !existing.expired || existing.revoked_at || existing.activation_status) {
          throw groupError('OFFER_RENEWAL_UNAVAILABLE', 'Yenilenebilecek süresi dolmuş bir teklif bulunamadı.');
        }
      }
      if ((await client.query(`SELECT ${renewalPaymentPending('$1')} AS pending`, [candidate.user_id])).rows[0].pending) {
        throw groupError('OFFER_PAYMENT_REVIEW_REQUIRED', 'Bu adayın sonuçlandırılmamış ödemesi var. Ödeme incelemesi tamamlanınca tekrar deneyin.');
      }
      const activeOffer = await client.query(`SELECT 1 FROM membership_offers
        WHERE user_id=$1 AND revoked_at IS NULL AND superseded_at IS NULL AND expires_at>now() AND activation_status IS NULL`, [candidate.user_id]);
      if (activeOffer.rowCount) throw groupError('OFFER_ALREADY_ACTIVE', 'Adayın geçerli bir üyelik teklifi var.');
      await assertSeat(client, { ...candidate, group_id: groupId });
      if (existing) await client.query('UPDATE membership_offers SET superseded_at=now() WHERE id=$1', [existing.id]);
      const offer = (await client.query(`INSERT INTO membership_offers
        (user_id,group_id,visit_id,approved_by,profession,prices,terms_version,terms_text,expires_at,renewed_from_offer_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+make_interval(hours=>$9),$10) RETURNING id`,
      [candidate.user_id, groupId, visitId, req.user.id, candidate.profession, prices, terms, termsText, hours, existing?.id ?? null])).rows[0];
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        VALUES ($1,'SYSTEM','Üyelik teklifiniz hazır','Koşulları ve üyelik paketlerini inceleyin.','/membership')`, [candidate.user_id]);
      return { offerId: offer.id };
    });
  }));
  app.post('/api/membership/offers/:offerId/accept', authenticateToken, route(async req => {
    const { offerId } = req.params;
    if (!isUuid(offerId)) throw unavailable();
    const result = await pool.query(`UPDATE membership_offers
      SET accepted_at=coalesce(accepted_at,now()),accepted_terms_version=terms_version
      WHERE id=$1 AND user_id=$2 AND terms_version=$3 AND expires_at>now() AND revoked_at IS NULL AND superseded_at IS NULL
        AND visit_id IS NOT NULL AND approved_by IS NOT NULL AND activation_status IS NULL
      RETURNING accepted_at`, [offerId, req.user.id, String(req.body?.termsVersion ?? '')]);
    if (!result.rowCount) throw unavailable();
    return { acceptedAt: result.rows[0].accepted_at };
  }));
}
