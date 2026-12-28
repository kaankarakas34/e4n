import { createHmac, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { leadArea, plain } from './service-area.js';
import { bookingToken, logEvent, whatsappNumber } from './crm-store.js';

const env = () => process.env;
export const kapsoReady = () => Boolean(env().KAPSO_API_KEY && env().KAPSO_PHONE_NUMBER_ID && env().KAPSO_WELCOME_TEMPLATE);

export function sameDigest(secret, raw, given) {
  if (!Buffer.isBuffer(raw) || !/^[a-f\d]{64}$/i.test(given ?? '')) return false;
  return timingSafeEqual(createHmac('sha256', secret).update(raw).digest(), Buffer.from(given, 'hex'));
}

const language = () => ({ code: env().KAPSO_TEMPLATE_LANGUAGE || 'tr' });
export const firstName = name => String(name).trim().split(/\s+/)[0] || 'Merhaba';
const button = token => ({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: token }] });
export const kapsoConnected = () => Boolean(env().KAPSO_API_KEY && env().KAPSO_PHONE_NUMBER_ID);

// Şablonun gövdesi sabittir: adaylar formda adını yazmayabildiği için mesajlarda ad kullanılmaz. İlk düğme https://www.event4network.com/gorusme/{{1}}.
// KAPSO_WELCOME_VIDEO_URL doluysa şablonun başlığı video olmalı (herkese açık MP4 adresi).
export function welcomeTemplate(token) {
  const video = env().KAPSO_WELCOME_VIDEO_URL;
  return {
    name: env().KAPSO_WELCOME_TEMPLATE, language: language(),
    components: [
      ...(video ? [{ type: 'header', parameters: [{ type: 'video', video: { link: video } }] }] : []),
      button(token),
    ],
  };
}

/** Gövdedeki {{1}}, {{2}}… sırayla values. token varsa ilk düğme takvim bağlantısıdır. */
export const templateMessage = (template, values, token) => () => ({ type: 'template', template: { name: template, language: language(), components: [
  ...(values.length ? [{ type: 'body', parameters: values.map(text => ({ type: 'text', text })) }] : []), ...(token ? [button(token)] : [])] } });

