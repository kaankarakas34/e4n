import { randomBytes } from 'node:crypto';

export const siteUrl = () => (process.env.PUBLIC_SITE_URL || 'https://www.event4network.com').replace(/\/$/, '');

export const logEvent = (db, visitorId, kind, detail = '', actorId = null) => db.query(
  'INSERT INTO crm_events(visitor_id,kind,detail,actor_id) VALUES ($1,$2,$3,$4)', [visitorId, kind, detail, actorId]);

export async function bookingToken(db, visitorId) {
  const { rows: [row] } = await db.query(`UPDATE public_visitors SET booking_token=coalesce(booking_token,$2)
    WHERE id=$1 RETURNING booking_token`, [visitorId, randomBytes(18).toString('base64url')]);
  return row?.booking_token ?? null;
}

export async function transaction(pool, run) {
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

/** Türkiye cep numarasını WhatsApp'ın beklediği biçime çevirir; geçersizse null. */
export function whatsappNumber(value) {
  let digits = String(value ?? '').replace(/\D/g, '').replace(/^00/, '');
  if (/^05\d{9}$/.test(digits)) digits = '9' + digits;
  else if (/^5\d{9}$/.test(digits)) digits = '90' + digits;
  if (digits.startsWith('90')) return /^905\d{9}$/.test(digits) ? digits : null;
  return /^[1-9]\d{9,14}$/.test(digits) && String(value).trim().match(/^(\+|00)/) ? digits : null;
}
