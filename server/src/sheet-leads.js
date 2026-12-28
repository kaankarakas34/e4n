import express from 'express';
import { importLeads } from './crm-import.js';
import { hasOpenSlot } from './intro-bookings.js';
import { kapsoReady, sameDigest, sendWelcome } from './kapso.js';
import { mapLead } from './meta-leads.js';
import { plain } from './service-area.js';

// Meta'nın Google Sheet'e yazdığı yönetim sütunları; gerisi form sorusudur.
const system = ['id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name', 'form_id', 'form_name', 'is_organic', 'platform', 'lead_status', 'inbox_url'];
// Meta uzun sayıların önüne tür harfi koyar: l:123, f:123, p:+90...
const value = cell => (typeof cell === 'string' || typeof cell === 'number' ? String(cell).trim().replace(/^(?:l|f|c|p|z|ag|as):/, '') : '');

/** Sheet satırını içe aktarma kaydına çevirir. Deneme, başka form ve iletişimsiz satırlar için null döner. */
export function sheetRow(row, forms = []) {
  const cells = Object.fromEntries(Object.entries(row ?? {}).map(([name, cell]) => [name.trim(), value(cell)]));
  if (Object.values(cells).some(cell => cell.startsWith('<test lead'))) return null;
  if (forms.length && cells.form_id && !forms.includes(cells.form_id)) return null;
  const answers = Object.entries(cells).filter(([name]) => !system.includes(name.toLowerCase()));
  const lead = mapLead({ ...cells, field_data: answers.map(([name, cell]) => ({ name, values: [cell] })) });
  if (!lead.email && !lead.phone) return null;
  const work = answers.find(([name]) => /calisma.?durumu|unvan/.test(plain(name)))?.[1] ?? '';
  return { name: lead.name, email: lead.email, phone: lead.phone, profession: lead.profession || work,
    form_data: { ...lead.form, platform: cells.platform ?? '', work_status: work } };
}

export function installSheetLeads(app, { pool }) {
  app.post('/api/sheet/leads', express.raw({ type: () => true, limit: '1mb', inflate: false }), async (req, res) => {
    const secret = process.env.SHEET_LEADS_SECRET;
    if (!secret) return res.sendStatus(503);
    if (!sameDigest(secret, req.body, req.get('x-e4n-signature'))) return res.sendStatus(401);
    let rows;
    try { ({ rows } = JSON.parse(req.body.toString('utf8'))); } catch { return res.sendStatus(400); }
    if (!Array.isArray(rows) || !rows.length || rows.length > 5) return res.sendStatus(400);
    const forms = (process.env.META_FORM_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean);
    try {
      const leads = rows.map(row => sheetRow(row, forms)).filter(Boolean);
      // Tanıtım mesajı yalnız yeni başvurana kendiliğinden gider. Sheet'teki eski satırlar ve boş takvimde gelenler
      // CRM'deki "Tanıtım mesajı yolla" düğmesini bekler. Mesaj hatası kaydı geri almaz.
      const ready = kapsoReady() && await hasOpenSlot(pool).catch(() => false);
      let messaged = 0;
      const result = await importLeads(pool, { source: 'meta_import', rows: leads, onFresh: async ({ id, appliedAt }) => {
        if (!ready || !(appliedAt > Date.now() - 24 * 3600_000)) return;
        try { if ((await sendWelcome(pool, id)).code === 'SENT') messaged++; }
        catch (error) { console.error('Sheet welcome failed', error?.code ?? ''); }
      } });
      return res.json({ ...result, skipped: rows.length - leads.length, messaged });
    } catch (error) {
      console.error('Sheet lead write failed', error?.code ?? '');
      return res.sendStatus(503);
    }
  });
}
