import { bookingToken } from './crm-store.js';
import { deliver, firstName, kapsoConnected, templateMessage } from './kapso.js';
import { leadArea } from './service-area.js';

const when = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const remindersReady = () => kapsoConnected() && Boolean(process.env.KAPSO_NUDGE_TEMPLATE && process.env.KAPSO_MEETING_TEMPLATE);

/**
 * Günde bir kez çalışır. Görüşmesi yarın sonuna kadar olana ve iki gündür saat seçmeyene birer WhatsApp hatırlatması gönderir.
 * Hak önce işaretlenir, sonra gönderilir: iş yarıda kalırsa aynı kişiye ikinci mesaj gitmez.
 */
export async function runCrmReminders(pool, { fetchImpl = fetch, budgetMs = 6000 } = {}) {
  const started = Date.now();
  if (!kapsoConnected()) return { status: 'SKIPPED' };
  const totals = { claimed: 0, processed: 0 };
  const send = async (lead, kind, name, values, body) => {
    totals.claimed++;
    const message = templateMessage(name, values, await bookingToken(pool, lead.id));
    if ((await deliver(pool, lead, { kind, message, body, fetchImpl })).state === 'SENT') totals.processed++;
  };
  // Canlıda bir çağrı en çok 15 saniye sürer: beşerli gönderilir, süre dolarsa kalanlar sonraki çalışmaya kalır.
  const each = async (rows, run) => {
    const queue = [...rows];
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (queue.length && Date.now() - started < budgetMs) await run(queue.shift());
    }));
  };

  if (process.env.KAPSO_MEETING_TEMPLATE) {
    const { rows } = await pool.query(`SELECT v.*,b.id AS booking_id,s.starts_at FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id
      JOIN public_visitors v ON v.id=b.visitor_id WHERE b.state='confirmed' AND b.reminded_at IS NULL AND s.starts_at>now()+interval '30 minutes'
        AND s.starts_at<(date_trunc('day',now() AT TIME ZONE 'Europe/Istanbul')+interval '2 days') AT TIME ZONE 'Europe/Istanbul'
        AND v.status NOT IN ('REJECTED','FULL_SEAT') ORDER BY s.starts_at LIMIT 100`);
    await each(rows, async lead => {
      const { rowCount } = await pool.query("UPDATE intro_bookings SET reminded_at=now() WHERE id=$1 AND reminded_at IS NULL AND state='confirmed'", [lead.booking_id]);
      if (rowCount) await send(lead, 'MEETING', process.env.KAPSO_MEETING_TEMPLATE, [when.format(lead.starts_at)], 'Görüşme hatırlatması: ' + when.format(lead.starts_at));
    });
  }
  if (process.env.KAPSO_HOST_TEMPLATE) {
    const { rows } = await pool.query(`SELECT v.id,v.name AS visitor,h.name,h.phone,b.id AS booking_id,s.starts_at FROM intro_bookings b JOIN intro_slots s ON s.id=b.slot_id
      JOIN intro_hosts h ON h.id=s.host_id JOIN public_visitors v ON v.id=b.visitor_id WHERE b.state='confirmed' AND b.host_reminded_at IS NULL AND h.phone<>''
        AND s.starts_at>now()+interval '30 minutes'
        AND s.starts_at<(date_trunc('day',now() AT TIME ZONE 'Europe/Istanbul')+interval '2 days') AT TIME ZONE 'Europe/Istanbul' ORDER BY s.starts_at LIMIT 100`);
    await each(rows, async host => {
      const { rowCount } = await pool.query("UPDATE intro_bookings SET host_reminded_at=now() WHERE id=$1 AND host_reminded_at IS NULL AND state='confirmed'", [host.booking_id]);
      if (!rowCount) return;
      totals.claimed++;
      const time = when.format(host.starts_at);
      const { state } = await deliver(pool, host, { kind: 'HOST', fetchImpl, message: templateMessage(process.env.KAPSO_HOST_TEMPLATE, [firstName(host.name), 'yaklaşıyor', host.visitor, time]), body: host.name + ' için: görüşme hatırlatması: ' + time });
      if (state === 'SENT') totals.processed++;
    });
  }
  if (process.env.KAPSO_NUDGE_TEMPLATE) {
    // Yanıt yazmış aday insan bekliyordur; ona otomatik hatırlatma gitmez.
    const eligible = `v.nudged_at IS NULL AND NOT v.legacy AND v.status='CONTACTED' AND v.whatsapp_state IN ('SENT','DELIVERED','READ')
      AND v.whatsapp_attempted_at BETWEEN now()-interval '10 days' AND now()-interval '2 days'
      AND NOT EXISTS(SELECT 1 FROM intro_bookings b WHERE b.visitor_id=v.id) AND NOT EXISTS(SELECT 1 FROM crm_messages m WHERE m.visitor_id=v.id AND m.direction='IN')`;
    const { rows } = await pool.query(`SELECT v.* FROM public_visitors v WHERE ${eligible} ORDER BY v.whatsapp_attempted_at LIMIT 100`);
    await each(rows.filter(row => leadArea(row).area === 'IN'), async lead => {
      const { rowCount } = await pool.query(`UPDATE public_visitors v SET nudged_at=now() WHERE v.id=$1 AND ${eligible}`, [lead.id]);
      if (rowCount) await send(lead, 'NUDGE', process.env.KAPSO_NUDGE_TEMPLATE, [], 'Saat seçme hatırlatması');
    });
  }
  return { status: 'SUCCESS', ...totals };
}
