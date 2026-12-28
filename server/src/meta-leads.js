import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { sameDigest, sendWelcome } from './kapso.js';
import { logEvent, transaction } from './crm-store.js';
import { plain } from './service-area.js';

export const metaReady = () => Boolean(process.env.META_APP_SECRET && process.env.META_VERIFY_TOKEN && process.env.META_PAGE_ACCESS_TOKEN);

const key = name => plain(name).replace(/[^a-z0-9]/g, '');

/** Meta form yanıtlarını CRM alanlarına çevirir. Tanınmayan sorular da form_data içinde saklanır. */
export function mapLead(lead) {
  const answers = Object.fromEntries((lead.field_data ?? []).map(({ name, values }) => [key(name), { name, value: (values ?? []).join(', ').trim() }]));
  const used = new Set();
  const take = (exact, part) => {
    const found = exact.find(name => answers[name]?.value) ?? (part && Object.keys(answers).find(name => name.includes(part)));
    if (!found) return '';
    used.add(found);
    return answers[found].value;
  };
  const first = take(['fullname', 'adsoyad', 'adinizsoyadiniz', 'firstname', 'ad', 'isim', 'name']);
  const last = take(['lastname', 'soyad']);
  const fields = {
    name: [first, last].filter(Boolean).join(' ').slice(0, 255) || 'İsimsiz başvuru',
    email: take(['email', 'eposta', 'workemail']).toLowerCase().slice(0, 255),
    phone: take(['phonenumber', 'phone', 'telefon', 'telefonnumarasi', 'whatsappnumber']).slice(0, 50),
    company: take(['companyname', 'sirket', 'firma']).slice(0, 255),
    profession: take(['jobtitle', 'meslek'], 'sektor').slice(0, 255),
  };
  const form = { city: take(['city', 'sehir', 'il'], 'sehir'), own_business: take([], 'sahibimisiniz') };
  for (const [name, answer] of Object.entries(answers)) if (!used.has(name) && answer.value) form[answer.name.slice(0, 100)] = answer.value.slice(0, 2000);
  return { ...fields, form: { ...form, created_time: lead.created_time ?? '', meta_form_id: lead.form_id ?? '', meta_ad_id: lead.ad_id ?? '',
    meta_ad_name: lead.ad_name ?? '', meta_campaign_name: lead.campaign_name ?? '' } };
}

async function readLead(id, fetchImpl) {
  const base = process.env.META_GRAPH_URL || 'https://graph.facebook.com/v27.0';
  const query = new URLSearchParams({ fields: 'created_time,id,ad_id,form_id,field_data', access_token: process.env.META_PAGE_ACCESS_TOKEN });
  const response = await fetchImpl(`${base}/${id}?${query}`, { signal: AbortSignal.timeout(5000) });
  const body = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(body?.field_data)) {
    throw new Error(String(body?.error?.message ?? 'Meta yanıtı ' + response.status).slice(0, 300));
  }
  // Reklam adı ayrı izin ister; okunamazsa başvuru yine de kaydedilir.
  if (body.ad_id) {
    query.set('fields', 'ad_name,campaign_name');
    const names = await fetchImpl(`${base}/${id}?${query}`, { signal: AbortSignal.timeout(2000) }).then(result => result.ok ? result.json() : null).catch(() => null);
    Object.assign(body, { ad_name: names?.ad_name, campaign_name: names?.campaign_name });
  }
  return body;
}

