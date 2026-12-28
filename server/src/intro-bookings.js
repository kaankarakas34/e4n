import { isUuid } from './group-capacity.js';
import { bookingToken, logEvent, siteUrl, transaction } from './crm-store.js';
import { createMeet, hostComplete, hostFree, hostReady, listHosts, refreshHosts, removeMeet, slotMeet } from './intro-hosts.js';
import { deliver, firstName, kapsoConnected, templateMessage } from './kapso.js';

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

// Şu andan en az 2 saat sonrası ve en çok 60 gün. Saat, onu açan kişilerden en az biri boşsa görünür.
const openSlot = `${hostReady} AND ${hostFree} AND s.closed_at IS NULL AND s.starts_at>now()+interval '2 hours' AND s.starts_at<now()+interval '60 days'
  AND NOT EXISTS(SELECT 1 FROM intro_bookings taken WHERE taken.slot_id=s.id AND taken.state<>'cancelled')`;

/**
 * Sabit saatler: takvimi bağlı herkes için bugünden başlayarak 14 gün, her gün 10.00-19.00, yarım saatlik. Öğle arası (12.00-13.00) hiçbir yoldan açılmaz.
 * Elle kapatılan saat yeniden açılmaz. INTRO_HOURS ile değişir (ör. 09:00-18:00), "off" ile kapanır.
 */
async function openFixedHours(pool) {
  const [, from, to] = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(process.env.INTRO_HOURS || '10:00-19:00') ?? [];
  if (!from) return;
  await pool.query(`INSERT INTO intro_slots(host_id,starts_at,ends_at,meet_url)
    SELECT h.id,t.at,t.at+interval '30 minutes',${slotMeet} FROM intro_hosts h,
      (SELECT (day+$1::time+n*interval '30 minutes') AT TIME ZONE 'Europe/Istanbul' AS at,$1::time-time '00:00'+n*interval '30 minutes' AS clock
        FROM generate_series((now() AT TIME ZONE 'Europe/Istanbul')::date::timestamp,(now() AT TIME ZONE 'Europe/Istanbul')::date+interval '13 days',interval '1 day') day,
          generate_series(0,47) n WHERE $1::time-time '00:00'+(n+1)*interval '30 minutes'<=$2::time-time '00:00') t
    WHERE h.removed_at IS NULL AND h.connected_at IS NOT NULL AND ${hostComplete} AND t.at>now() AND (t.clock>=interval '13 hours' OR t.clock+interval '30 minutes'<=interval '12 hours')
      AND NOT EXISTS(SELECT 1 FROM intro_slots s WHERE s.host_id=h.id AND tstzrange(s.starts_at,s.ends_at)&&tstzrange(t.at,t.at+interval '30 minutes'))
    ON CONFLICT DO NOTHING`, [from, to]);
}

/** Adayın takviminde seçebileceği en az bir saat var mı? */
export async function hasOpenSlot(pool) {
  await refreshHosts(pool);
  await openFixedHours(pool);
  return Boolean((await pool.query(`SELECT 1 FROM intro_slots s JOIN intro_hosts h ON h.id=s.host_id WHERE ${openSlot} LIMIT 1`)).rowCount);
}

const bookingSql = `SELECT b.id,b.state,b.email_state,s.starts_at AS "startsAt",s.ends_at AS "endsAt",coalesce(b.meet_url,s.meet_url) AS "meetUrl",u.name AS host
  FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id JOIN intro_hosts u ON u.id=s.host_id`;

