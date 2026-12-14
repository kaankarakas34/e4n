import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type MembershipFunnel, type MembershipJourneyEvent, type MembershipJourneyPage, type MembershipJourneyStatus } from '../api/api';
import { Button } from '../shared/Button';
import { DirectMemberForm } from './DirectMemberForm';

const stages: Record<MembershipJourneyStatus, string> = {
  BOOKING_REQUIRED: 'Ziyaret tarihi bekleniyor',
  VISIT_SCHEDULED: 'Ziyaret planlandı',
  VISIT_CONFIRMATION: 'Ziyaret doğrulaması bekleniyor',
  VISIT_NO_SHOW: 'Aday ziyarete katılmadı',
  MEMBERSHIP_DECISION: 'Üyelik kararı bekleniyor',
  OFFER_PENDING: 'Teklif yanıtı bekleniyor',
  OFFER_ENDED: 'Teklif kapandı',
  PAYMENT_REQUIRED: 'Ödeme bekleniyor',
  PAYMENT_PENDING: 'Ödeme işlemi açık',
  PAYMENT_FAILED: 'Ödeme başarısız',
  PAYMENT_CONFIRMED: 'Ödeme doğrulandı',
  ACTIVATION_BLOCKED: 'Aktivasyon incelemesi bekleniyor',
  NEW_MEMBER: 'Yeni Üye · Giriş adımları',
  MEMBER: 'Derece I onaylandı',
};
const eventLabels: Record<MembershipJourneyEvent, string> = {
  INTRO_REQUESTED: 'Tanışma isteği kaydedildi',
  INTRO_APPOINTMENT_SCHEDULED: 'Tanışma randevusu kaydedildi',
  VISIT_RIGHT_GRANTED: 'Ziyaret hakkı açıldı',
  VISIT_SCHEDULED: 'Ziyaret randevusu kaydedildi',
  VISIT_CONFIRMED: 'Ziyaret doğrulandı',
  VISIT_NO_SHOW: 'Aday ziyarete katılmadı',
  VISIT_CANCELLED: 'Ziyaret iptal edildi',
  OFFER_ISSUED: 'Üyelik teklifi oluşturuldu',
  OFFER_ACCEPTED: 'Teklif koşulları kabul edildi',
  OFFER_ENDED: 'Üyelik teklifi kapandı',
  PAYMENT_STARTED: 'Ödeme kaydı açıldı',
  PAYMENT_FAILED: 'Ödeme başarısız',
  PAYMENT_CONFIRMED: 'Ödeme doğrulandı',
  ACTIVATION_BLOCKED: 'Aktivasyon incelemeye alındı',
  NEW_MEMBER: 'Yeni Üye statüsü başladı',
  FIRST_MEETING_SCHEDULED: 'İlk birebir planlandı',
  FIRST_MEETING_COMPLETED: 'İlk birebirin tamamlandığı kaydedildi',
  FOLLOW_UP_SCHEDULED: 'takip birebiri planlandı',
  FOLLOW_UP_COMPLETED: 'takip birebirinin tamamlandığı kaydedildi',
  ORIENTATION_VIDEOS_DECLARED: 'Tüm giriş videoları için izleme beyanı kaydedildi',
  RULES_ACCEPTED: 'Üyelik kuralları kabul edildi',
  CHAIR_REVIEW_NOTIFIED: 'Başkana inceleme bildirimi gönderildi',
  MEMBER: 'Başkan Derece I’i onayladı',
};
const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});
const countLabel = new Intl.NumberFormat('tr-TR');
const percentageLabel = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
const funnelSteps = [
  ['booked', 'Ziyaret planlandı', 'granted'],
  ['visited', 'Ziyaret doğrulandı', 'booked'],
  ['offered', 'Teklif oluşturuldu', 'visited'],
  ['accepted', 'Teklif kabul edildi', 'offered'],
  ['paid', 'Ödeme doğrulandı', 'accepted'],
  ['activated', 'Yeni Üye oldu', 'paid'],
  ['approved', 'Derece I onaylandı', 'activated'],
] as const;

