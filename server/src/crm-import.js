import { logEvent, transaction } from './crm-store.js';

/** Bu tarihten önceki başvurular Eski lead bölümüne girer (yeni CRM'in ilk 55 başvurusu 7 Aralık'ta başlar). */
export const NEW_LEADS_SINCE = Date.parse('2026-12-07T00:00:00+03:00');
const sources = ['meta_import', 'education_application', 'legacy_data'];
const formFields = ['city', 'own_business', 'platform', 'created_time', 'work_status', 'meta_ad_id', 'meta_ad_name', 'meta_campaign_name', 'meta_form_id'];
const text = (value, length) => (typeof value === 'string' ? value.trim().slice(0, length) : '');

function clean(row) {
  const form = Object.fromEntries(formFields.map(name => [name, text(row?.form_data?.[name], 2000)]));
  return { name: text(row?.name, 255) || 'İsimsiz başvuru', email: text(row?.email, 255).toLowerCase(), phone: text(row?.phone, 50),
    profession: text(row?.profession, 255), form, appliedAt: Date.parse(form.created_time) };
}

/** Dosyadaki başvuruları ekler. Kayıtlı kişi ikinci kez eklenmez; yeniden başvuran eski lead yeni adaylara geçer. onFresh: yeni adaylara giren her kayıt için, işlem bitince çağrılır. */
export async function importLeads(pool, { source, rows, actorId, onFresh }) {
  const fresh = [];
  const result = { added: 0, old: 0, reapplied: 0, duplicates: 0 };
  await transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('crm-lead',0))");
    for (const lead of rows.map(clean)) {
      const digits = lead.phone.replace(/\D/g, '');
      const { rows: [known] } = await db.query(`SELECT id,legacy,form_data->>'meta_ad_id' AS ad FROM public_visitors WHERE
          ($1<>'' AND lower(btrim(email))=$1) OR (length($2)>=7 AND right(regexp_replace(coalesce(phone,''),'\\D','','g'),10)=$2)
        ORDER BY (event_id IS NULL) DESC,(status='REJECTED') DESC,legacy,created_at DESC LIMIT 1`, [lead.email, digits.slice(-10)]);
      const old = lead.appliedAt < NEW_LEADS_SINCE;
      if (known && (!known.legacy || !(lead.appliedAt >= NEW_LEADS_SINCE))) { result.duplicates++; continue; }
      if (known) {
        // Aşaması, notları ve ilk geldiği reklam korunur.
        const form = Object.fromEntries(Object.entries(lead.form).filter(([name, value]) => value && !(known.ad && (name.startsWith('meta_') || name === 'created_time'))));
        await db.query(`UPDATE public_visitors SET form_data=coalesce(form_data,'{}'::jsonb)||$2::jsonb,
          phone=coalesce(nullif(phone,''),$3),email=coalesce(nullif(email,''),$4),legacy=false WHERE id=$1`, [known.id, JSON.stringify(form), lead.phone, lead.email]);
        await logEvent(db, known.id, 'REAPPLIED', '', actorId);
        result.reapplied++;
        fresh.push({ id: known.id, appliedAt: lead.appliedAt });
        continue;
      }
      const { rows: [{ id }] } = await db.query(`INSERT INTO public_visitors(name,email,phone,profession,source,status,kvkk_accepted,form_data,legacy)
        VALUES ($1,$2,$3,$4,$5,'PENDING',true,$6,$7) RETURNING id`, [lead.name, lead.email, lead.phone, lead.profession || 'Ziyaretçi', source,
        JSON.stringify({ ...lead.form, payment_status: 'FREE', payment_amount: 0 }), old]);
      result[old ? 'old' : 'added']++;
      if (!old) fresh.push({ id, appliedAt: lead.appliedAt });
    }
  });
  if (onFresh) await Promise.all(fresh.map(onFresh));
  return result;
}

export const validImport = body => sources.includes(body?.source) && Array.isArray(body.rows) && body.rows.length > 0 && body.rows.length <= 50;
