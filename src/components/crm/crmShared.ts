import type { CrmLead } from '../../api/intro';

export type Stage = { id: string; title: string };
export const baseStages: Stage[] = [
  { id: 'PENDING', title: 'Yeni' }, { id: 'CONTACTED', title: 'İletişime geçildi' }, { id: 'BOOKED', title: 'Görüşme alındı' },
  { id: 'MET', title: 'Görüşüldü' }, { id: 'CONVERTED', title: 'Üye oldu' },
];
export const closedStages: Record<string, string> = { REJECTED: 'Reddedildi', FULL_SEAT: 'Koltuk dolu' };

const sources: Record<string, string> = {
  meta_ads: 'Meta reklamı', meta_import: 'Meta (Excel)', education_application: 'Eğitim başvurusu', on_degerlendirme: 'Değerlendirme formu',
  legacy_data: 'Eski kayıt', kabumi: 'Kabumi', uye_adayi: 'Üye hesabı', visitor_invite: 'Üye daveti',
};
export const sourceLabel = (source?: string | null) => sources[source ?? ''] ?? 'Web sitesi';

export const whatsappLabels: Record<string, string> = {
  SENDING: 'Gönderiliyor', SENT: 'Gönderildi', DELIVERED: 'Ulaştı', READ: 'Okundu', FAILED: 'Gönderilemedi',
  UNKNOWN: 'Sonucu belirsiz', NO_PHONE: 'Telefon geçersiz',
};
export const whatsappTone = (state: string | null) => state === 'READ' || state === 'DELIVERED' ? 'text-emerald-700'
  : state === 'FAILED' || state === 'NO_PHONE' || state === 'UNKNOWN' ? 'text-red-700' : 'text-slate-600';

export const cityOf = (lead: CrmLead) => String(lead.form_data?.city ?? '').trim();
export const dateTime = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const clock = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
export const seatText = ({ seats }: CrmLead) => !seats || !seats.total ? '' : seats.open ? 'Koltuk: ' + seats.open + ' grupta boş' : 'Koltuk: tüm gruplarda dolu';
export function whatsappLink(phone?: string | null) {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^0(?=5\d{9}$)/, '90').replace(/^(?=5\d{9}$)/, '90');
  return digits.length >= 11 ? 'https://wa.me/' + digits : null;
}
export const search = (value: unknown) => String(value ?? '').toLocaleLowerCase('tr-TR');
export const field = 'min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900';
