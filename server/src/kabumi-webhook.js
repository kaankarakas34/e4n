import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { validIntroMeetUrl } from './membership-intro-calendar.js';
import { membershipPilotEnabled } from './membership-pilot.js';

const bookingEvents = new Set(['booking.created', 'booking.rescheduled', 'booking.cancelled']);
const identifier = /^[a-zA-Z0-9_.:-]{1,128}$/;
const signedDigest = /^sha256=([a-f\d]{64})$/i;
const dateWithOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const rawJson = express.raw({ type: () => true, limit: '256kb', inflate: false });

export const kabumiAppointmentsEnabled = () => membershipPilotEnabled() && Boolean(process.env.KABUMI_WEBHOOK_SECRET);

function verified(raw, timestamp, signature, secret, now) {
  if (!Buffer.isBuffer(raw) || !/^\d{10,11}$/.test(timestamp ?? '') ||
      Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const digest = signedDigest.exec(signature ?? '')?.[1];
  if (!digest) return false;
  const expected = createHmac('sha256', secret).update(timestamp + '.').update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(digest, 'hex'));
}

function timestamp(value) {
  if (typeof value !== 'string' || !dateWithOffset.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : null;
}

const isId = value => Number.isSafeInteger(value) && value > 0;
const string = (value, max) => typeof value === 'string' && !value.includes('\0') && value.length <= max;
const email = value => string(value, 255) && /^[^@\s]+@[^@\s]+$/.test(value.trim());

function bookingSnapshot(payload) {
  const { booking, company, id } = payload;
  const { guest, type, hosts, location } = booking ?? {};
  const sentAt = timestamp(payload.sent_at);
  const startsAt = timestamp(booking?.starts_at);
  const endsAt = timestamp(booking?.ends_at);
  if (company?.slug !== 'e4n' || typeof id !== 'string' || !identifier.test(id) || !isId(booking?.id) ||
      !['confirmed', 'cancelled'].includes(booking.status) || !sentAt || !startsAt || !endsAt || endsAt <= startsAt ||
      !string(guest?.name, 255) || !guest.name.trim() || !email(guest.email) ||
      !string(guest.phone ?? '', 50) || !string(guest.note ?? '', 10000) || !string(guest.organization ?? '', 255) ||
      !isId(type?.id) || !string(type.name, 255) || !type.name.trim() || !string(booking.timezone, 100) ||
      !Array.isArray(hosts) || hosts.length > 100 ||
      !hosts.every(host => string(host?.name, 255) && email(host.email))) return null;
  const introTypeId = process.env.KABUMI_INTRO_TYPE_ID;
  return {
    id: booking.id, status: booking.status, startsAt, endsAt, timezone: booking.timezone,
    name: guest.name.trim(), email: guest.email.trim().toLowerCase(), phone: guest.phone?.trim() ?? '',
    note: guest.note ?? '', company: guest.organization?.trim() ?? '',
    typeId: type.id, type: type.name.trim(),
    hosts: hosts.map(host => ({ name: host.name, email: host.email.trim().toLowerCase() })),
    meetUrl: validIntroMeetUrl(location?.meet_url) ? location.meet_url : null,
    consent: booking.marketing_consent === true,
    intro: introTypeId ? String(type.id) === introTypeId : type.name.trim().toLocaleLowerCase('tr-TR') === 'tanışma görüşmesi',
    sentAt, eventId: id,
  };
}

async function linkContact(client, booking) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('kabumi-crm:' || $1, 0))", [booking.email]);
  const { rows: [person] } = await client.query(`SELECT
    (SELECT id FROM users WHERE lower(btrim(email))=$1
     ORDER BY (role='MEMBER') DESC NULLS LAST, created_at, id LIMIT 1) AS user_id,
    (SELECT id FROM public_visitors WHERE lower(btrim(email))=$1
     ORDER BY (event_id IS NULL) DESC, created_at DESC NULLS LAST, id LIMIT 1) AS crm_id`, [booking.email]);
  if (!person.user_id && !person.crm_id) {
    const { rows: [lead] } = await client.query(`INSERT INTO public_visitors
      (name,email,phone,company,source,status,kvkk_accepted)
      VALUES ($1,$2,$3,$4,'kabumi','PENDING',false) RETURNING id`, [
      booking.name, booking.email, booking.phone, booking.company,
    ]);
    person.crm_id = lead.id;
  }
  await client.query('UPDATE kabumi_bookings SET user_id=$2,crm_id=$3 WHERE kabumi_booking_id=$1',
    [booking.id, person.user_id, person.crm_id]);
}

