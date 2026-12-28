import { isUuid } from './group-capacity.js';
import { bookingToken, logEvent, siteUrl, transaction } from './crm-store.js';
import { deliver, kapsoConnected, kapsoReady, sendWelcome } from './kapso.js';
import { remindersReady } from './crm-reminders.js';
import { readSeats } from './crm-seats.js';
import { metaReady, processLead } from './meta-leads.js';
import { leadArea } from './service-area.js';
import { importLeads, validImport } from './crm-import.js';
import { hasOpenSlot } from './intro-bookings.js';

const rejection = { REJECTED: ['permanent', 'not_qualified'] };
const welcomeErrors = {
  NOT_FOUND: 'Aday bulunamadı.', OUT_OF_AREA: 'Aday hizmet alanında görünmüyor. Önce hizmet alanına alın.',
  CLOSED: 'Kapanmış adaya mesaj gönderilmez.', NOT_CONFIGURED: 'Kapso bağlantısı henüz tanımlı değil.',
  NO_SLOTS: 'Seçilebilecek boş saat yok. Önce Görüşme takvimi bölümünden saat açın.',
  NO_PHONE: 'Telefon numarası WhatsApp için geçerli değil.', ALREADY_SENT: 'Bu adaya mesaj gönderimi sürüyor.',
};

