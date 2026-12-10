// Yöneticinin bekleyen işleri: mevcut kuyruklardan istemcide birleştirilir (yalnız okuma).
import { useCallback, useEffect, useState } from 'react';
import { api, type MembershipJourneyStatus } from '../api/api';
import { adminGroupCatalogApi } from '../api/adminGroupCatalog';
import { membershipRecordsApi } from '../api/membershipRecords';

export const stages = [
  { id: 'intro', label: 'Tanışma' },
  { id: 'visit', label: 'Grup ziyareti' },
  { id: 'offer', label: 'Teklif' },
  { id: 'payment', label: 'Ödeme' },
  { id: 'new', label: 'Yeni üye' },
] as const;
export type Stage = typeof stages[number]['id'] | 'support';

export type Job = {
  id: string;
  stage: Stage;
  name: string;
  note: string;
  since: string | null;
  /** Yöneticinin adım atması gerekiyor mu */
  mine: boolean;
  href: string;
  action: string;
  details: Array<[string, string]>;
};

const when = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' });
export const formatWhen = (value: string) => when.format(new Date(value));

export function age(since: string | null) {
  if (!since) return '';
  const days = Math.floor((Date.now() - Date.parse(since)) / 864e5);
  return days <= 0 ? 'bugün' : days === 1 ? 'dün' : `${days} gün`;
}

const journey: Record<MembershipJourneyStatus, [Stage | null, string, boolean]> = {
  BOOKING_REQUIRED: ['visit', 'Ziyaret tarihi seçecek', false],
  VISIT_SCHEDULED: ['visit', 'Ziyaret planlandı', false],
  VISIT_CONFIRMATION: ['visit', 'Katılım doğrulanacak', true],
  VISIT_NO_SHOW: ['visit', 'Ziyarete gelmedi', true],
  MEMBERSHIP_DECISION: ['visit', 'Üyelik kararı bekliyor', true],
  OFFER_PENDING: ['offer', 'Teklifi değerlendiriyor', false],
  OFFER_ENDED: ['offer', 'Teklifin süresi bitti', true],
  PAYMENT_REQUIRED: ['payment', 'Ödeme yapacak', false],
  PAYMENT_PENDING: ['payment', 'Ödeme sonucu bekleniyor', false],
  PAYMENT_FAILED: ['payment', 'Ödeme başarısız', true],
  PAYMENT_CONFIRMED: ['payment', 'Ödeme alındı, açılış bekliyor', false],
  ACTIVATION_BLOCKED: ['payment', 'Üyelik açılışı engellendi', true],
  NEW_MEMBER: ['new', 'Başlangıç görevlerinde', false],
  MEMBER: [null, '', false],
};

async function intro(ownerId: string): Promise<{ jobs: Job[]; more: boolean }> {
  const data = await api.getMembershipIntroRequests(null, ownerId);
  if (!data.enabled) return { jobs: [], more: false };
  return {
    more: data.next !== null,
    jobs: data.requests.map(row => {
      const slot = row.kabumiAppointment?.status === 'confirmed' ? row.kabumiAppointment : row.localAppointment;
      const past = slot ? Date.parse(slot.startsAt) < Date.now() : false;
      return {
        id: 'intro:' + row.id,
        stage: 'intro',
        name: row.name || row.email,
        note: !slot ? 'Randevu saati yok' : past ? 'Görüşme saati geçti, karar ver' : 'Görüşme ' + formatWhen(slot.startsAt),
        since: row.requestedAt,
        mine: !slot || past,
        href: '/admin/membership-journey?introRequest=' + row.id + '#tanisma-istekleri',
        action: 'Tanışma isteğini aç',
        details: [
          ['E-posta', row.email],
          ...(row.phone ? [['Telefon', row.phone] as [string, string]] : []),
          ['İstek', formatWhen(row.requestedAt)],
          ...(slot ? [['Görüşme', formatWhen(slot.startsAt)] as [string, string]] : []),
        ],
      };
    }),
  };
}

