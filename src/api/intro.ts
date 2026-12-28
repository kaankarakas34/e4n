import { request } from './api';

export type IntroPage = {
  firstName: string; needsEmail: boolean; closed: boolean;
  slots: { id: string; startsAt: string; endsAt: string }[];
  booking: null | { state: 'confirmed' | 'cancelled' | 'completed' | 'no_show'; startsAt: string; endsAt: string; host: string; emailSent: boolean; meetUrl: string | null };
};
export type LeadArea = 'IN' | 'OUT' | 'CHECK';
export type CrmLead = {
  id: string; name: string; email?: string | null; phone?: string | null; company?: string | null; profession?: string | null;
  title?: string | null; web_linkedin?: string | null; activity_area?: string | null; duration?: string | null; target_customer?: string | null;
  why_join?: string | null; value_add?: string | null; previous_groups?: string | null; inviter_name?: string | null;
  created_at: string; status: string; source?: string | null; form_data?: Record<string, unknown> | null;
  legacy: boolean; area: LeadArea; province: string | null; whatsapp_state: string | null; whatsapp_attempted_at: string | null;
  owner_id: string | null; owner_name: string | null; handled_at: string | null;
  last_reply: string | null; last_reply_at: string | null; needs_reply: boolean; seats: { open: number; total: number } | null;
  booking_id: string | null; booking_state: string | null; booking_at: string | null; booking_ends_at: string | null; booking_meet_url: string | null; booking_url: string | null;
};
export type SeatGroup = { id: string; name: string; state: 'OPEN' | 'TAKEN' | 'HELD' | 'FULL'; holder: string | null; similar: string[] };
export type CrmMessage = { id: string; direction: 'IN' | 'OUT'; kind: string; body: string; state: string; error: string; createdAt: string; actor: string | null };
export type CrmData = { kapso: boolean; reminders: boolean; meta: boolean; me: string; owners: { id: string; name: string }[]; professions: string[]; missingMeta: { count: number; error: string | null }; leads: CrmLead[] };
export type CrmEvent = { id: string; kind: string; detail: string; createdAt: string; actor: string | null };
export type ImportRow = { name: string; email: string; phone: string; profession: string; form_data: Record<string, string> };
export type ImportResult = { added: number; old: number; reapplied: number; duplicates: number };
export type AdminSlot = {
  id: string; startsAt: string; endsAt: string; meetUrl: string; hostId: string; host: string;
  bookingId: string | null; state: string | null; emailState: string | null; visitorId: string | null; visitorName: string | null; visitorPhone: string | null; hidden: boolean;
};
export type IntroHost = {
  id: string; name: string; email: string; phone: string; meetUrl: string; provider: 'google' | 'outlook' | 'link' | null;
  readAt: string | null; state: 'INVITED' | 'CONNECTED' | 'BROKEN'; inviteState: 'PENDING' | 'SENT' | 'FAILED';
};
type HostDetails = Pick<IntroHost, 'name' | 'email' | 'phone' | 'meetUrl'>;
export type AdminCalendar = { slots: AdminSlot[]; hosts: IntroHost[] };
export type CalendarPage = { name: string; phone: string; meetUrl: string; provider: IntroHost['provider']; google: boolean; outlook: boolean };

export function readError(error: unknown) {
  try {
    const message = JSON.parse((error as { responseBody?: string }).responseBody ?? '').error;
    if (typeof message === 'string') return message;
  } catch { /* Sunucu açıklama göndermedi. */ }
  return 'İşlem tamamlanamadı. Bağlantınızı kontrol edip tekrar deneyin.';
}

const send = (method: string, path: string, body: unknown = {}) => request(path, { method, body: JSON.stringify(body) });
const lead = (id: string) => '/admin/crm/leads/' + encodeURIComponent(id);
const page = (token: string) => '/gorusme/' + encodeURIComponent(token);

