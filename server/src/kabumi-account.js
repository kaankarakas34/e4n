import { createHmac, randomBytes } from 'node:crypto';
import { isUuid } from './group-capacity.js';

// Grup başkanı veya sorumlusu, E4N profilinden Kabumi hesabı açıp takvimini bağlar.
// Bağlantıyı Kabumi'nin bildiği webhook sırrıyla imzalarız; Kabumi bu bağlantıyla gelen kişiyi
// yönetici onayı beklemeden E4N şirketine üye yapar. Görüşmeler takvim bağlanınca atanır.
const company = 'e4n';
const lifetimeMs = 10 * 60_000;
const kabumiBase = () => (process.env.KABUMI_URL || 'https://kabumi.co').replace(/\/$/, '');

export const kabumiAccountEnabled = () => Boolean(process.env.KABUMI_WEBHOOK_SECRET);

const sign = (secret, purpose, body) => createHmac('sha256', secret).update(`${purpose}:`).update(body).digest('hex');

export function signedLink(secret, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(secret, 'baglan', body)}`;
}

export function linkUrl(secret, user, now = Date.now(), base = kabumiBase()) {
  const token = signedLink(secret, {
    v: 1, company, uid: user.id, email: user.email, name: user.name ?? '',
    exp: now + lifetimeMs, nonce: randomBytes(16).toString('hex'),
  });
  return `${base}/api/baglanti/baslat?t=${token}`;
}

export const statusBody = (secret, uid, now = Date.now()) =>
  ({ company, uid, ts: now, sig: sign(secret, 'durum', `${company}.${uid}.${now}`) });

// Başkan, ilk görüşme sorumlusu (başkan unvanları) veya admin.
const eligibleUser = `SELECT u.id,u.name,u.email FROM users u
  WHERE u.id=$1 AND u.account_status='ACTIVE' AND (u.role IN ('ADMIN','PRESIDENT') OR u.group_title='PRESIDENT' OR EXISTS (
    SELECT 1 FROM group_members gm JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
    WHERE gm.user_id=u.id AND gm.status='ACTIVE'
      AND (gm.role='PRESIDENT' OR u.group_title IN ('MEMBERSHIP_PRESIDENT','VISITOR_PRESIDENT','ONE_TO_ONE_COORD'))))`;

export function installKabumiAccount(app, { pool, authenticateToken, fetchImpl = fetch }) {
  const load = async (req, res, strict = false) => {
    res.set('Cache-Control', 'private, no-store');
    if (!isUuid(req.user.id)) { res.sendStatus(401); return null; }
    if (!kabumiAccountEnabled()) { strict ? res.sendStatus(404) : res.json({ enabled: false }); return null; }
    const { rows: [user] } = await pool.query(eligibleUser, [req.user.id]);
    if (!user) { strict ? res.sendStatus(403) : res.json({ enabled: true, eligible: false }); return null; }
    return user;
  };

  app.get('/api/me/kabumi', authenticateToken, async (req, res) => {
    try {
      const user = await load(req, res);
      if (!user) return;
      let status = 'unknown';
      try {
        const answer = await fetchImpl(`${kabumiBase()}/api/baglanti/durum`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(statusBody(process.env.KABUMI_WEBHOOK_SECRET, user.id)),
          signal: AbortSignal.timeout(5000),
        });
        if (answer.ok) {
          const state = await answer.json();
          status = state.calendar ? 'calendar' : state.linked ? 'account' : 'none';
        }
      } catch { /* Kabumi'ye ulaşılamadı: durum bilinmiyor, kullanıcı yenileyebilir. */ }
      res.json({ enabled: true, eligible: true, status, kabumiUrl: `${kabumiBase()}/panel` });
    } catch {
      res.sendStatus(503);
    }
  });

  app.post('/api/me/kabumi/link', authenticateToken, async (req, res) => {
    try {
      const user = await load(req, res, true);
      if (!user) return;
      res.json({ url: linkUrl(process.env.KABUMI_WEBHOOK_SECRET, user) });
    } catch {
      res.sendStatus(503);
    }
  });
}
