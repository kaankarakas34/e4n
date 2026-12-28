import { createHash, randomBytes } from 'node:crypto';
import { authorizeUrl, calendarLink, closeMeet, exchangeCode, meetCalendar, oauthReady, openMeet, readBusy, seal, unseal } from './calendar-busy.js';
import { isUuid } from './group-capacity.js';
import { siteUrl, transaction, whatsappNumber } from './crm-store.js';
import { validIntroMeetUrl } from './membership-intro-calendar.js';

const tokenShape = /^[\w-]{32}$/;
const emailShape = /^[^@\s<>"(),;:]+@[^@\s<>"(),;:]+\.[^@\s<>"(),;:]+$/;
const hash = token => createHash('sha256').update(token).digest('hex');
const fail = (status, code, error) => Object.assign(new Error(error), { status, code });
const answer = (res, error) => {
  if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
  if (error.code === '23505') return res.status(409).json({ code: 'HOST_EXISTS', error: 'Bu e-posta zaten ekli.' });
  console.error('Intro host failed', error?.code ?? '');
  return res.status(503).json({ error: 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' });
};

/** Google ile bağlananın Meet linki her görüşmede kendiliğinden açılır; ötekiler kendi linkini yazar. */
export const hostComplete = `h.name<>'' AND (h.provider IS NOT DISTINCT FROM 'google' OR h.meet_url<>'')`;
export const slotMeet = `CASE WHEN h.provider='google' THEN '' ELSE h.meet_url END`;
/** Kişinin saatleri adaya ancak bilgileri yazılmış, takvimi bağlı, çalışır ve son bir günde okunmuşsa gösterilir. */
export const hostReady = `h.removed_at IS NULL AND ${hostComplete} AND h.connected_at IS NOT NULL AND h.broken_at IS NULL AND h.busy_at>now()-interval '24 hours'`;
export const hostFree = `NOT h.busy && tstzrange(s.starts_at,s.ends_at)`;
const literal = busy => '{' + busy.map(([start, end]) => '[' + start.toISOString() + ',' + end.toISOString() + ')').join() + '}';
const span = () => [new Date(), new Date(Date.now() + 61 * 86400000)];

/** Takvimi maxAge'den eski okunmuş kişileri yeniler. Geçici hatada son bilinen dolu saatler geçerli kalır. */
export async function refreshHosts(pool, { ids = null, maxAge = 300 } = {}) {
  const { rows } = await pool.query(`UPDATE intro_hosts h SET checked_at=now() WHERE removed_at IS NULL AND connected_at IS NOT NULL AND broken_at IS NULL
      AND ($1::uuid[] IS NULL OR id=ANY($1)) AND ($2=0 OR checked_at IS NULL OR checked_at<now()-make_interval(secs=>$2))
    RETURNING id,provider,calendar_secret`, [ids, maxAge]);
  await Promise.all(rows.map(async host => {
    try {
      const old = unseal(host.calendar_secret), result = await readBusy(host.provider, old, ...span());
      await pool.query('UPDATE intro_hosts SET busy=$3::tstzmultirange,busy_at=now(),calendar_secret=$4 WHERE id=$1 AND calendar_secret=$2',
        [host.id, host.calendar_secret, literal(result.busy), result.secret === old ? host.calendar_secret : seal(result.secret)]);
    } catch (error) {
      console.error('Host calendar unread', error?.code ?? '');
      if (error?.revoked) await pool.query('UPDATE intro_hosts SET broken_at=now() WHERE id=$1 AND calendar_secret=$2', [host.id, host.calendar_secret]);
    }
  }));
}

const syncSlots = (db, id) => db.query(`UPDATE intro_slots s SET meet_url=${slotMeet} FROM intro_hosts h WHERE h.id=$1 AND s.host_id=h.id AND s.starts_at>now()
  AND NOT EXISTS(SELECT 1 FROM intro_bookings b WHERE b.slot_id=s.id AND b.state<>'cancelled')`, [id]);

const meetSql = `SELECT b.id,b.state,b.meet_url,v.name,s.starts_at,s.ends_at,h.id AS host_id,h.calendar_secret,h.meet_calendar
  FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id JOIN intro_hosts h ON h.id=s.host_id JOIN public_visitors v ON v.id=b.visitor_id
  WHERE b.id=$1 AND h.provider='google' AND h.calendar_secret IS NOT NULL`;
/** Planlanan görüşmeye özel Meet linkini açar. Google yanıt vermezse görüşme durur, link sonraki açılışta yeniden denenir. */
export async function createMeet(pool, bookingId) {
  try {
    const { rows: [item] } = await pool.query(meetSql + " AND b.state='confirmed' AND b.meet_url IS NULL AND s.meet_url='' AND s.ends_at>now()", [bookingId]);
    if (!item) return;
    const { calendar, url } = await openMeet(unseal(item.calendar_secret), { calendar: item.meet_calendar, id: item.id,
      title: 'E4N tanışma görüşmesi: ' + item.name, start: item.starts_at, end: item.ends_at });
    if (!validIntroMeetUrl(url)) throw Object.assign(new Error('MEET_URL'), { code: 'MEET_URL' });
    if (calendar !== item.meet_calendar) await pool.query('UPDATE intro_hosts SET meet_calendar=$2 WHERE id=$1', [item.host_id, calendar]);
    await pool.query('UPDATE intro_bookings SET meet_url=$2 WHERE id=$1', [bookingId, url]);
    // Link açılırken görüşme iptal edildiyse etkinlik takvimde kalmaz.
    const { rows: [now] } = await pool.query('SELECT state FROM intro_bookings WHERE id=$1', [bookingId]);
    if (now?.state === 'cancelled') await removeMeet(pool, bookingId);
  } catch (error) { console.error('Meet link failed', error?.code ?? ''); }
}
export async function removeMeet(pool, bookingId) {
  try {
    const { rows: [item] } = await pool.query(meetSql + " AND b.meet_url IS NOT NULL AND h.meet_calendar IS NOT NULL", [bookingId]);
    if (item) await closeMeet(unseal(item.calendar_secret), { calendar: item.meet_calendar, id: item.id });
  } catch (error) { console.error('Meet event not removed', error?.code ?? ''); }
}

export async function listHosts(pool) {
  const { rows } = await pool.query(`SELECT h.id,h.name,h.email,h.phone,h.meet_url AS "meetUrl",h.provider,h.busy_at AS "readAt",
      CASE WHEN h.connected_at IS NULL OR NOT (${hostComplete}) THEN 'INVITED' WHEN h.broken_at IS NOT NULL OR h.busy_at<now()-interval '24 hours' THEN 'BROKEN' ELSE 'CONNECTED' END AS state
    FROM intro_hosts h WHERE h.removed_at IS NULL ORDER BY coalesce(nullif(h.name,''),h.email),h.id`);
  return rows;
}

export function installIntroHosts(app, { pool, authenticateToken, limiter }) {
  const emailOf = body => {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 255 || !emailShape.test(email)) throw fail(400, 'EMAIL_INVALID', 'Geçerli bir e-posta yazın.');
    return email;
  };
  const details = (body, provider) => {
    const clean = value => typeof value === 'string' ? value.trim() : '';
    const host = { name: clean(body?.name), phone: clean(body?.phone), meetUrl: clean(body?.meetUrl) };
    if (!host.name || host.name.length > 120 || /[\r\n]/.test(host.name)) throw fail(400, 'NAME_INVALID', 'Ad soyad yazın.');
    if (host.phone && !whatsappNumber(host.phone)) throw fail(400, 'PHONE_INVALID', 'WhatsApp numarasını 05xx xxx xx xx biçiminde yazın.');
    if (provider === 'google') host.meetUrl = '';
    else if ((provider || host.meetUrl) && !validIntroMeetUrl(host.meetUrl)) throw fail(400, 'MEET_INVALID', 'Google Meet linkini https://meet.google.com/abc-defg-hij biçiminde girin.');
    return host;
  };
  /** Mail gönderilmez; yönetici bağlantıyı kendisi iletir. Yeni bağlantı eskisini geçersiz kılar. */
  async function invite(id) {
    const token = randomBytes(24).toString('base64url');
    const { rowCount } = await pool.query("UPDATE intro_hosts SET invite_hash=$2,invite_expires_at=now()+interval '14 days' WHERE id=$1 AND removed_at IS NULL", [id, hash(token)]);
    if (!rowCount) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
    return siteUrl() + '/takvim-bagla/' + token;
  }
  const admin = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (req.params.id !== undefined && !isUuid(req.params.id)) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
      return res.json(await run(req));
    } catch (error) { return answer(res, error); }
  };

  app.post('/api/admin/intro/hosts', authenticateToken, admin(async req => {
    // Yalnız mail istenir; ad, WhatsApp ve Meet linkini kişi takvimini bağlarken kendisi yazar.
    const { rows: [{ id }] } = await pool.query("INSERT INTO intro_hosts(name,email,meet_url,created_by) VALUES ('',$1,'',$2) RETURNING id", [emailOf(req.body), req.user.id]);
    return { id, url: await invite(id) };
  }));
  app.put('/api/admin/intro/hosts/:id', authenticateToken, admin(async req => {
    const email = emailOf(req.body);
    await transaction(pool, async db => {
      const { rows: [old] } = await db.query('SELECT name,email,provider FROM intro_hosts WHERE id=$1 AND removed_at IS NULL FOR UPDATE', [req.params.id]);
      if (!old) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
      // Kişi bilgilerini henüz yazmadıysa yalnız mail düzeltilir.
      const host = !old.name && !req.body?.name && !req.body?.phone && !req.body?.meetUrl ? { name: '', phone: '', meetUrl: '' } : details(req.body, old.provider);
      // Mail değişirse eski adrese gitmiş bağlantı geçersiz olur.
      await db.query(`UPDATE intro_hosts SET name=$2,email=$3,phone=$4,meet_url=$5,invite_hash=CASE WHEN $6 THEN NULL ELSE invite_hash END WHERE id=$1`,
        [req.params.id, host.name, email, host.phone, host.meetUrl, old.email !== email]);
      await syncSlots(db, req.params.id);
    });
    return { success: true };
  }));
  app.post('/api/admin/intro/hosts/:id/invite', authenticateToken, admin(async req => ({ url: await invite(req.params.id) })));
  app.delete('/api/admin/intro/hosts/:id', authenticateToken, admin(async req => {
    await transaction(pool, async db => {
      await db.query('SELECT 1 FROM intro_slots WHERE host_id=$1 AND starts_at>now() FOR UPDATE', [req.params.id]);
      const { rowCount: booked } = await db.query(`SELECT 1 FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id
        WHERE s.host_id=$1 AND b.state='confirmed' AND s.ends_at>now()`, [req.params.id]);
      if (booked) throw fail(409, 'HOST_BOOKED', 'Bu kişinin planlanmış görüşmesi var. Önce görüşmeyi iptal edin.');
      const { rowCount } = await db.query(`UPDATE intro_hosts SET removed_at=now(),invite_hash=NULL,provider=NULL,calendar_secret=NULL,connected_at=NULL,busy='{}'
        WHERE id=$1 AND removed_at IS NULL`, [req.params.id]);
      if (!rowCount) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
      await db.query('UPDATE intro_slots SET closed_at=now() WHERE host_id=$1 AND closed_at IS NULL AND starts_at>now()', [req.params.id]);
    });
    return { success: true };
  }));

  // Kişinin kendisine iletilen bağlantıyla açtığı sayfa; oturum gerekmez.
  const invited = async token => {
    const { rows: [host] } = tokenShape.test(token ?? '') ? await pool.query(`SELECT id,name,email,phone,meet_url,meet_calendar,provider,broken_at FROM intro_hosts
      WHERE invite_hash=$1 AND invite_expires_at>now() AND removed_at IS NULL`, [hash(token)]) : { rows: [] };
    if (!host) throw fail(404, 'NOT_FOUND', 'Bu bağlantı geçerli değil veya süresi dolmuş. E4N ekibinden yeni bağlantı isteyin.');
    return host;
  };
  const page = host => ({ name: host.name, phone: host.phone, meetUrl: host.meet_url, provider: host.broken_at ? null : host.provider, google: oauthReady('google'), outlook: oauthReady('outlook') });
  async function connect(host, provider, secret) {
    const result = await readBusy(provider, secret, ...span());
    const calendar = provider === 'google' ? await meetCalendar(result.secret, host.meet_calendar) : null;
    await pool.query(`UPDATE intro_hosts SET provider=$2,calendar_secret=$3,connected_at=now(),broken_at=NULL,busy=$4::tstzmultirange,busy_at=now(),checked_at=now(),meet_calendar=coalesce($5,meet_calendar)
      WHERE id=$1 AND removed_at IS NULL`, [host.id, provider, seal(result.secret), literal(result.busy), calendar]);
    await syncSlots(pool, host.id);
  }
  const open = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return await run(req, res); } catch (error) { return answer(res, error); }
  };

  app.get('/api/takvim-bagla/:token', limiter, open(async (req, res) => res.json(page(await invited(req.params.token)))));
  app.post('/api/takvim-bagla/:token/details', limiter, open(async (req, res) => {
    const host = await invited(req.params.token), own = details(req.body, host.provider);
    if (!own.phone) throw fail(400, 'PHONE_INVALID', 'WhatsApp numaranızı yazın.');
    // Kişi önce takvimini bağlar, sonra bilgilerini yazar. İkisi de tamamsa bilgileri yönetici düzeltir; açılmış saatler Meet linkini taşır.
    const { rowCount } = await pool.query('UPDATE intro_hosts h SET name=$2,phone=$3,meet_url=$4 WHERE id=$1 AND removed_at IS NULL AND (connected_at IS NULL OR NOT (' + hostComplete + '))',
      [host.id, own.name, own.phone, own.meetUrl]);
    if (!rowCount) throw fail(409, 'ALREADY_CONNECTED', 'Takviminiz bağlı. Bilgi değişikliği için E4N ekibine yazın.');
    await syncSlots(pool, host.id);
    return res.json(page(await invited(req.params.token)));
  }));
  app.post('/api/takvim-bagla/:token/link', limiter, open(async (req, res) => {
    const host = await invited(req.params.token), link = calendarLink(req.body?.url);
    if (!link) throw fail(400, 'LINK_INVALID', 'Google, Outlook, iCloud, Yahoo veya Zoho takviminizin gizli iCal (.ics) adresini yapıştırın.');
    try { await connect(host, 'link', link); } catch (error) {
      if (!error.code?.startsWith?.('LINK_') && error.name !== 'TimeoutError') throw error;
      throw fail(400, 'LINK_UNREADABLE', 'Bu adresten takvim okunamadı. iCal (.ics) adresini kopyaladığınızdan emin olun.');
    }
    return res.json(page(await invited(req.params.token)));
  }));
  app.post('/api/takvim-bagla/:token/disconnect', limiter, open(async (req, res) => {
    const host = await invited(req.params.token);
    await pool.query("UPDATE intro_hosts SET provider=NULL,calendar_secret=NULL,connected_at=NULL,broken_at=NULL,busy='{}',busy_at=NULL WHERE id=$1", [host.id]);
    return res.json(page(await invited(req.params.token)));
  }));

  // Google ve Outlook: çerezdeki değer dönüşteki state ile eşleşmezse bağlantı kurulmaz.
  const cookie = 'e4n_takvim', callback = name => siteUrl() + '/api/takvim-donus/' + name;
  const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax', secure: siteUrl().startsWith('https:'), path: '/api/takvim-donus' });
  app.get('/api/takvim-bagla/:token/:provider', limiter, open(async (req, res) => {
    const { token, provider } = req.params, host = await invited(token);
    if (!oauthReady(provider)) throw fail(404, 'NOT_CONFIGURED', 'Bu takvim bağlantısı henüz açık değil.');
    const state = randomBytes(18).toString('base64url');
    res.cookie(cookie, state + '.' + token, { ...cookieOptions(), maxAge: 10 * 60000 });
    return res.redirect(authorizeUrl(provider, { redirect: callback(provider), state, email: host.email }));
  }));
  app.get('/api/takvim-donus/:provider', limiter, open(async (req, res) => {
    const { provider } = req.params, { code, state } = req.query;
    const [expected, token] = (new RegExp('(?:^|;\\s*)' + cookie + '=([\\w-]+\\.[\\w-]+)').exec(req.headers.cookie ?? '')?.[1] ?? '').split('.');
    res.clearCookie(cookie, cookieOptions());
    if (!expected || state !== expected || !oauthReady(provider)) throw fail(400, 'STATE_INVALID', 'Bağlantı tamamlanamadı. Size gönderilen bağlantıyı yeniden açın.');
    const host = await invited(token);
    let result = 'tamam';
    try {
      if (typeof code !== 'string') throw new Error('denied');
      await connect(host, provider, await exchangeCode(provider, code, callback(provider)));
    } catch (error) {
      console.error('Calendar connect failed', error?.code ?? '');
      result = error?.code === 'SCOPE_MISSING' ? 'izin' : 'olmadi';
    }
    return res.redirect(siteUrl() + '/takvim-bagla/' + token + '?sonuc=' + result);
  }));
}