export const introApi = {
  page: (token: string): Promise<IntroPage> => request(page(token)),
  book: (token: string, slotId: string, email: string): Promise<IntroPage> => send('POST', page(token) + '/book', { slotId, email }),
  cancel: (token: string): Promise<IntroPage> => send('POST', page(token) + '/cancel'),
  myLink: (): Promise<{ token: string }> => send('POST', '/me/intro-link'),
};

const connect = (token: string) => '/takvim-bagla/' + encodeURIComponent(token);
export const calendarApi = {
  page: (token: string): Promise<CalendarPage> => request(connect(token)),
  details: (token: string, body: Pick<IntroHost, 'name' | 'phone' | 'meetUrl'>): Promise<CalendarPage> => send('POST', connect(token) + '/details', body),
  link: (token: string, url: string): Promise<CalendarPage> => send('POST', connect(token) + '/link', { url }),
  disconnect: (token: string): Promise<CalendarPage> => send('POST', connect(token) + '/disconnect'),
  startUrl: (token: string, provider: 'google' | 'outlook') => '/api' + connect(token) + '/' + provider,
};

const host = (id: string) => '/admin/intro/hosts/' + encodeURIComponent(id);
export const crmApi = {
  leads: (): Promise<CrmData> => request('/admin/crm/leads'),
  events: (id: string): Promise<CrmEvent[]> => request(lead(id) + '/events'),
  note: (id: string, text: string) => send('POST', lead(id) + '/notes', { text }),
  status: (id: string, status: string, extra: { reason?: string; rejectionType?: string } = {}) => send('PUT', lead(id) + '/status', { status, ...extra }),
  area: (id: string, area: 'IN' | 'OUT') => send('PUT', lead(id) + '/area', { area }),
  owner: (id: string, ownerId: string | null) => send('PUT', lead(id) + '/owner', { ownerId }),
  activate: (id: string) => send('POST', lead(id) + '/activate'),
  handled: (id: string) => send('POST', lead(id) + '/handled'),
  profession: (id: string, profession: string) => send('PUT', lead(id) + '/profession', { profession }),
  seats: (id: string): Promise<{ groups: SeatGroup[] | null }> => request(lead(id) + '/seats'),
  messages: (id: string): Promise<{ messages: CrmMessage[]; replyUntil: string | null }> => request(lead(id) + '/messages'),
  reply: (id: string, text: string, requestId: string): Promise<{ state: string; reason?: string }> => send('POST', lead(id) + '/messages', { text, requestId }),
  whatsapp: (id: string): Promise<{ code: string; reason?: string }> => send('POST', lead(id) + '/whatsapp'),
  link: (id: string): Promise<{ url: string }> => send('POST', lead(id) + '/link'),
  importLeads: (source: string, rows: ImportRow[]): Promise<ImportResult> => send('POST', '/admin/crm/import', { source, rows }),
  retryMeta: (): Promise<{ saved: number; failed: number }> => send('POST', '/admin/crm/meta/retry'),
  calendar: (): Promise<AdminCalendar> => request('/admin/intro/calendar'),
  addHost: (body: { email: string }): Promise<{ id: string; inviteState: string }> => send('POST', '/admin/intro/hosts', body),
  editHost: (id: string, body: HostDetails): Promise<{ success: boolean }> => send('PUT', host(id), body),
  inviteHost: (id: string): Promise<{ inviteState: string }> => send('POST', host(id) + '/invite'),
  removeHost: (id: string) => request(host(id), { method: 'DELETE' }),
  openSlots: (plan: { hostIds: string[]; days: string[]; from: string; to: string; minutes: number }): Promise<{ created: number; skipped: number }> => send('POST', '/admin/intro/slots', plan),
  closeSlot: (id: string) => request('/admin/intro/slots/' + encodeURIComponent(id), { method: 'DELETE' }),
  result: (id: string, state: 'completed' | 'no_show' | 'cancelled') => send('PUT', '/admin/intro/bookings/' + encodeURIComponent(id), { state }),
};
