import { createHash, randomBytes } from 'node:crypto';
import { authorizeUrl, calendarLink, exchangeCode, oauthReady, readBusy, seal, unseal } from './calendar-busy.js';
import { isUuid } from './group-capacity.js';
import { siteUrl, transaction, whatsappNumber } from './crm-store.js';
import { validIntroMeetUrl } from './membership-intro-calendar.js';

const tokenShape = /^[\w-]{32}$/;
const emailShape = /^[^@\s<>"(),;:]+@[^@\s<>"(),;:]+\.[^@\s<>"(),;:]+$/;
const hash = token => createHash('sha256').update(token).digest('hex');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const fail = (status, code, error) => Object.assign(new Error(error), { status, code });
const answer = (res, error) => {
  if (error.status) return res.status(error.status).json({ code: error.code, error: error.message });
  if (error.code === '23505') return res.status(409).json({ code: 'HOST_EXISTS', error: 'Bu e-posta zaten ekli.' });
  console.error('Intro host failed', error?.code ?? '');
  return res.status(503).json({ error: 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' });
};

/** Kişinin saatleri adaya ancak takvimi bağlı, çalışır ve son bir günde okunmuşsa gösterilir. */
export const hostReady = `h.removed_at IS NULL AND h.connected_at IS NOT NULL AND h.broken_at IS NULL AND h.busy_at>now()-interval '24 hours'`;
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

export async function listHosts(pool) {
  const { rows } = await pool.query(`SELECT h.id,h.name,h.email,h.phone,h.meet_url AS "meetUrl",h.provider,h.busy_at AS "readAt",
      CASE WHEN h.connected_at IS NULL THEN 'INVITED' WHEN h.broken_at IS NOT NULL OR h.busy_at<now()-interval '24 hours' THEN 'BROKEN' ELSE 'CONNECTED' END AS state,
      h.invite_state AS "inviteState" FROM intro_hosts h WHERE h.removed_at IS NULL ORDER BY coalesce(nullif(h.name,''),h.email),h.id`);
  return rows;
}

export function installIntroHosts(app, { pool, authenticateToken, sendEmail, limiter }) {
  const emailOf = body => {
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 255 || !emailShape.test(email)) throw fail(400, 'EMAIL_INVALID', 'Geçerli bir e-posta yazın.');
    return email;
  };
  const details = body => {
    const clean = value => typeof value === 'string' ? value.trim() : '';
    const host = { name: clean(body?.name), phone: clean(body?.phone), meetUrl: clean(body?.meetUrl) };
    if (!host.name || host.name.length > 120 || /[\r\n]/.test(host.name)) throw fail(400, 'NAME_INVALID', 'Ad soyad yazın.');
    if (host.phone && !whatsappNumber(host.phone)) throw fail(400, 'PHONE_INVALID', 'WhatsApp numarasını 05xx xxx xx xx biçiminde yazın.');
    if (!validIntroMeetUrl(host.meetUrl)) throw fail(400, 'MEET_INVALID', 'Google Meet linkini https://meet.google.com/abc-defg-hij biçiminde girin.');
    return host;
  };
  async function invite(id) {
    const token = randomBytes(24).toString('base64url');
    const { rows: [host] } = await pool.query(`UPDATE intro_hosts SET invite_hash=$2,invite_expires_at=now()+interval '14 days',invite_state='PENDING'
      WHERE id=$1 AND removed_at IS NULL RETURNING name,email`, [id, hash(token)]);
    if (!host) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
    const result = await sendEmail(host.email, 'E4N görüşmeleri için takviminizi bağlayın', '<p>Merhaba' + (host.name && ' ' + escapeHtml(host.name)) + ',</p>'
      + '<p>E4N tanışma görüşmelerini yapacak kişiler arasına eklendiniz. Takviminizi bağladığınızda dolu olduğunuz saatlere görüşme verilmez.</p>'
      + '<p><a href="' + siteUrl() + '/takvim-bagla/' + token + '">Takvimimi bağla</a></p>'
      + '<p>Yalnız dolu ve boş saatleriniz kullanılır; etkinliklerinizin adı ve içeriği saklanmaz. Bağlantı 14 gün geçerlidir ve size özeldir, başkasına iletmeyin.</p>').catch(() => null);
    const state = result?.success ? 'SENT' : 'FAILED';
    await pool.query('UPDATE intro_hosts SET invite_state=$2 WHERE id=$1', [id, state]);
    return state;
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
    return { id, inviteState: await invite(id) };
  }));
  app.put('/api/admin/intro/hosts/:id', authenticateToken, admin(async req => {
    const email = emailOf(req.body);
    await transaction(pool, async db => {
      const { rows: [old] } = await db.query('SELECT email,meet_url FROM intro_hosts WHERE id=$1 AND removed_at IS NULL FOR UPDATE', [req.params.id]);
      if (!old) throw fail(404, 'NOT_FOUND', 'Kişi bulunamadı.');
      // Kişi bilgilerini henüz yazmadıysa yalnız mail düzeltilir.
      const host = !old.meet_url && !req.body?.name && !req.body?.phone && !req.body?.meetUrl ? { name: '', phone: '', meetUrl: '' } : details(req.body);
      // Mail değişirse eski adrese gitmiş bağlantı geçersiz olur.
      await db.query(`UPDATE intro_hosts SET name=$2,email=$3,phone=$4,meet_url=$5,invite_hash=CASE WHEN $6 THEN NULL ELSE invite_hash END WHERE id=$1`,
        [req.params.id, host.name, email, host.phone, host.meetUrl, old.email !== email]);
      await db.query(`UPDATE intro_slots s SET meet_url=$2 WHERE host_id=$1 AND starts_at>now()
        AND NOT EXISTS(SELECT 1 FROM intro_bookings b WHERE b.slot_id=s.id AND b.state<>'cancelled')`, [req.params.id, host.meetUrl]);
    });
    return { success: true };
  }));
  app.post('/api/admin/intro/hosts/:id/invite', authenticateToken, admin(async req => ({ inviteState: await invite(req.params.id) })));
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

  // Kişinin maildeki bağlantıyla açtığı sayfa; oturum gerekmez.
  const invited = async token => {
    const { rows: [host] } = tokenShape.test(token ?? '') ? await pool.query(`SELECT id,name,email,phone,meet_url,provider,broken_at FROM intro_hosts
      WHERE invite_hash=$1 AND invite_expires_at>now() AND removed_at IS NULL`, [hash(token)]) : { rows: [] };
    if (!host) throw fail(404, 'NOT_FOUND', 'Bu bağlantı geçerli değil veya süresi dolmuş. E4N ekibinden yeni bağlantı isteyin.');
    return host;
  };
  const ready = host => { if (!host.meet_url) throw fail(409, 'DETAILS_MISSING', 'Önce bilgilerinizi kaydedin.'); };
  const page = host => ({ name: host.name, phone: host.phone, meetUrl: host.meet_url, provider: host.broken_at ? null : host.provider, google: oauthReady('google'), outlook: oauthReady('outlook') });
  async function connect(host, provider, secret) {
    const result = await readBusy(provider, secret, ...span());
    await pool.query(`UPDATE intro_hosts SET provider=$2,calendar_secret=$3,connected_at=now(),broken_at=NULL,busy=$4::tstzmultirange,busy_at=now(),checked_at=now()
      WHERE id=$1 AND removed_at IS NULL`, [host.id, provider, seal(result.secret), literal(result.busy)]);
  }
  const open = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try { return await run(req, res); } catch (error) { return answer(res, error); }
  };

  app.get('/api/takvim-bagla/:token', limiter, open(async (req, res) => res.json(page(await invited(req.params.token)))));
  app.post('/api/takvim-bagla/:token/details', limiter, open(async (req, res) => {
    const host = await invited(req.params.token), own = details(req.body);
    if (!own.phone) throw fail(400, 'PHONE_INVALID', 'WhatsApp numaranızı yazın.');
    // Takvim bağlandıktan sonra bilgileri yönetici düzeltir; açılmış saatler Meet linkini taşır.
    const { rowCount } = await pool.query('UPDATE intro_hosts SET name=$2,phone=$3,meet_url=$4 WHERE id=$1 AND removed_at IS NULL AND connected_at IS NULL',
      [host.id, own.name, own.phone, own.meetUrl]);
    if (!rowCount) throw fail(409, 'ALREADY_CONNECTED', 'Takviminiz bağlı. Bilgi değişikliği için E4N ekibine yazın.');
    return res.json(page(await invited(req.params.token)));
  }));
  app.post('/api/takvim-bagla/:token/link', limiter, open(async (req, res) => {
    const host = await invited(req.params.token), link = calendarLink(req.body?.url);
    ready(host);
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
    ready(host);
    if (!oauthReady(provider)) throw fail(404, 'NOT_CONFIGURED', 'Bu takvim bağlantısı henüz açık değil.');
    const state = randomBytes(18).toString('base64url');
    res.cookie(cookie, state + '.' + token, { ...cookieOptions(), maxAge: 10 * 60000 });
    return res.redirect(authorizeUrl(provider, { redirect: callback(provider), state, email: host.email }));
  }));
  app.get('/api/takvim-donus/:provider', limiter, open(async (req, res) => {
    const { provider } = req.params, { code, state } = req.query;
    const [expected, token] = (new RegExp('(?:^|;\\s*)' + cookie + '=([\\w-]+\\.[\\w-]+)').exec(req.headers.cookie ?? '')?.[1] ?? '').split('.');
    res.clearCookie(cookie, cookieOptions());
    if (!expected || state !== expected || !oauthReady(provider)) throw fail(400, 'STATE_INVALID', 'Bağlantı tamamlanamadı. Maildeki bağlantıyı yeniden açın.');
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