async function acceptDelivery(client, deliveryId, booking) {
  const { rowCount: received } = await client.query(`INSERT INTO kabumi_webhook_deliveries(delivery_id)
    VALUES($1) ON CONFLICT DO NOTHING`, [deliveryId]);
  if (!received) return;
  const { rowCount: saved } = await client.query(`INSERT INTO kabumi_bookings (
      kabumi_booking_id,status,starts_at,ends_at,timezone,guest_name,guest_email,guest_phone,guest_note,
      meeting_type_id,meeting_type,hosts,meet_url,marketing_consent,is_intro,source_sent_at,source_event_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17)
    ON CONFLICT (kabumi_booking_id) DO UPDATE SET
      status=EXCLUDED.status,starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,timezone=EXCLUDED.timezone,
      guest_name=EXCLUDED.guest_name,guest_email=EXCLUDED.guest_email,guest_phone=EXCLUDED.guest_phone,
      guest_note=EXCLUDED.guest_note,meeting_type_id=EXCLUDED.meeting_type_id,meeting_type=EXCLUDED.meeting_type,
      hosts=EXCLUDED.hosts,meet_url=EXCLUDED.meet_url,marketing_consent=EXCLUDED.marketing_consent,
      is_intro=EXCLUDED.is_intro,source_sent_at=EXCLUDED.source_sent_at,source_event_id=EXCLUDED.source_event_id,
      updated_at=now()
    WHERE (EXCLUDED.source_sent_at,EXCLUDED.status='cancelled',length(EXCLUDED.source_event_id),EXCLUDED.source_event_id COLLATE "C")
      > (kabumi_bookings.source_sent_at,kabumi_bookings.status='cancelled',length(kabumi_bookings.source_event_id),kabumi_bookings.source_event_id COLLATE "C")`, [
    booking.id, booking.status, booking.startsAt, booking.endsAt, booking.timezone,
    booking.name, booking.email, booking.phone, booking.note, booking.typeId, booking.type,
    JSON.stringify(booking.hosts), booking.meetUrl, booking.consent, booking.intro, booking.sentAt, booking.eventId,
  ]);
  if (saved) await linkContact(client, booking);
}

async function persistDelivery(pool, deliveryId, booking) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await acceptDelivery(client, deliveryId, booking);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function installKabumiWebhook(app, { pool, now = Date.now }) {
  app.post('/api/kabumi/webhook', rawJson, async (req, res) => {
    const secret = process.env.KABUMI_WEBHOOK_SECRET;
    if (!secret) return res.sendStatus(503);
    if (!verified(req.body, req.get('x-kabumi-timestamp'), req.get('x-kabumi-signature'), secret, now())) {
      return res.sendStatus(401);
    }
    let payload;
    try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(req.body)); }
    catch { return res.sendStatus(400); }
    if (!payload || payload.event !== req.get('x-kabumi-event')) return res.sendStatus(400);
    if (payload.event === 'ping') return res.sendStatus(200);
    const deliveryId = req.get('x-kabumi-delivery');
    if (!bookingEvents.has(payload.event) || !deliveryId || !identifier.test(deliveryId)) return res.sendStatus(400);
    const booking = bookingSnapshot(payload);
    if (!booking) return res.sendStatus(400);
    if (!kabumiAppointmentsEnabled()) return res.sendStatus(503);
    try {
      await persistDelivery(pool, deliveryId, booking);
      return res.sendStatus(200);
    } catch (error) {
      console.error('Kabumi webhook write failed', /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? error.code : '');
      return res.sendStatus(503);
    }
  });
}

export function installKabumiBookingAdmin(app, { pool, authenticateToken }) {
  app.get('/api/admin/kabumi/bookings', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.user.role !== 'ADMIN') return res.sendStatus(403);
    const before = req.query.before ?? null;
    if (before !== null && (typeof before !== 'string' || !/^\d+$/.test(before) || !isId(Number(before)))) {
      return res.sendStatus(400);
    }
    try {
      const { rowCount } = await pool.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [req.user.id]);
      if (!rowCount) return res.sendStatus(403);
      if (!kabumiAppointmentsEnabled()) return res.json({ enabled: false });
      const { rows } = await pool.query(`SELECT kabumi_booking_id::text AS id,status,starts_at AS "startsAt",
        ends_at AS "endsAt",guest_name AS "guestName",guest_email AS "guestEmail",guest_phone AS "guestPhone",
        guest_note AS "guestNote",meeting_type AS "meetingType",hosts,
        CASE WHEN status='confirmed' THEN meet_url END AS "meetUrl",
        user_id AS "userId",crm_id AS "crmId" FROM kabumi_bookings
        WHERE $1::bigint IS NULL OR kabumi_booking_id < $1
        ORDER BY kabumi_booking_id DESC LIMIT 51`, [before]);
      const bookings = rows.slice(0, 50);
      return res.json({ enabled: true, bookings, next: rows.length > 50 ? bookings.at(-1).id : null });
    } catch {
      return res.sendStatus(503);
    }
  });
}