const icsDate = value => new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
function calendarFile(booking, cancelled) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//E4N//Tanisma//TR', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + booking.id + '@event4network.com', 'DTSTAMP:' + icsDate(Date.now()), 'SEQUENCE:' + (cancelled ? 1 : 0),
    'DTSTART:' + icsDate(booking.startsAt), 'DTEND:' + icsDate(booking.endsAt), 'SUMMARY:E4N tanışma görüşmesi',
    'LOCATION:' + (booking.meetUrl || 'Google Meet'), 'STATUS:' + (cancelled ? 'CANCELLED' : 'CONFIRMED'),
    ...(cancelled ? [] : ['BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:E4N tanışma görüşmesi', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

/** Adaya ve görüşmeyi yapacak kişiye WhatsApp bilgisi. Şablon tanımlı değilse gönderilmez. */
async function tellWhatsapp(pool, booking, time, cancelled, onlyHost) {
  if (!kapsoConnected()) return;
  const { KAPSO_BOOKED_TEMPLATE: booked, KAPSO_HOST_TEMPLATE: host } = process.env;
  // Google linki geciktiyse aday onu görüşme sayfasında bulur.
  const meet = booking.meetUrl || siteUrl() + '/gorusme/' + booking.token;
  await Promise.all([
    booked && !cancelled && !onlyHost && deliver(pool, { id: booking.visitorId, name: booking.name, phone: booking.phone }, {
      kind: 'BOOKED', message: templateMessage(booked, [time, meet], booking.token), body: 'Görüşme onayı: ' + time + ' · ' + meet }),
    host && booking.hostPhone && deliver(pool, { id: booking.visitorId, name: booking.host, phone: booking.hostPhone }, {
      kind: 'HOST', message: templateMessage(host, [firstName(booking.host), cancelled ? 'iptal edildi' : 'planlandı', booking.name, time]),
      body: booking.host + ' için: görüşme ' + (cancelled ? 'iptal edildi: ' : 'planlandı: ') + time }),
  ]);
}

/** onlyHost: aday başka saate geçti; yalnız eski görüşmenin sahibi iptali öğrenir. */
// Posta sunucusu yavaşsa randevu isteği onu beklerken zaman aşımına uğramasın; süre dolarsa mail gitmemiş sayılır.
const mailLimit = 6000;
const mail = (sendEmail, ...message) => Promise.race([sendEmail(...message).catch(() => null),
  new Promise(resolve => { setTimeout(resolve, mailLimit, null).unref(); })]);
async function notify(pool, sendEmail, bookingId, { cancelled = false, onlyHost = false } = {}) {
  const { rows: [booking] } = await pool.query(`SELECT b.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt",coalesce(b.meet_url,s.meet_url) AS "meetUrl",
      host.name AS host,host.email AS "hostEmail",host.phone AS "hostPhone",v.id AS "visitorId",v.name,v.email,v.phone,v.booking_token AS token
    FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id JOIN intro_hosts host ON host.id=s.host_id
    JOIN public_visitors v ON v.id=b.visitor_id WHERE b.id=$1`, [bookingId]);
  if (!booking) return;
  const removed = cancelled ? removeMeet(pool, bookingId) : null;
  const time = dateLabel.format(new Date(booking.startsAt)) + ' (İstanbul saati)';
  const files = [{ filename: 'e4n-gorusme.ics', content: calendarFile(booking, cancelled), contentType: 'text/calendar; charset=utf-8' }];
  const link = siteUrl() + '/gorusme/' + booking.token;
  const whatsapp = tellWhatsapp(pool, booking, time, cancelled, onlyHost).catch(() => console.error('Booking WhatsApp failed'));
  const toHost = booking.hostEmail ? mail(sendEmail, booking.hostEmail, (cancelled ? 'Görüşme iptal: ' : 'Yeni görüşme: ') + String(booking.name).replace(/[\r\n]/g, ' '),
    '<p>' + escapeHtml(booking.name) + ' · ' + escapeHtml(booking.phone) + ' · ' + escapeHtml(booking.email) + '</p><p>' + time + '</p>'
      + (booking.meetUrl && !cancelled ? '<p><a href="' + escapeHtml(booking.meetUrl) + '">Google Meet görüşmesini aç</a></p>' : ''), files) : null;
  let state = 'NO_EMAIL';
  if (booking.email && !onlyHost) {
    const html = '<p>Merhaba ' + escapeHtml(booking.name) + ',</p>' + (cancelled
      ? '<p>' + time + ' için planlanan E4N tanışma görüşmeniz iptal edildi.</p><p><a href="' + link + '">Yeni gün ve saat seçin</a></p>'
      : '<p>E4N tanışma görüşmeniz planlandı.</p><p><strong>' + time + '</strong><br>Görüşeceğiniz kişi: ' + escapeHtml(booking.host)
        + '</p><p>' + (booking.meetUrl ? '<a href="' + escapeHtml(booking.meetUrl) + '">Google Meet görüşmesine katıl</a>'
          : 'Google Meet linkinizi <a href="' + link + '">görüşme sayfanızda</a> bulacaksınız.') + '</p><p><a href="' + link + '">Saati değiştir veya iptal et</a></p>');
    const result = await mail(sendEmail, booking.email, cancelled ? 'E4N tanışma görüşmeniz iptal edildi' : 'E4N tanışma görüşmeniz', html, files);
    state = result?.success ? 'SENT' : 'FAILED';
  }
  if (!onlyHost) await pool.query('UPDATE intro_bookings SET email_state=$2 WHERE id=$1', [bookingId, state]);
  await Promise.all([whatsapp, removed, toHost]);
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
      SELECT DISTINCT ON (s.starts_at) s.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt" FROM intro_slots s JOIN intro_hosts h ON h.id=s.host_id
      WHERE ${openSlot} ORDER BY s.starts_at,s.id LIMIT 1000`);
    return { firstName: String(visitor.name).trim().split(/\s+/)[0], needsEmail: !emailShape.test(visitor.email ?? ''), closed: closed(visitor), slots,
      booking: booking && { state: booking.state, startsAt: booking.startsAt, endsAt: booking.endsAt, host: booking.host,
        emailSent: booking.email_state === 'SENT', meetUrl: booking.state === 'confirmed' ? booking.meetUrl || null : null } };
  };

  app.get('/api/gorusme/:token', limiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const visitor = await visitorFor(pool, req.params.token);
      await refreshHosts(pool);
      await openFixedHours(pool);
      const booking = await latest(pool, visitor.id);
      if (booking?.state === 'confirmed' && !booking.meetUrl) await createMeet(pool, booking.id);
      return res.json(await publicState(pool, visitor));
    } catch (error) { return answer(res, error); }
  });

  app.post('/api/gorusme/:token/book', limiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const { slotId, email } = req.body ?? {};
      if (!isUuid(slotId)) throw fail(400, 'SLOT_INVALID', 'Bir saat seçin.');
      await visitorFor(pool, req.params.token);
      // Seçilen saatteki kişilerin takvimi onaydan hemen önce yeniden okunur.
      const { rows: hosts } = await pool.query(`SELECT s.host_id FROM intro_slots s JOIN intro_slots chosen USING (starts_at,ends_at)
        WHERE chosen.id=$1 AND s.closed_at IS NULL`, [slotId]);
      if (hosts.length) await refreshHosts(pool, { ids: hosts.map(row => row.host_id), maxAge: 0 });
      const book = () => transaction(pool, async db => {
        const visitor = await visitorFor(db, req.params.token, true);
        if (closed(visitor)) throw fail(409, 'CLOSED', 'Bu başvuru için yeni görüşme seçilemiyor.');
        if (!emailShape.test(visitor.email ?? '')) {
          if (typeof email !== 'string' || email.length > 255 || !emailShape.test(email.trim())) throw fail(400, 'EMAIL_REQUIRED', 'Görüşme linkini gönderebilmemiz için geçerli bir e-posta yazın.');
          visitor.email = email.trim().toLowerCase();
          await db.query('UPDATE public_visitors SET email=$2 WHERE id=$1', [visitor.id, visitor.email]);
        }
        const current = await latest(db, visitor.id);
        if (current?.state === 'completed') throw fail(409, 'CLOSED', 'Görüşmeniz tamamlanmış görünüyor.');
        const { rows: [chosen] } = await db.query('SELECT starts_at FROM intro_slots WHERE id=$1', [slotId]);
        // Aynı saate ikinci basış yeni görüşme açmaz.
        if (current?.state === 'confirmed' && +chosen?.starts_at === +current.startsAt) return { visitor };
        // O saatte boş olanlardan yaklaşan görüşmesi en az olan kişi seçilir.
        const { rows: [slot] } = await db.query(`SELECT s.id,s.starts_at FROM intro_slots s JOIN intro_hosts h ON h.id=s.host_id
          WHERE (s.starts_at,s.ends_at)=(SELECT starts_at,ends_at FROM intro_slots WHERE id=$1) AND ${openSlot}
          ORDER BY (SELECT count(*) FROM intro_bookings b JOIN intro_slots o ON o.id=b.slot_id WHERE o.host_id=h.id AND b.state='confirmed' AND o.starts_at>now()),s.id
          LIMIT 1 FOR UPDATE OF s SKIP LOCKED`, [slotId]);
        if (!slot) throw fail(409, 'SLOT_TAKEN', 'Bu saat az önce doldu. Lütfen başka bir saat seçin.');
        // Yeni seçim eskisinin yerine geçer; eski saat yeniden açılır.
        await db.query("UPDATE intro_bookings SET state='cancelled',updated_at=now() WHERE visitor_id=$1 AND state='confirmed'", [visitor.id]);
        const { rows: [created] } = await db.query('INSERT INTO intro_bookings(slot_id,visitor_id) VALUES ($1,$2) RETURNING id', [slot.id, visitor.id]);
        await db.query("UPDATE public_visitors SET status='BOOKED' WHERE id=$1", [visitor.id]);
        await logEvent(db, visitor.id, current?.state === 'confirmed' ? 'BOOKING_CHANGED' : 'BOOKED', dateLabel.format(slot.starts_at));
        return { visitor, bookingId: created.id, replaced: current?.state === 'confirmed' ? current.id : null };
      });
      // Aynı anda gelen iki istek aynı kişiye denk gelirse ikincisi bir kez daha, boş kalan kişiyle denenir.
      const { visitor, bookingId, replaced } = await book().catch(error => { if (error.code === '23505') return book(); throw error; });
      // Link onay mesajlarına yetişsin diye önce açılır; Google yavaşsa en çok 6 saniye beklenir.
      if (bookingId) await Promise.race([createMeet(pool, bookingId), new Promise(resolve => { setTimeout(resolve, 6000).unref(); })]);
      await Promise.all([bookingId && notify(pool, sendEmail, bookingId), replaced && notify(pool, sendEmail, replaced, { cancelled: true, onlyHost: true })]).catch(() => null);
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
      await notify(pool, sendEmail, booking.id, { cancelled: true }).catch(() => null);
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
      await refreshHosts(pool);
      await openFixedHours(pool);
      const { rows: slots } = await pool.query(`SELECT s.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt",coalesce(b.meet_url,s.meet_url) AS "meetUrl",
          s.host_id AS "hostId",u.name AS host,b.id AS "bookingId",b.state,b.email_state AS "emailState",v.id AS "visitorId",v.name AS "visitorName",v.phone AS "visitorPhone",
          b.id IS NULL AND NOT (${hostReady} AND ${hostFree}) AS hidden
        FROM intro_slots s JOIN intro_hosts h ON h.id=s.host_id JOIN intro_hosts u ON u.id=s.host_id
        LEFT JOIN intro_bookings b ON b.slot_id=s.id AND b.state<>'cancelled' LEFT JOIN public_visitors v ON v.id=b.visitor_id
        WHERE (s.closed_at IS NULL OR b.id IS NOT NULL) AND s.starts_at>now()-interval '30 days' AND (b.id IS NOT NULL OR s.starts_at>now())
        ORDER BY s.starts_at,u.name`);
      return res.json({ slots, hosts: await listHosts(pool) });
    } catch (error) { return answer(res, error); }
  });

  // Günler × saat aralığı kadar randevu saati açar; dolu saatlerle çakışanlar atlanır.
  app.post('/api/admin/intro/slots', authenticateToken, async (req, res) => {
    try {
      const { hostIds, days, from, to, minutes } = req.body ?? {};
      const clock = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value ?? '') ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN;
      const [start, end] = [clock(from), clock(to)];
      const validDays = Array.isArray(days) && days.length > 0 && days.length <= 62
        && days.every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day));
      if (!Array.isArray(hostIds) || !hostIds.length || hostIds.length > 50 || !hostIds.every(isUuid) || !validDays || ![15, 20, 30, 45, 60].includes(minutes) || !(end - start >= minutes)) throw fail(400, 'SLOTS_INVALID', 'Günleri, saat aralığını ve süreyi kontrol edin.');
      const people = [...new Set(hostIds)];
      const { rowCount: known } = await pool.query('SELECT 1 FROM intro_hosts h WHERE id=ANY($1::uuid[]) AND removed_at IS NULL AND ' + hostComplete, [people]);
      if (known !== people.length) throw fail(400, 'HOST_INVALID', 'Görüşmeyi yapacak kişiyi seçin.');
      const starts = [...new Set(days)].flatMap(day => {
        const list = [];
        for (let at = start; at + minutes <= end; at += minutes) if (at >= 13 * 60 || at + minutes <= 12 * 60) list.push(day + ' ' + String(Math.floor(at / 60)).padStart(2, '0') + ':' + String(at % 60).padStart(2, '0'));
        return list;
      });
      const { rowCount: created } = await pool.query(`INSERT INTO intro_slots(host_id,starts_at,ends_at,meet_url,created_by)
        SELECT h.id,at,at+make_interval(mins=>$3),${slotMeet},$4 FROM intro_hosts h,(SELECT value::timestamp AT TIME ZONE 'Europe/Istanbul' AS at FROM unnest($2::text[]) value) times
        WHERE h.id=ANY($1::uuid[]) AND at>now() ON CONFLICT DO NOTHING`, [people, starts, minutes, req.user.id]);
      return res.status(201).json({ created, skipped: starts.length * people.length - created });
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
        await notify(pool, sendEmail, id, { cancelled: true }).catch(() => null);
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