export async function processLead(pool, leadgenId, fetchImpl = fetch) {
  let lead;
  try { lead = mapLead(await readLead(leadgenId, fetchImpl)); }
  catch (error) {
    const reason = error?.name === 'TimeoutError' ? 'Meta yanıt vermedi.' : String(error.message);
    await pool.query('UPDATE meta_lead_events SET last_error=$2 WHERE leadgen_id=$1', [leadgenId, reason]);
    return false;
  }
  const visitorId = await transaction(pool, async db => {
    const { rows: [event] } = await db.query('SELECT visitor_id,processed_at FROM meta_lead_events WHERE leadgen_id=$1 FOR UPDATE', [leadgenId]);
    if (!event || event.processed_at) return event?.visitor_id ?? null;
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('crm-lead',0))");
    const phone = lead.phone.replace(/\D/g, '').slice(-10);
    const { rows: [known] } = await db.query(`SELECT id,form_data->>'meta_ad_id' AS ad FROM public_visitors WHERE event_id IS NULL AND (
        ($1<>'' AND lower(btrim(email))=$1) OR (length($2)=10 AND right(regexp_replace(coalesce(phone,''),'\\D','','g'),10)=$2))
      ORDER BY (status='REJECTED') DESC,created_at DESC LIMIT 1`, [lead.email, phone]);
    let id = known?.id;
    if (id) {
      // Aynı kişi yeniden başvurdu: yeni kart açılmaz; aşaması, notları ve ilk geldiği reklam korunur.
      const first = known.ad ? Object.fromEntries(Object.entries(lead.form).filter(([name]) => !name.startsWith('meta_') && name !== 'created_time')) : lead.form;
      await db.query(`UPDATE public_visitors SET form_data=coalesce(form_data,'{}'::jsonb)||$2::jsonb,
        phone=coalesce(nullif(phone,''),$3),email=coalesce(nullif(email,''),$4),legacy=false WHERE id=$1`, [id, JSON.stringify(first), lead.phone, lead.email]);
      await logEvent(db, id, 'META_REAPPLIED');
    } else {
      ({ rows: [{ id }] } = await db.query(`INSERT INTO public_visitors
        (name,email,phone,company,profession,source,status,kvkk_accepted,form_data,meta_lead_id)
        VALUES ($1,$2,$3,$4,$5,'meta_ads','PENDING',false,$6,$7) RETURNING id`,
      [lead.name, lead.email, lead.phone, lead.company, lead.profession, JSON.stringify(lead.form), leadgenId]));
      await logEvent(db, id, 'META_APPLIED');
    }
    await db.query('UPDATE meta_lead_events SET processed_at=now(),visitor_id=$2,last_error=NULL WHERE leadgen_id=$1', [leadgenId, id]);
    return id;
  });
  if (visitorId) await sendWelcome(pool, visitorId, { fetchImpl });
  return true;
}

export function installMetaLeads(app, { pool }) {
  app.get('/api/meta/leads', (req, res) => {
    const expected = Buffer.from(process.env.META_VERIFY_TOKEN ?? '');
    const given = Buffer.from(String(req.query['hub.verify_token'] ?? ''));
    if (!expected.length || expected.length !== given.length || !timingSafeEqual(expected, given)) return res.sendStatus(403);
    return res.type('text/plain').send(String(req.query['hub.challenge'] ?? '').replace(/[^\w-]/g, ''));
  });
  app.post('/api/meta/leads', express.raw({ type: () => true, limit: '1mb', inflate: false }), async (req, res) => {
    if (!metaReady()) return res.sendStatus(503);
    if (!sameDigest(process.env.META_APP_SECRET, req.body, /^sha256=(.+)$/.exec(req.get('x-hub-signature-256') ?? '')?.[1])) return res.sendStatus(401);
    let payload;
    // Kimlikler 2^53'ten büyük olabilir; sayı gelirse kaybolmasın diye metne çevrilir.
    try { payload = JSON.parse(req.body.toString('utf8').replace(/("(?:leadgen_id|form_id)"\s*:\s*)(\d+)/g, '$1"$2"')); } catch { return res.sendStatus(400); }
    // Sayfadaki bütün formların bildirimi gelir; META_FORM_IDS doluysa yalnız o formlar alınır.
    const forms = (process.env.META_FORM_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean);
    const ids = [...new Set((payload?.object === 'page' ? payload.entry ?? [] : []).flatMap(entry => entry.changes ?? [])
      .filter(change => change.field === 'leadgen' && (!forms.length || forms.includes(String(change.value?.form_id ?? '')))).map(change => String(change.value?.leadgen_id ?? '')).filter(id => /^\d{1,30}$/.test(id)))];
    try {
      // Önce kimlikler saklanır; sonrası yarıda kalsa da başvuru kaybolmaz.
      for (const id of ids) await pool.query('INSERT INTO meta_lead_events(leadgen_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      const { rows } = await pool.query('SELECT leadgen_id FROM meta_lead_events WHERE leadgen_id=ANY($1) AND processed_at IS NULL', [ids]);
      let done = true;
      for (const { leadgen_id: id } of rows) done = await processLead(pool, id) && done;
      return res.sendStatus(done ? 200 : 503); // 503: Meta aynı bildirimi yeniden dener.
    } catch (error) {
      console.error('Meta lead write failed', error?.code ?? '');
      return res.sendStatus(503);
    }
  });
}