async function journeys(ownerId: string): Promise<{ jobs: Job[]; more: boolean }> {
  const { groups } = await adminGroupCatalogApi.read(ownerId);
  const pages = await Promise.all(groups.filter(group => group.status === 'ACTIVE')
    .map(async group => ({ group, page: await api.getMembershipJourney(group.id) })));
  const jobs: Job[] = [];
  let more = false;
  for (const { group, page } of pages) {
    if (!page.enabled) continue;
    if (page.next) more = true;
    for (const row of page.rows) {
      const [stage, note, mine] = journey[row.status] ?? [null, '', false];
      if (!stage) continue;
      const since = row.events.reduce<string | null>((last, event) =>
        event.at && (!last || Date.parse(event.at) > Date.parse(last)) ? event.at : last, null);
      jobs.push({
        id: 'journey:' + group.id + ':' + row.id,
        stage, name: row.name, note, since, mine,
        href: '/admin/groups/' + group.id + '?tab=applications',
        action: 'Grubun üyelik işlemlerini aç',
        details: [
          ['Grup', group.name],
          ...(since ? [['Son hareket', formatWhen(since)] as [string, string]] : []),
          ...(row.activationReason ? [['Engel', row.activationReason] as [string, string]] : []),
        ],
      });
    }
  }
  return { jobs, more };
}

async function payments(ownerId: string): Promise<{ jobs: Job[]; more: boolean }> {
  const data = await membershipRecordsApi.paymentReviews(ownerId, null, null);
  return {
    more: data.next !== null,
    jobs: data.reviews.map(review => ({
      id: 'payment:' + review.id,
      stage: 'payment',
      name: review.account_name || 'Hesabı eşleşmeyen ödeme',
      note: 'Ödeme incelenecek',
      since: review.review_at,
      mine: true,
      href: '/admin/membership-records?paymentReview=' + review.id + '#payment-reviews',
      action: 'Ödeme incelemesini aç',
      details: [
        ...(review.amount ? [['Tutar', review.amount + ' TL'] as [string, string]] : []),
        ...(review.group_name ? [['Grup', review.group_name] as [string, string]] : []),
        ...(review.reason ? [['Neden', review.reason] as [string, string]] : []),
      ],
    })),
  };
}

async function support(): Promise<{ jobs: Job[]; more: boolean }> {
  const tickets: unknown = await api.getTickets();
  if (!Array.isArray(tickets)) throw new Error('Geçersiz destek listesi');
  return {
    more: false,
    jobs: tickets.filter(ticket => ticket?.status === 'OPEN' && typeof ticket.id === 'string').map(ticket => ({
      id: 'support:' + ticket.id,
      stage: 'support',
      name: ticket.user_name || ticket.user_email || 'Üye',
      note: String(ticket.subject ?? ''),
      since: ticket.updated_at ?? ticket.created_at ?? null,
      mine: true,
      href: '/admin/support',
      action: 'Destek taleplerini aç',
      details: [
        ...(ticket.user_email ? [['E-posta', ticket.user_email] as [string, string]] : []),
        ...(ticket.last_message ? [['Son mesaj', ticket.last_message] as [string, string]] : []),
      ],
    })),
  };
}

const sources: Array<[string, (ownerId: string) => Promise<{ jobs: Job[]; more: boolean }>]> = [
  ['Tanışma istekleri', intro],
  ['Ziyaret, teklif ve yeni üyeler', journeys],
  ['Ödeme incelemeleri', payments],
  ['Destek talepleri', support],
];

export function useAdminPipeline(ownerId: string | undefined) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; jobs: Job[]; failed: string[]; more: boolean } | null>(null);
  const key = ownerId + ':' + revision;

  useEffect(() => {
    if (!ownerId) return;
    let current = true;
    Promise.allSettled(sources.map(([, read]) => read(ownerId))).then(results => {
      if (!current) return;
      const jobs: Job[] = [];
      const failed: string[] = [];
      let more = false;
      results.forEach((result, index) => {
        if (result.status === 'rejected') { failed.push(sources[index][0]); return; }
        jobs.push(...result.value.jobs);
        more ||= result.value.more;
      });
      // Engellenen üyelik açılışı hem grupta hem ödeme incelemesinde görünür; bir kez say.
      const reviewed = new Set(jobs.filter(job => job.id.startsWith('payment:')).map(job => job.name));
      const unique = jobs.filter(job => !(job.note === journey.ACTIVATION_BLOCKED[1] && reviewed.has(job.name)));
      // Önce yöneticide bekleyenler, sonra en eskisi
      unique.sort((a, b) => Number(b.mine) - Number(a.mine) || Date.parse(a.since ?? '') - Date.parse(b.since ?? '') || 0);
      setState({ key, jobs: unique, failed, more });
    });
    return () => { current = false; };
  }, [ownerId, key]);

  const ready = state?.key === key;
  return {
    loading: !ready,
    jobs: ready ? state.jobs : [],
    failed: ready ? state.failed : [],
    more: ready ? state.more : false,
    retry: useCallback(() => setRevision(value => value + 1), []),
  };
}