async function post(to, message, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(`${env().KAPSO_API_URL || 'https://api.kapso.ai/meta/whatsapp/v24.0'}/${env().KAPSO_PHONE_NUMBER_ID}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { 'content-type': 'application/json', 'x-api-key': env().KAPSO_API_KEY },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...message }),
    });
    const result = await response.json().catch(() => null);
    const wamid = result?.messages?.[0]?.id ?? null;
    if (response.ok && wamid) return { state: 'SENT', wamid, reason: '' };
    if (response.status >= 400 && response.status < 500) {
      return { state: 'FAILED', wamid, reason: String(result?.error?.message ?? result?.error ?? response.status).slice(0, 300) };
    }
  } catch { /* Yanıt alınamadı: mesaj gitmiş olabilir. */ }
  return { state: 'UNKNOWN', wamid: null, reason: '' };
}

/** Tanıtım mesajındaki "Beni yetkiliye yönlendir" düğmesi: KAPSO_STAFF_PHONES'taki numaralara adayın numarası gider. */
const wantsStaff = message => plain(message.button?.text ?? message.interactive?.button_reply?.title).includes('yetkili');
async function alertStaff(phone) {
  const name = env().KAPSO_STAFF_TEMPLATE;
  const staff = (env().KAPSO_STAFF_PHONES ?? '').split(',').map(whatsappNumber).filter(Boolean);
  if (!kapsoConnected() || !name || !staff.length) return 'Bildirim ayarlı değil.';
  const results = await Promise.all(staff.map(to => post(to, templateMessage(name, ['+' + phone])())));
  return `${results.filter(item => item.state === 'SENT').length} / ${staff.length} yetkiliye bildirildi.`;
}

/** Mesajı önce kaydeder, sonra gönderir. Yanıt alınamazsa UNKNOWN kalır ve kendiliğinden yinelenmez. */
export async function deliver(pool, lead, { kind, message, body, actorId = null, requestId = null, fetchImpl = fetch }) {
  const { rows: [saved] } = await pool.query(`INSERT INTO crm_messages(visitor_id,direction,kind,body,state,actor_id,request_id)
    VALUES ($1,'OUT',$2,$3,'SENDING',$4,$5) ON CONFLICT (request_id) DO NOTHING RETURNING id`, [lead.id, kind, body, actorId, requestId]);
  if (!saved) return { state: 'DUPLICATE', reason: '' };
  const to = whatsappNumber(lead.phone);
  let state = 'UNKNOWN', wamid = null, reason = '';
  if (!to) { state = 'FAILED'; reason = 'Telefon numarası WhatsApp için geçerli değil.'; }
  else ({ state, wamid, reason } = await post(to, message(lead), fetchImpl));
  await pool.query('UPDATE crm_messages SET state=$2,wamid=$3,error=$4 WHERE id=$1', [saved.id, state, wamid, reason]);
  return { state, reason };
}

/** Karşılama mesajı. manual=false iken bir adaya yalnız bir kez gider. */
export async function sendWelcome(pool, visitorId, { manual = false, actorId = null, fetchImpl = fetch } = {}) {
  const { rows: [lead] } = await pool.query('SELECT * FROM public_visitors WHERE id=$1', [visitorId]);
  if (!lead) return { code: 'NOT_FOUND' };
  if (leadArea(lead).area !== 'IN') return { code: 'OUT_OF_AREA' };
  if (['REJECTED', 'FULL_SEAT', 'CONVERTED'].includes(lead.status)) return { code: 'CLOSED' };
  if (!kapsoReady()) return { code: 'NOT_CONFIGURED' };
  const to = whatsappNumber(lead.phone);
  if (!to) {
    await pool.query("UPDATE public_visitors SET whatsapp_state='NO_PHONE' WHERE id=$1 AND whatsapp_state IS NULL", [visitorId]);
    return { code: 'NO_PHONE' };
  }
  // Aynı anda iki istek gelse de tek mesaj gider. Yarıda kalmış gönderim yalnız elle yenilenir.
  const { rowCount: claimed } = await pool.query(`UPDATE public_visitors SET whatsapp_state='SENDING',whatsapp_attempted_at=now()
    WHERE id=$1 AND (whatsapp_state IS NULL OR ($2 AND (whatsapp_state<>'SENDING' OR whatsapp_attempted_at<now()-interval '5 minutes')))`,
  [visitorId, manual]);
  if (!claimed) return { code: 'ALREADY_SENT' };
  const token = await bookingToken(pool, visitorId);
  const { state, reason } = await deliver(pool, lead, { kind: 'WELCOME', body: 'Tanıtım mesajı ve takvim linki', actorId, fetchImpl,
    message: () => ({ type: 'template', template: welcomeTemplate(token) }) });
  await pool.query(`UPDATE public_visitors SET whatsapp_state=CASE WHEN whatsapp_state='SENDING' THEN $2 ELSE whatsapp_state END,
    status=CASE WHEN $2='SENT' AND status='PENDING' THEN 'CONTACTED' ELSE status END WHERE id=$1`, [visitorId, state]);
  await logEvent(pool, visitorId, 'WHATSAPP_' + state, reason, actorId);
  return { code: state, reason };
}

const mediaNames = { image: 'fotoğraf', video: 'video', audio: 'ses kaydı', document: 'belge', location: 'konum', sticker: 'çıkartma', reaction: 'tepki' };
const order = "ARRAY['FAILED','UNKNOWN','SENDING','SENT','DELIVERED','READ']";
const reported = { sent: 'SENT', delivered: 'DELIVERED', read: 'READ', failed: 'FAILED' };

export function installKapsoWebhook(app, { pool }) {
  app.post('/api/kapso/webhook', express.raw({ type: () => true, limit: '1mb', inflate: false }), async (req, res) => {
    const secret = process.env.KAPSO_WEBHOOK_SECRET;
    if (!secret) return res.sendStatus(503);
    if (!sameDigest(secret, req.body, req.get('x-webhook-signature'))) return res.sendStatus(401);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }
    // Kapso toplu teslimi açıksa olaylar data dizisinde gelir.
    const events = Array.isArray(payload?.data) ? payload.data : [payload];
    const event = req.get('x-webhook-event') ?? '';
    try {
      for (const { message } of events.filter(Boolean)) {
        if (typeof message?.id !== 'string') continue;
        if (event === 'whatsapp.message.received') {
          const phone = String(message.from ?? '').replace(/\D/g, '');
          if (phone.length < 10) continue;
          const { rows: [lead] } = await pool.query(`SELECT id FROM public_visitors
            WHERE right(regexp_replace(coalesce(phone,''),'\\D','','g'),10)=right($1,10)
            ORDER BY (whatsapp_state IS NOT NULL) DESC,created_at DESC LIMIT 1`, [phone]);
          if (!lead) { if (wantsStaff(message)) await alertStaff(phone); continue; }
          const text = message.text?.body ?? message.button?.text ?? message.interactive?.button_reply?.title ?? message[message.type]?.caption ?? '(' + (mediaNames[message.type] ?? 'mesaj') + ')';
          const { rowCount: isNew } = await pool.query(`INSERT INTO crm_messages(wamid,visitor_id,direction,kind,body,state) VALUES ($1,$2,'IN','REPLY',$3,'RECEIVED')
            ON CONFLICT (wamid) DO NOTHING`, [message.id, lead.id, String(text).slice(0, 5000)]);
          // Kapso aynı olayı yeniden yollarsa yetkililere ikinci bildirim gitmez.
          if (isNew && wantsStaff(message)) await logEvent(pool, lead.id, 'STAFF_REQUESTED', await alertStaff(phone));
          continue;
        }
        const state = reported[event.replace('whatsapp.message.', '')];
        if (!state) continue;
        const failure = message.kapso?.statuses?.flatMap(item => item.errors ?? [])[0];
        const reason = state === 'FAILED' ? String(failure?.message ?? failure?.title ?? '').slice(0, 300) : '';
        const { rows: [changed] } = await pool.query(`UPDATE crm_messages SET state=$2,error=$3 WHERE wamid=$1 AND direction='OUT' AND (
          ($2='FAILED' AND state IN ('SENDING','SENT','UNKNOWN')) OR array_position(${order},state)<array_position(${order},$2)) RETURNING visitor_id,kind`,
        [message.id, state, reason]);
        if (changed?.kind !== 'WELCOME') continue;
        await pool.query('UPDATE public_visitors SET whatsapp_state=$2 WHERE id=$1', [changed.visitor_id, state]);
        if (state === 'FAILED') await logEvent(pool, changed.visitor_id, 'WHATSAPP_FAILED', reason);
      }
      return res.sendStatus(200);
    } catch (error) {
      console.error('Kapso webhook write failed', error?.code ?? '');
      return res.sendStatus(503);
    }
  });
}
