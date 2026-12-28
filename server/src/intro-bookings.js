import { isUuid } from './group-capacity.js';
import { validIntroMeetUrl } from './membership-intro-calendar.js';
import { bookingToken, logEvent, siteUrl, transaction } from './crm-store.js';

const tokenShape = /^[\w-]{24}$/;
const emailShape = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;
const dateLabel = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const fail = (status, code, error) => Object.assign(new Error(error), { status, code });
const answer = (res, error) => {
  if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
  if (error.code === '23505' || error.code === '23P01') return res.status(409).json({ code: 'SLOT_TAKEN', error: 'Bu saat az önce doldu. Lütfen başka bir saat seçin.' });
  console.error('Intro booking failed', error?.code ?? '');
  return res.status(503).json({ error: 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' });
};

// Şu andan en az 2 saat sonrası ve en çok 60 gün; dolu saatler listelenmez.
const openSlot = `s.closed_at IS NULL AND s.starts_at>now()+interval '2 hours' AND s.starts_at<now()+interval '60 days'
  AND NOT EXISTS(SELECT 1 FROM intro_bookings taken WHERE taken.slot_id=s.id AND taken.state<>'cancelled')`;

const bookingSql = `SELECT b.id,b.state,b.email_state,s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.meet_url AS "meetUrl",u.name AS host
  FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id JOIN users u ON u.id=s.host_id`;

const icsDate = value => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
function calendarFile(booking, cancelled) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//E4N//Tanisma//TR', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + booking.id + '@event4network.com', 'DTSTAMP:' + icsDate(Date.now()), 'SEQUENCE:' + (cancelled ? 1 : 0),
    'DTSTART:' + icsDate(booking.startsAt), 'DTEND:' + icsDate(booking.endsAt), 'SUMMARY:E4N tanışma görüşmesi',
    'LOCATION:' + booking.meetUrl, 'STATUS:' + (cancelled ? 'CANCELLED' : 'CONFIRMED'),
    ...(cancelled ? [] : ['BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:E4N tanışma görüşmesi', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

async function notify(pool, sendEmail, bookingId, cancelled = false) {
  const { rows: [booking] } = await pool.query(`SELECT b.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.meet_url AS "meetUrl",
      host.name AS host,host.email AS "hostEmail",v.name,v.email,v.phone,v.booking_token AS token
    FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id JOIN users host ON host.id=s.host_id
    JOIN public_visitors v ON v.id=b.visitor_id WHERE b.id=$1`, [bookingId]);
  if (!booking) return;
  const time = dateLabel.format(new Date(booking.startsAt)) + ' (İstanbul saati)';
  const files = [{ filename: 'e4n-gorusme.ics', content: calendarFile(booking, cancelled), contentType: 'text/calendar; charset=utf-8' }];
  const link = siteUrl() + '/gorusme/' + booking.token;
  let state = 'NO_EMAIL';
  if (booking.email) {
    const html = '<p>Merhaba ' + escapeHtml(booking.name) + ',</p>' + (cancelled
      ? '<p>' + time + ' için planlanan E4N tanışma görüşmeniz iptal edildi.</p><p><a href="' + link + '">Yeni gün ve saat seçin</a></p>'
      : '<p>E4N tanışma görüşmeniz planlandı.</p><p><strong>' + time + '</strong><br>Görüşeceğiniz kişi: ' + escapeHtml(booking.host)
        + '</p><p><a href="' + escapeHtml(booking.meetUrl) + '">Google Meet görüşmesine katıl</a></p><p><a href="' + link + '">Saati değiştir veya iptal et</a></p>');
    const result = await sendEmail(booking.email, cancelled ? 'E4N tanışma görüşmeniz iptal edildi' : 'E4N tanışma görüşmeniz', html, files).catch(() => null);
    state = result?.success ? 'SENT' : 'FAILED';
  }
  await pool.query('UPDATE intro_bookings SET email_state=$2 WHERE id=$1', [bookingId, state]);
  if (booking.hostEmail) await sendEmail(booking.hostEmail, (cancelled ? 'Görüşme iptal: ' : 'Yeni görüşme: ') + String(booking.name).replace(/[\r\n]/g, ' '),
    '<p>' + escapeHtml(booking.name) + ' · ' + escapeHtml(booking.phone) + ' · ' + escapeHtml(booking.email) + '</p><p>' + time + '</p>', files).catch(() => null);
}

export function installIntroBookings(app, { pool, authenticateToken, sendEmail, limiter }) {
  const visitorFor = async (db, token, lock = false) => {
    if (!tokenShape.test(token)) throw fail(404, 'NOT_FOUND', 'Bu görüşme bağlantısı geçerli değil.');
    const { rows: [visitor] } = await db.query('SELECT * FROM public_visitors WHERE booking_token=$1' + (lock ? ' FOR UPDATE' : ''), [token]);
    if (!visitor) throw fail(404, 'NOT_FOUND', 'Bu görüşme bağlantısı geçerli değil.');
    return visitor;
  };
  const closed = visitor => ['REJECTED', 'FULL_SEAT', 'CONVERTED'].includes(visitor.status);
  const latest = async (db, visitorId) => (await db.query(bookingSql + ` WHERE b.visitor_id=$1
    ORDER BY (b.state='confirmed') DESC,b.created_at DESC LIMIT 1`, [visitorId])).rows[0] ?? null;

  const publicState = async (db, visitor) => {
    const booking = await latest(db, visitor.id);
    const { rows: slots } = closed(visitor) || booking?.state === 'completed' ? { rows: [] } : await db.query(`
      SELECT DISTINCT ON (s.starts_at) s.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt" FROM intro_slots s
      WHERE ${openSlot} ORDER BY s.starts_at,s.id LIMIT 1000`);
    return { firstName: String(visitor.name).trim().split(/\s+/)[0], needsEmail: !emailShape.test(visitor.email ?? ''), closed: closed(visitor), slots,
      booking: booking && { state: booking.state, startsAt: booking.startsAt, endsAt: booking.endsAt, host: booking.host,
        emailSent: booking.email_state === 'SENT', meetUrl: booking.state === 'confirmed' ? booking.meetUrl : null } };
  };

  app.get('/api/gorusme/:token', limiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return res.json(await publicState(pool, await visitorFor(pool, req.params.token))); } catch (error) { return answer(res, error); }
  });

  app.post('/api/gorusme/:token/book', limiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const { slotId, email } = req.body ?? {};
      if (!isUuid(slotId)) throw fail(400, 'SLOT_INVALID', 'Bir saat seçin.');
      const { visitor, bookingId } = await transaction(pool, async db => {
        const visitor = await visitorFor(db, req.params.token, true);
        if (closed(visitor)) throw fail(409, 'CLOSED', 'Bu başvuru için yeni görüşme seçilemiyor.');
        if (!emailShape.test(visitor.email ?? '')) {
          if (typeof email !== 'string' || email.length > 255 || !emailShape.test(email.trim())) throw fail(400, 'EMAIL_REQUIRED', 'Görüşme linkini gönderebilmemiz için geçerli bir e-posta yazın.');
          visitor.email = email.trim().toLowerCase();
          await db.query('UPDATE public_visitors SET email=$2 WHERE id=$1', [visitor.id, visitor.email]);
        }
        const { rows: [slot] } = await db.query(`SELECT s.id,s.starts_at FROM intro_slots s WHERE s.id=$1 AND ${openSlot} FOR UPDATE OF s`, [slotId]);
        if (!slot) throw fail(409, 'SLOT_TAKEN', 'Bu saat az önce doldu. Lütfen başka bir saat seçin.');
        const current = await latest(db, visitor.id);
        if (current?.state === 'completed') throw fail(409, 'CLOSED', 'Görüşmeniz tamamlanmış görünüyor.');
        // Yeni seçim eskisinin yerine geçer; eski saat yeniden açılır.
        await db.query("UPDATE intro_bookings SET state='cancelled',updated_at=now() WHERE visitor_id=$1 AND state='confirmed'", [visitor.id]);
        const { rows: [created] } = await db.query('INSERT INTO intro_bookings(slot_id,visitor_id) VALUES ($1,$2) RETURNING id', [slotId, visitor.id]);
        await db.query("UPDATE public_visitors SET status='BOOKED' WHERE id=$1", [visitor.id]);
        await logEvent(db, visitor.id, current?.state === 'confirmed' ? 'BOOKING_CHANGED' : 'BOOKED', dateLabel.format(slot.starts_at));
        return { visitor, bookingId: created.id };
      });
      await notify(pool, sendEmail, bookingId).catch(() => null);
      return res.status(201).json(await publicState(pool, { ...visitor, status: 'BOOKED' }));
    } catch (error) { return answer(res, error); }
  });

  const cancel = (visitorWhere, value, actorId = null) => transaction(pool, async db => {
    const { rows: [booking] } = await db.query(`UPDATE intro_bookings b SET state='cancelled',updated_at=now() FROM intro_slots s
      WHERE s.id=b.slot_id AND b.state='confirmed' AND ${visitorWhere} RETURNING b.id,b.visitor_id,s.starts_at`, [value]);
    if (!booking) throw fail(409, 'NO_BOOKING', 'İptal edilecek bir görüşme bulunamadı.');
    await db.query("UPDATE public_visitors SET status='CONTACTED' WHERE id=$1 AND status='BOOKED'", [booking.visitor_id]);
    await logEvent(db, booking.visitor_id, 'BOOKING_CANCELLED', dateLabel.format(booking.starts_at), actorId);
    return booking;
  });

  app.post('/api/gorusme/:token/cancel', limiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const visitor = await visitorFor(pool, req.params.token);
      const booking = await cancel('s.starts_at>now() AND b.visitor_id=$1', visitor.id);
      await notify(pool, sendEmail, booking.id, true).catch(() => null);
      return res.json(await publicState(pool, await visitorFor(pool, req.params.token)));
    } catch (error) { return answer(res, error); }
  });

  // Oturum açmış aday da aynı takvimi kullanır; CRM kartı yoksa açılır.
  app.post('/api/me/intro-link', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const token = await transaction(pool, async db => {
        const { rows: [user] } = await db.query("SELECT id,name,lower(btrim(email)) AS email,phone FROM users WHERE id=$1 AND role='MEMBER' FOR UPDATE", [req.user.id]);
        if (!user?.email) throw fail(403, 'FORBIDDEN', 'Bu hesap için görüşme seçilemiyor.');
        const { rows: [known] } = await db.query(`SELECT id FROM public_visitors WHERE lower(btrim(email))=$1 AND event_id IS NULL
          ORDER BY (booking_token IS NOT NULL) DESC,created_at DESC LIMIT 1`, [user.email]);
        let id = known?.id;
        if (!id) {
          ({ rows: [{ id }] } = await db.query(`INSERT INTO public_visitors(name,email,phone,source,status,kvkk_accepted)
            VALUES ($1,$2,$3,'uye_adayi','PENDING',false) RETURNING id`, [user.name || user.email, user.email, user.phone]));
          await logEvent(db, id, 'ACCOUNT_OPENED');
        }
        return bookingToken(db, id);
      });
      return res.json({ token });
    } catch (error) { return answer(res, error); }
  });

  app.get('/api/admin/intro/calendar', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const { rows: slots } = await pool.query(`SELECT s.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt",s.meet_url AS "meetUrl",
          s.host_id AS "hostId",u.name AS host,b.id AS "bookingId",b.state,b.email_state AS "emailState",v.id AS "visitorId",v.name AS "visitorName",v.phone AS "visitorPhone"
        FROM intro_slots s JOIN users u ON u.id=s.host_id
        LEFT JOIN intro_bookings b ON b.slot_id=s.id AND b.state<>'cancelled' LEFT JOIN public_visitors v ON v.id=b.visitor_id
        WHERE (s.closed_at IS NULL OR b.id IS NOT NULL) AND s.starts_at>now()-interval '30 days' AND (b.id IS NOT NULL OR s.starts_at>now())
        ORDER BY s.starts_at,u.name`);
      const { rows: hosts } = await pool.query("SELECT id,name FROM users WHERE role IN ('ADMIN','PRESIDENT') AND account_status='ACTIVE' ORDER BY (id=$1) DESC,name", [req.user.id]);
      const { rows: [last] } = await pool.query('SELECT meet_url FROM intro_slots ORDER BY created_at DESC LIMIT 1');
      return res.json({ slots, hosts, lastMeetUrl: last?.meet_url ?? '' });
    } catch (error) { return answer(res, error); }
  });

  // Günler × saat aralığı kadar randevu saati açar; dolu saatlerle çakışanlar atlanır.
  app.post('/api/admin/intro/slots', authenticateToken, async (req, res) => {
    try {
      const { hostId, days, from, to, minutes, meetUrl } = req.body ?? {};
      const clock = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value ?? '') ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN;
      const [start, end] = [clock(from), clock(to)];
      const validDays = Array.isArray(days) && days.length > 0 && days.length <= 62
        && days.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day));
      if (!isUuid(hostId) || !validDays || ![15, 20, 30, 45, 60].includes(minutes) || !(end - start >= minutes)) throw fail(400, 'SLOTS_INVALID', 'Günleri, saat aralığını ve süreyi kontrol edin.');
      if (!validIntroMeetUrl(meetUrl)) throw fail(400, 'MEET_INVALID', 'Google Meet linkini https://meet.google.com/abc-defg-hij biçiminde girin.');
      const { rowCount: host } = await pool.query("SELECT 1 FROM users WHERE id=$1 AND role IN ('ADMIN','PRESIDENT') AND account_status='ACTIVE'", [hostId]);
      if (!host) throw fail(400, 'HOST_INVALID', 'Görüşmeyi yapacak kişiyi seçin.');
      const starts = [...new Set(days)].flatMap(day => {
        const list = [];
        for (let at = start; at + minutes <= end; at += minutes) list.push(day + ' ' + String(Math.floor(at / 60)).padStart(2, '0') + ':' + String(at % 60).padStart(2, '0'));
        return list;
      });
      const { rowCount: created } = await pool.query(`INSERT INTO intro_slots(host_id,starts_at,ends_at,meet_url,created_by)
        SELECT $1,at,at+make_interval(mins=>$3),$4,$5 FROM (SELECT value::timestamp AT TIME ZONE 'Europe/Istanbul' AS at FROM unnest($2::text[]) value) times
        WHERE at>now() ON CONFLICT DO NOTHING`, [hostId, starts, minutes, meetUrl, req.user.id]);
      return res.status(201).json({ created, skipped: starts.length - created });
    } catch (error) { return answer(res, error); }
  });

  app.delete('/api/admin/intro/slots/:id', authenticateToken, async (req, res) => {
    try {
      if (!isUuid(req.params.id)) throw fail(400, 'SLOT_INVALID', 'Saat bulunamadı.');
      await transaction(pool, async db => {
        await db.query('SELECT 1 FROM intro_slots WHERE id=$1 FOR UPDATE', [req.params.id]);
        const { rowCount } = await db.query(`UPDATE intro_slots s SET closed_at=now() WHERE id=$1 AND closed_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM intro_bookings b WHERE b.slot_id=s.id AND b.state<>'cancelled')`, [req.params.id]);
        if (!rowCount) throw fail(409, 'SLOT_BOOKED', 'Bu saatte görüşme var. Önce görüşmeyi iptal edin.');
      });
      return res.json({ success: true });
    } catch (error) { return answer(res, error); }
  });

  app.put('/api/admin/intro/bookings/:id', authenticateToken, async (req, res) => {
    try {
      const { id } = req.params;
      const { state } = req.body ?? {};
      if (!isUuid(id) || !['completed', 'no_show', 'cancelled'].includes(state)) throw fail(400, 'STATE_INVALID', 'Geçerli bir sonuç seçin.');
      if (state === 'cancelled') {
        await cancel('b.id=$1', id, req.user.id);
        await notify(pool, sendEmail, id, true).catch(() => null);
      } else await transaction(pool, async db => {
        const { rows: [booking] } = await db.query(`UPDATE intro_bookings b SET state=$2,updated_at=now() FROM intro_slots s
          WHERE b.id=$1 AND s.id=b.slot_id AND s.starts_at<=now() AND b.state<>'cancelled' RETURNING b.visitor_id`, [id, state]);
        if (!booking) throw fail(409, 'NOT_STARTED', 'Görüşme saati gelmeden sonuç girilemez.');
        await db.query("UPDATE public_visitors SET status=$2 WHERE id=$1 AND status IN ('PENDING','CONTACTED','BOOKED','MET')",
          [booking.visitor_id, state === 'completed' ? 'MET' : 'CONTACTED']);
        await logEvent(db, booking.visitor_id, state === 'completed' ? 'MET' : 'NO_SHOW', '', req.user.id);
      });
      return res.json({ success: true });
    } catch (error) { return answer(res, error); }
  });
}
