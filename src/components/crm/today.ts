import type { CrmLead } from '../../api/intro';
import { closedStages } from './crmShared';

export type TodayKind = 'reply' | 'result' | 'today' | 'failed' | 'noShow' | 'silent' | 'city';
export const todayGroups: { id: TodayKind; title: string; hint: string }[] = [
  { id: 'reply', title: 'Cevap bekliyor', hint: 'WhatsApp’tan yazdılar, henüz yanıtlanmadı.' },
  { id: 'result', title: 'Görüşme sonucu girilmedi', hint: 'Görüşme saati geçti.' },
  { id: 'failed', title: 'Mesaj ulaşmadı', hint: 'Telefonla arayın veya mesajı yeniden gönderin.' },
  { id: 'noShow', title: 'Görüşmeye katılmadı', hint: 'Yeni bir saat önerin.' },
  { id: 'silent', title: 'İki gündür saat seçmedi', hint: 'Mesaj gitti, görüşme alınmadı.' },
  { id: 'city', title: 'Şehri kontrol et', hint: 'Hizmet alanında olup olmadığına karar verin.' },
];
const istanbulDay = (value: string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(value));

/** Planlanan görüşmeler saat sırasıyla; aday cevap beklese de burada durur. */
export const plannedMeetings = (leads: CrmLead[], now = Date.now()) => leads
  .filter(lead => lead.booking_state === 'confirmed' && lead.booking_at && Date.parse(lead.booking_ends_at ?? '') > now)
  .sort((a, b) => Date.parse(a.booking_at!) - Date.parse(b.booking_at!));

/** Adayın bugün neden ilgilenilmesi gerektiğini söyler; gerekmiyorsa null. */
export function todayKind(lead: CrmLead, now = Date.now()): TodayKind | null {
  const time = (value: string | null) => value ? Date.parse(value) : 0;
  // "İlgilendim" yalnız o ana kadar olanları kapatır.
  const fresh = (since: number) => since > 0 && since <= now && since > time(lead.handled_at);
  if (lead.needs_reply) return 'reply';
  if (lead.status in closedStages || lead.status === 'CONVERTED') return null;
  if (lead.booking_state === 'confirmed' && lead.booking_at && lead.booking_ends_at) {
    if (time(lead.booking_ends_at) <= now) return 'result';
    return istanbulDay(lead.booking_at) === istanbulDay(now) ? 'today' : null;
  }
  if (lead.area === 'CHECK') return 'city';
  if (lead.area === 'OUT' || !['PENDING', 'CONTACTED'].includes(lead.status)) return null;
  if (lead.booking_state === 'no_show') return fresh(time(lead.booking_at)) ? 'noShow' : null;
  if (lead.booking_state) return null;
  if (lead.whatsapp_state === 'NO_PHONE') return fresh(time(lead.whatsapp_attempted_at) || Date.parse(lead.created_at)) ? 'failed' : null;
  if (['FAILED', 'UNKNOWN'].includes(lead.whatsapp_state ?? '')) return fresh(time(lead.whatsapp_attempted_at)) ? 'failed' : null;
  return lead.whatsapp_attempted_at && fresh(time(lead.whatsapp_attempted_at) + 2 * 86400000) ? 'silent' : null;
}