export function installCrmAdmin(app, { pool, authenticateToken }) {
  const run = handler => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (req.params.id !== undefined && !isUuid(req.params.id)) return res.status(400).json({ error: 'Aday bulunamadı.' });
    try { return await handler(req, res); }
    catch (error) {
      console.error('CRM request failed', error?.code ?? '');
      return res.status(503).json({ error: 'İşlem tamamlanamadı. Lütfen tekrar deneyin.' });
    }
  };

  app.get('/api/admin/crm/leads', authenticateToken, run(async (req, res) => {
    const { rows } = await pool.query(`SELECT v.*,i.name AS inviter_name,o.name AS owner_name,b.id AS booking_id,b.state AS booking_state,b.starts_at AS booking_at,b.ends_at AS booking_ends_at,b.meet_url AS booking_meet_url,
        m.body AS last_reply,m.created_at AS last_reply_at,
        m.created_at IS NOT NULL AND m.created_at>coalesce(v.handled_at,'-infinity') AND NOT EXISTS(SELECT 1 FROM crm_messages sent
          WHERE sent.visitor_id=v.id AND sent.kind='TEXT' AND sent.state<>'FAILED' AND sent.id>m.id) AS needs_reply
      FROM public_visitors v LEFT JOIN users i ON i.id=v.inviter_id LEFT JOIN users o ON o.id=v.owner_id
      LEFT JOIN LATERAL (SELECT id,body,created_at FROM crm_messages WHERE visitor_id=v.id AND direction='IN' ORDER BY id DESC LIMIT 1) m ON true
      LEFT JOIN LATERAL (SELECT b.id,b.state,s.starts_at,s.ends_at,nullif(coalesce(b.meet_url,s.meet_url),'') AS meet_url FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id
        WHERE b.visitor_id=v.id AND b.state<>'cancelled' ORDER BY b.created_at DESC LIMIT 1) b ON true
      ORDER BY v.created_at DESC`);
    const { rows: [missing] } = await pool.query('SELECT count(*)::int AS count,max(last_error) AS error FROM meta_lead_events WHERE processed_at IS NULL');
    const { rows: owners } = await pool.query("SELECT id,name FROM users WHERE role='ADMIN' AND account_status='ACTIVE' ORDER BY name");
    const { names, seatsFor } = await readSeats(pool);
    const summaries = new Map();
    const seats = profession => {
      if (!summaries.has(profession)) {
        const groups = seatsFor(profession);
        summaries.set(profession, groups && { open: groups.filter(group => group.state === 'OPEN').length, total: groups.length });
      }
      return summaries.get(profession);
    };
    return res.json({ kapso: kapsoReady(), reminders: remindersReady(), meta: metaReady(), missingMeta: missing, me: req.user.id, owners, professions: names,
      leads: rows.map(({ booking_token: token, ...lead }) => ({ ...lead, ...leadArea(lead),
        // Yazan veya görüşme alan eski aday yeniden ilgilenilecek adaydır.
        legacy: lead.legacy && !lead.last_reply_at && !lead.booking_id, seats: seats(lead.profession), booking_url: token ? siteUrl() + '/gorusme/' + token : null })) });
  }));

  app.get('/api/admin/crm/leads/:id/events', authenticateToken, run(async (req, res) => {
    const { rows } = await pool.query(`SELECT e.id::text,e.kind,e.detail,e.created_at AS "createdAt",u.name AS actor
      FROM crm_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.visitor_id=$1 ORDER BY e.id DESC LIMIT 200`, [req.params.id]);
    return res.json(rows);
  }));

  app.get('/api/admin/crm/leads/:id/seats', authenticateToken, run(async (req, res) => {
    const { rows: [lead] } = await pool.query('SELECT profession FROM public_visitors WHERE id=$1', [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Aday bulunamadı.' });
    return res.json({ groups: (await readSeats(pool)).seatsFor(lead.profession) });
  }));

  app.put('/api/admin/crm/leads/:id/profession', authenticateToken, run(async (req, res) => {
    const profession = typeof req.body?.profession === 'string' ? req.body.profession.trim() : '';
    if (!profession || profession.length > 255) return res.status(400).json({ error: 'Meslek yazın.' });
    const { rows: [old] } = await pool.query(`UPDATE public_visitors v SET profession=$2 FROM (SELECT id,profession FROM public_visitors WHERE id=$1 FOR UPDATE) old
      WHERE v.id=old.id RETURNING old.profession`, [req.params.id, profession]);
    if (!old) return res.status(404).json({ error: 'Aday bulunamadı.' });
    if (old.profession !== profession) await logEvent(pool, req.params.id, 'PROFESSION', (old.profession || 'Boş') + ' → ' + profession, req.user.id);
    return res.json({ success: true });
  }));

  app.put('/api/admin/crm/leads/:id/owner', authenticateToken, run(async (req, res) => {
    const ownerId = req.body?.ownerId ?? null;
    if (ownerId !== null && !isUuid(ownerId)) return res.status(400).json({ error: 'Sorumlu kişiyi seçin.' });
    const { rows: [owner] } = ownerId ? await pool.query("SELECT name FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [ownerId]) : { rows: [{ name: 'Kimse' }] };
    if (!owner) return res.status(400).json({ error: 'Sorumlu yalnız aktif bir yönetici olabilir.' });
    const { rowCount } = await pool.query('UPDATE public_visitors SET owner_id=$2 WHERE id=$1', [req.params.id, ownerId]);
    if (!rowCount) return res.status(404).json({ error: 'Aday bulunamadı.' });
    await logEvent(pool, req.params.id, 'OWNER', owner.name, req.user.id);
    return res.json({ success: true });
  }));

  app.post('/api/admin/crm/import', authenticateToken, run(async (req, res) => {
    if (!validImport(req.body)) return res.status(400).json({ error: 'Dosyadaki kayıtlar okunamadı.' });
    return res.json(await importLeads(pool, { source: req.body.source, rows: req.body.rows, actorId: req.user.id }));
  }));

  app.post('/api/admin/crm/leads/:id/activate', authenticateToken, run(async (req, res) => {
    const { rowCount } = await pool.query('UPDATE public_visitors SET legacy=false WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Aday bulunamadı.' });
    await logEvent(pool, req.params.id, 'ACTIVATED', '', req.user.id);
    return res.json({ success: true });
  }));

  // "İlgilendim": aday, yeni bir şey olana kadar Bugün listesinden çıkar.
  app.post('/api/admin/crm/leads/:id/handled', authenticateToken, run(async (req, res) => {
    const { rowCount } = await pool.query('UPDATE public_visitors SET handled_at=now() WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Aday bulunamadı.' });
    await logEvent(pool, req.params.id, 'HANDLED', '', req.user.id);
    return res.json({ success: true });
  }));

  // WhatsApp serbest metne yalnız adayın son mesajından sonraki 24 saatte izin verir.
  const windowSql = "SELECT max(created_at)+interval '24 hours' AS until FROM crm_messages WHERE visitor_id=$1 AND direction='IN'";
  app.get('/api/admin/crm/leads/:id/messages', authenticateToken, run(async (req, res) => {
    const { rows } = await pool.query(`SELECT * FROM (SELECT m.id::text,m.id AS position,m.direction,m.kind,m.body,m.state,m.error,m.created_at AS "createdAt",u.name AS actor
      FROM crm_messages m LEFT JOIN users u ON u.id=m.actor_id WHERE m.visitor_id=$1 ORDER BY m.id DESC LIMIT 200) recent ORDER BY position`, [req.params.id]);
    const { rows: [open] } = await pool.query(windowSql, [req.params.id]);
    return res.json({ messages: rows.map(({ position: _position, ...message }) => message), replyUntil: open.until });
  }));

  app.post('/api/admin/crm/leads/:id/messages', authenticateToken, run(async (req, res) => {
    const { requestId } = req.body ?? {};
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 4096 || !isUuid(requestId)) return res.status(400).json({ error: 'Mesaj boş olamaz ve 4096 karakteri geçemez.' });
    if (!kapsoConnected()) return res.status(409).json({ error: welcomeErrors.NOT_CONFIGURED });
    const { rows: [lead] } = await pool.query('SELECT * FROM public_visitors WHERE id=$1', [req.params.id]);
    if (!lead) return res.status(404).json({ error: 'Aday bulunamadı.' });
    const { rows: [open] } = await pool.query(windowSql, [lead.id]);
    if (!open.until || open.until <= new Date()) return res.status(409).json({ code: 'WINDOW_CLOSED', error: 'WhatsApp, adayın son mesajından 24 saat sonra serbest mesaja izin vermiyor.' });
    const result = await deliver(pool, lead, { kind: 'TEXT', body: text, actorId: req.user.id, requestId, message: () => ({ type: 'text', text: { body: text } }) });
    return res.json(result);
  }));

  app.post('/api/admin/crm/leads/:id/notes', authenticateToken, run(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 5000) return res.status(400).json({ error: 'Not boş olamaz.' });
    await logEvent(pool, req.params.id, 'NOTE', text, req.user.id);
    return res.status(201).json({ success: true });
  }));

  app.put('/api/admin/crm/leads/:id/status', authenticateToken, run(async (req, res) => {
    const { status, reason = '', rejectionType } = req.body ?? {};
    if (typeof status !== 'string' || !/^[\w-]{1,50}$/.test(status) || typeof reason !== 'string' || reason.length > 2000
      || (rejection[status] && !rejection[status].includes(rejectionType))) return res.status(400).json({ error: 'Geçerli bir aşama seçin.' });
    const changed = await transaction(pool, async db => {
      const closing = ['REJECTED', 'FULL_SEAT'].includes(status);
      const form = closing ? { rejection_type: rejectionType ?? null, rejection_reason: reason, rejected_at: new Date().toISOString() } : {};
      const { rowCount } = await db.query("UPDATE public_visitors SET status=$2,form_data=coalesce(form_data,'{}'::jsonb)||$3::jsonb WHERE id=$1", [req.params.id, status, JSON.stringify(form)]);
      if (rowCount) await logEvent(db, req.params.id, 'STATUS', status + (reason ? ' · ' + reason : ''), req.user.id);
      return rowCount;
    });
    return changed ? res.json({ success: true }) : res.status(404).json({ error: 'Aday bulunamadı.' });
  }));

  app.put('/api/admin/crm/leads/:id/area', authenticateToken, run(async (req, res) => {
    if (!['IN', 'OUT'].includes(req.body?.area)) return res.status(400).json({ error: 'Geçerli bir hizmet alanı seçin.' });
    await pool.query('UPDATE public_visitors SET area_override=$2 WHERE id=$1', [req.params.id, req.body.area]);
    await logEvent(pool, req.params.id, 'AREA_' + req.body.area, '', req.user.id);
    return res.json({ success: true });
  }));

  app.post('/api/admin/crm/leads/:id/whatsapp', authenticateToken, run(async (req, res) => {
    // Toplu gönderim (once): mesaj almış kişiye ikinci kez gitmez, takvim boşken hiç gitmez.
    const once = req.body?.once === true;
    const result = once && kapsoReady() && !(await hasOpenSlot(pool)) ? { code: 'NO_SLOTS' }
      : await sendWelcome(pool, req.params.id, { manual: !once, actorId: req.user.id });
    return welcomeErrors[result.code] ? res.status(409).json({ code: result.code, error: welcomeErrors[result.code] }) : res.json(result);
  }));

  app.post('/api/admin/crm/leads/:id/link', authenticateToken, run(async (req, res) => {
    const token = await bookingToken(pool, req.params.id);
    return token ? res.json({ url: siteUrl() + '/gorusme/' + token }) : res.status(404).json({ error: 'Aday bulunamadı.' });
  }));

  app.post('/api/admin/crm/meta/retry', authenticateToken, run(async (_req, res) => {
    if (!metaReady()) return res.status(409).json({ error: 'Meta bağlantısı henüz tanımlı değil.' });
    const { rows } = await pool.query('SELECT leadgen_id FROM meta_lead_events WHERE processed_at IS NULL ORDER BY received_at LIMIT 5');
    let saved = 0;
    for (const row of rows) if (await processLead(pool, row.leadgen_id)) saved++;
    return res.json({ saved, failed: rows.length - saved });
  }));
}
