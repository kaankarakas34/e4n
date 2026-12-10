import { validIntroMeetUrl } from './membership-intro-calendar.js';

const istanbulDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

export async function deliverIntroAppointmentEmail(pool, appointmentId, sendEmail, cancelled = false) {
  const deliveryColumn = cancelled ? 'cancellation_email_delivery' : 'email_delivery';
  const attemptedAtColumn = cancelled ? 'cancellation_email_attempted_at' : 'email_attempted_at';
  const sentAtColumn = cancelled ? 'cancellation_email_sent_at' : 'email_sent_at';
  const eligible = cancelled ? "state='CANCELLED'" : "state='SCHEDULED' AND cancellation_requested_at IS NULL";
  const { rows: [appointment] } = await pool.query(`
    SELECT a.starts_at, a.ends_at, a.meet_url, a.${deliveryColumn} AS email_delivery, u.email
    FROM membership_intro_appointments a JOIN membership_intro_requests r ON r.id=a.request_id
    JOIN users u ON u.id=r.user_id WHERE a.id=$1 AND a.${eligible}
  `, [appointmentId]);
  if (!appointment || (!cancelled && !validIntroMeetUrl(appointment.meet_url))) return 'PENDING';
  if (!['PENDING', 'RETRY'].includes(appointment.email_delivery)) return appointment.email_delivery;

  const claim = await pool.query(`
    UPDATE membership_intro_appointments SET ${deliveryColumn}='SENDING', ${attemptedAtColumn}=now()
    WHERE id=$1 AND ${eligible} AND ${deliveryColumn} IN ('PENDING','RETRY')
  `, [appointmentId]);
  if (!claim.rowCount) {
    const { rows: [current] } = await pool.query(
      `SELECT ${deliveryColumn} AS email_delivery FROM membership_intro_appointments WHERE id=$1`, [appointmentId]);
    return current?.email_delivery ?? 'PENDING';
  }

  const time = istanbulDate.formatRange(appointment.starts_at, appointment.ends_at);
  const subject = cancelled ? 'E4N tanışma görüşmeniz iptal edildi' : 'E4N tanışma görüşmeniz';
  const html = cancelled ? '<p>' + time + ' (İstanbul saati) için planlanan tanışma görüşmesi iptal edildi.</p>'
    : '<p>E4N tanışma görüşmeniz planlandı.</p><p>' + time + ' (İstanbul saati)</p>'
      + '<p><a href="' + appointment.meet_url + '">Google Meet görüşmesine katıl</a></p>';
  let delivery = 'UNKNOWN';
  try {
    const result = await sendEmail(appointment.email, subject, html, [],
      { messageId: '<e4n-intro-' + appointmentId + (cancelled ? '-cancelled' : '') + '@event4network.com>' });
    if (result?.success === true) delivery = 'SENT';
    else if (result?.retryable === true) delivery = 'RETRY';
  } catch {
    // A connection loss can leave delivery unconfirmed. Keep that state for operations.
  }
  await pool.query(`
    UPDATE membership_intro_appointments SET ${deliveryColumn}=$2,
      ${sentAtColumn}=CASE WHEN $2='SENT' THEN now() ELSE NULL END
    WHERE id=$1 AND ${deliveryColumn}='SENDING'
  `, [appointmentId, delivery]);
  return delivery;
}