function FunnelSummary({ funnel }: { funnel: MembershipFunnel }) {
  const { totals, startsAt } = funnel;
  return <details className="border-y border-gray-200 py-3" aria-label="Üyelik dönüşüm özeti">
    <summary className="w-fit cursor-pointer font-semibold text-gray-900">Dönüşüm özeti</summary>
    <p className="mt-3 text-sm text-gray-700">
      <time dateTime={startsAt}>{dateLabel.format(new Date(startsAt))}</time> itibarıyla bu grupta
      {' '}{countLabel.format(totals.granted)} adaya ziyaret hakkı açıldı.
    </p>
    {totals.granted > 0 && <>
      <p className="mt-2 text-sm font-medium text-gray-900">
        Derece I’e ulaşanlar {countLabel.format(totals.approved)} / {countLabel.format(totals.granted)}
        {' '}({percentageLabel.format(totals.approved / totals.granted)})
      </p>
      <table className="mt-3 w-full border-collapse text-sm">
        <caption className="pb-2 text-left text-gray-600">Her satır bir önceki adıma ulaşan adaylar üzerinden hesaplanır.</caption>
        <thead className="border-b border-gray-300 text-gray-700">
          <tr>
            <th scope="col" className="py-2 pr-2 text-left">Adım</th>
            <th scope="col" className="px-2 py-2 text-right">Aday</th>
            <th scope="col" className="py-2 pl-2 text-right">Oran</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {funnelSteps.map(([key, label, previousKey]) => {
            const current = totals[key];
            const previous = totals[previousKey];
            return <tr key={key}>
              <th scope="row" className="py-2 pr-2 text-left font-medium text-gray-900">{label}</th>
              <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{countLabel.format(current)} / {countLabel.format(previous)}</td>
              <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{previous
                ? percentageLabel.format(current / previous)
                : <><span aria-hidden="true">—</span><span className="sr-only">Önceki aşamada aday yok</span></>}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </>}
  </details>;
}

export function MembershipJourneyTracker({ groupId }: { groupId: string }) {
  const [page, setPage] = useState<MembershipJourneyPage | null>(null);
  const [cursors, setCursors] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [problem, setProblem] = useState(false);
  const [loading, setLoading] = useState(true);
  const cursor = cursors.at(-1);

  useEffect(() => {
    let current = true;
    api.getMembershipJourney(groupId, cursor).then(data => {
      if (current) setPage(data);
    }).catch((error: unknown) => {
      if (!current) return;
      if (error instanceof Error && 'status' in error && [403, 404].includes(Number(error.status))) {
        setPage({ enabled: false });
      } else {
        setProblem(true);
      }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [groupId, cursor, revision]);

  const pageRows = page?.enabled ? page.rows : [];
  const next = page?.enabled ? page.next : null;
  const changePage = (newCursors: string[]) => {
    setProblem(false);
    setLoading(true);
    setCursors(newCursors);
  };

  return <section className="space-y-3 rounded border bg-white p-5" aria-label="Üyelik takibi">
      <h2 className="text-lg font-semibold">Üyelik takibi</h2>
      <Button variant="outline" disabled={loading} onClick={() => {
        setProblem(false);
        setLoading(true);
        setRevision(value => value + 1);
      }}>Durumu yenile</Button>
      {loading && <p role="status">Üyelik takibi yükleniyor.</p>}
      {problem && <p role="alert">Üyelik takibi güncellenemedi.</p>}
      {page?.enabled === false && <p role="status">Bu grubun üyelik takip verilerine erişilemiyor.</p>}
      {page?.enabled && page.funnel && <FunnelSummary funnel={page.funnel} />}
      {page?.enabled && !pageRows.length && <p>Bu sayfada pilot ziyaret hakkı kaydı yok.</p>}
      {pageRows.length > 0 && <ul className="divide-y">
        {pageRows.map(row => <li key={row.id} className="space-y-2 py-3">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
            <p className="font-semibold text-gray-900">{row.name}</p>
            <p className={row.activationReason ? 'font-medium text-amber-900' : 'text-gray-700'}>{stages[row.status]}</p>
          </div>
          {row.activationReason && <p className="text-sm text-amber-900">{row.activationReason}</p>}
          {row.orientationVideos && <p className="text-sm text-gray-700">
            Giriş videoları · {countLabel.format(row.orientationVideos.declared)} / {countLabel.format(row.orientationVideos.required)} izleme beyanı
          </p>}
          <details>
            <summary className="w-fit cursor-pointer rounded text-sm font-medium underline focus-visible:outline focus-visible:outline-2">Kayıtlı adımlar</summary>
            <ol className="mt-2 border-l border-gray-300 pl-4">
              {row.events.map(event => <li key={event.kind + ':' + (event.paymentAttempt ?? event.followUp ?? '')}
                className="grid gap-x-4 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
                <span>
                  {event.followUp && countLabel.format(event.followUp) + '. '}
                  {event.introConfirmed ? 'Tanışma teyit edildi ve ziyaret hakkı açıldı' : eventLabels[event.kind]}
                  {event.paymentAttempt && <span className="text-gray-600"> · {countLabel.format(event.paymentAttempt)}. deneme</span>}
                </span>
                {event.at ? <time className="text-gray-600" dateTime={event.at}>{dateLabel.format(new Date(event.at))}</time>
                  : <span className="text-gray-600">Kayıt zamanı bilinmiyor</span>}
                {event.scheduledFor && <p className="text-gray-700 sm:col-span-2">
                  Randevu <time dateTime={event.scheduledFor}>{dateLabel.format(new Date(event.scheduledFor))}</time>
                  {event.scheduledUntil && <> – <time dateTime={event.scheduledUntil}>{dateLabel.format(new Date(event.scheduledUntil))}</time></>}
                </p>}
                {event.note && <p className="break-words text-gray-700 sm:col-span-2">{event.note}</p>}
              </li>)}
            </ol>
          </details>
          {row.adminUserId && row.status !== 'NEW_MEMBER' && row.status !== 'MEMBER' &&
            <DirectMemberForm userId={row.adminUserId} name={row.name} groupId={groupId} onDone={() => setRevision(value => value + 1)} />}
          {(row.visitActionId || row.reviewOfferId || (row.status === 'NEW_MEMBER' && row.offerId) || row.openSupport) && <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
            {row.visitActionId && <Link className="underline" aria-label={row.name + ' · Ziyaret kaydını aç'}
              to={'/group-management?' + new URLSearchParams({
                tab: 'applications', group: groupId, section: 'applications', visit: row.visitActionId, from: 'tracking',
              })}>Ziyaret kaydını aç</Link>}
            {row.reviewOfferId && <Link className="underline"
              to={'/group-management?' + new URLSearchParams({ tab: 'orientation-review', group: groupId, review: row.reviewOfferId })}>
              {row.status === 'MEMBER' ? 'Onay kaydını aç' : 'Giriş adımlarını incele'}
            </Link>}
            {row.status === 'NEW_MEMBER' && row.offerId && <Link className="underline"
              to={'/group-management?' + new URLSearchParams({ tab: 'intro-tasks', group: groupId, task: row.offerId })}>Birebir Koordinasyonunu aç</Link>}
            {row.openSupport && <Link className="underline"
              to={'/admin/support?' + new URLSearchParams({ openFor: row.openSupport.userId })}>
              {countLabel.format(row.openSupport.count)} açık destek talebi
            </Link>}
          </div>}
        </li>)}
      </ul>}
      {(cursors.length > 0 || next) && <div className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={loading || cursors.length === 0} onClick={() => changePage(cursors.slice(0, -1))}>Önceki sayfa</Button>
        <Button variant="outline" disabled={loading || problem || !next} onClick={() => next && changePage([...cursors, next])}>Sonraki sayfa</Button>
      </div>}
  </section>;
}
