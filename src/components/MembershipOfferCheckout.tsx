import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type MembershipOffer, type MembershipPaymentSummary, type MembershipVisitRight, type OfferPlan, type PendingMembershipPayment } from '../api/api';
import { Button } from '../shared/Button';
import { PaymentModal } from './PaymentModal';

const planLabels: Record<OfferPlan, string> = {
  '4_MONTHS': '4 aylık üyelik',
  '8_MONTHS': '8 aylık üyelik',
  '12_MONTHS': '12 aylık üyelik',
};
const plans: OfferPlan[] = ['4_MONTHS', '8_MONTHS', '12_MONTHS'];
const currency = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const membershipTime = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

const dayLabel = (date: string) => new Date(date + 'T12:00:00+03:00')
  .toLocaleDateString('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' });

function MembershipVisitBooking({ right, onUpdated }: { right: MembershipVisitRight; onUpdated: () => void }) {
  const dateInputId = useId();
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const book = async () => {
    if (!right.dates.includes(date) || !right.meeting_time || busy || error) return;
    setBusy(true);
    try {
      await api.bookMembershipVisit(right.id, date, right.meeting_time, right.last_closed_visit_id);
      onUpdated();
    } catch (failure) {
      const conflict = failure instanceof Error && 'status' in failure && failure.status === 409;
      setError(conflict
        ? 'Seçtiğiniz tarih veya saat artık geçerli olmayabilir. Güncel ziyaret bilgilerini kontrol edin.'
        : 'Ziyaret sonucu doğrulanamadı. Güncel durumu kontrol etmek için listeyi yenileyin.');
    } finally {
      setBusy(false);
    }
  };
  const booked = right.visited_at
    ? new Date(right.visited_at).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul' })
    : right.booked_date ? dayLabel(right.booked_date) : '';
  return <section className="space-y-4" aria-label="Ziyaret hakkı">
    <h2 className="text-xl font-semibold">{right.group_name}</h2>
    {!right.booked_date && right.last_closed_visit_id && <p>
      {right.last_closed_visit_status === 'NO_SHOW' ? 'Önceki ziyarette katılım kaydedilmedi.' : 'Önceki ziyaret iptal edildi.'}
      {' '}Yeni bir tarih seçebilirsiniz.
    </p>}
    {right.booked_date ? (
      <>
        <p>Ziyaret tarihi {booked}</p>
        <p>{right.visit_status === 'ATTENDED'
          ? 'Ziyaretiniz doğrulandı. Yönetimin veya grup başkanının üyelik kararını bekliyorsunuz.'
          : right.visit_status === 'NO_SHOW'
            ? 'Katılım gerçekleşmedi. Yeni ziyaret için grup sorumlunuza ulaşın.'
            : 'Ziyaret tarihiniz kaydedildi.'}</p>
      </>
    ) : error ? (
      <p role="alert">{error}</p>
    ) : right.dates.length && right.meeting_time ? (
      <>
        <div>
          <label htmlFor={dateInputId}>Ziyaret tarihi</label>
          <select id={dateInputId} className="mt-1 block w-full rounded border p-2" value={date}
            disabled={busy} onChange={event => setDate(event.target.value)}>
            <option value="">Tarih seçin</option>
            {right.dates.map(day => <option key={day} value={day}>{dayLabel(day)} · {right.meeting_time?.slice(0, 5)}</option>)}
          </select>
        </div>
        <Button disabled={!date || busy} onClick={book}>{busy ? 'Ziyaret kaydediliyor…' : 'Ziyareti kaydet'}</Button>
      </>
    ) : <p>Bu grup için henüz seçilebilir toplantı tarihi yok.</p>}
    {!right.booked_date && <div><Button variant="outline" disabled={busy} onClick={onUpdated}>Ziyaret bilgilerini yenile</Button></div>}
  </section>;
}

function PendingPaymentStatus({ payment, userId, onUpdated }: {
  payment: PendingMembershipPayment;
  userId: string;
  onUpdated: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);

  async function checkStatus() {
    if (checking) return;
    setChecking(true);
    setMessage(null);
    setError(false);
    try {
      const result = await api.getPaymentStatus(payment.invoiceId, undefined, userId);
      if (result.action_type !== 'membership' || Math.round(result.amount * 100) !== Math.round(payment.amount * 100)) {
        throw new Error('Ödeme eşleşmedi.');
      }
      if (result.status === 'PENDING' && result.paymentVerified !== true) {
        setMessage('Ödeme sağlayıcısı işlemin sonucunu henüz doğrulamadı.');
      } else {
        onUpdated();
      }
    } catch {
      setError(true);
    } finally {
      setChecking(false);
    }
  }

  return <section aria-labelledby="pending-membership-payment" className="space-y-3 rounded border p-4">
    <h2 id="pending-membership-payment" className="text-xl font-semibold">Ödeme sonucu bekleniyor</h2>
    <p>{payment.groupName} · {planLabels[payment.plan]} · {currency.format(payment.amount)}</p>
    <Button disabled={checking} onClick={payment.canCheck ? checkStatus : onUpdated}>
      {payment.canCheck ? (checking ? 'Ödeme kontrol ediliyor…' : 'Ödeme durumunu kontrol et') : 'Üyelik durumunu yenile'}
    </Button>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">Ödeme sonucu kontrol edilemedi. Biraz sonra tekrar deneyin.</p>}
  </section>;
}

function BlockedPaymentStatus({ payment, onUpdated }: { payment: MembershipPaymentSummary; onUpdated: () => void }) {
  return <section aria-labelledby="blocked-membership-payment" className="space-y-3 rounded border p-4">
    <h2 id="blocked-membership-payment" className="text-xl font-semibold">Üyelik açılışı inceleniyor</h2>
    <p>Ödemeniz doğrulandı. Grup üyeliğinizin açılması için yönetimin incelemesi bekleniyor.</p>
    <p>{payment.groupName} · {planLabels[payment.plan]} · {currency.format(payment.amount)}</p>
    <p className="break-all"><span className="font-medium">Ödeme referansı</span> {payment.invoiceId}</p>
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={onUpdated}>Üyelik durumunu yenile</Button>
      <Link className="inline-flex min-h-10 items-center font-medium text-indigo-700 underline" to="/support">Destek taleplerini aç</Link>
    </div>
  </section>;
}

export function MembershipOfferCheckout({ offer, visitRight, offerClosed, blockedPayment, pendingPayment, failedInvoiceId, checkoutPaused, userId, onUpdated }: {
  offer: MembershipOffer | null;
  visitRight: MembershipVisitRight | null;
  offerClosed?: true;
  blockedPayment?: MembershipPaymentSummary;
  pendingPayment?: PendingMembershipPayment;
  failedInvoiceId?: string;
  checkoutPaused?: true;
  userId: string;
  onUpdated: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acceptanceUnconfirmed, setAcceptanceUnconfirmed] = useState(false);
  const [plan, setPlan] = useState<OfferPlan | null>(null);
  const accept = async () => {
    if (!offer || !confirmed || busy || acceptanceUnconfirmed) return;
    setBusy(true);
    try {
      await api.acceptMembershipOffer(offer.id, offer.terms_version);
      onUpdated();
    } catch {
      setAcceptanceUnconfirmed(true);
    } finally {
      setBusy(false);
    }
  };

  return <main className="max-w-3xl mx-auto space-y-6 p-8">
    <h1 className="text-2xl font-bold">Grup üyeliği</h1>
    <Link className="inline-flex min-h-10 items-center font-medium text-indigo-700 underline" to="/membership-records">Üyelik ve ödeme kayıtlarım</Link>
    {blockedPayment ? <BlockedPaymentStatus payment={blockedPayment} onUpdated={onUpdated} />
      : pendingPayment ? <PendingPaymentStatus key={pendingPayment.invoiceId} payment={pendingPayment}
      userId={userId} onUpdated={onUpdated} /> : !offer ? (
      offerClosed ? <div className="space-y-3">
        <p>Üyelik teklifiniz kapandı. Grup başkanı yeni bir teklif gönderirse burada görünecek.</p>
        <Button variant="outline" onClick={onUpdated}>Teklif durumunu yenile</Button>
      </div>
        : visitRight ? <MembershipVisitBooking right={visitRight} onUpdated={onUpdated} />
        : <p>Grup başkanı veya admin ziyaret hakkı açtığında grubunuzu ve toplantı tarihlerini burada göreceksiniz.</p>
    ) : (
      <>
        <h2 className="text-xl font-semibold">{offer.group_name}</h2>
        {!offer.activation_status && <div className="space-y-1 text-sm text-gray-700">
          <p>Teklif bitişi <time dateTime={offer.expires_at}>{membershipTime.format(new Date(offer.expires_at))}</time> · İstanbul saati</p>
          {offer.accepted_at && <p>
            Koşulların kabulü <time dateTime={offer.accepted_at}>{membershipTime.format(new Date(offer.accepted_at))}</time> · İstanbul saati
          </p>}
        </div>}
        {checkoutPaused && !offer.activation_status && <div className="space-y-2 rounded border p-4">
          <p role="status">Yeni üyelik ödemelerine geçici olarak ara verildi.</p>
          <Button variant="outline" onClick={onUpdated}>Ödeme durumunu yenile</Button>
        </div>}
        {offer.activation_status === 'NEW_MEMBER' ? <div className="space-y-2">
            <p role="status">Grup üyeliğiniz başladı.</p>
            <Link className="inline-flex min-h-10 items-center font-semibold text-indigo-700 underline" to="/dashboard">
              Üye ana sayfasını aç
            </Link>
          </div>
          : offer.activation_status === 'BLOCKED' ? <p>Ödemeniz doğrulandı. Grup üyeliğinizin açılması yönetim incelemesinde.</p>
            : !offer.accepted_at ? (
              <div className="space-y-4">
                <h3 className="font-semibold">Üyelik koşulları</h3>
                <div className="whitespace-pre-wrap rounded border p-4">{offer.terms_text}</div>
                <label className="flex items-center gap-3">
                  <input type="checkbox" checked={confirmed} disabled={busy || acceptanceUnconfirmed}
                    onChange={event => setConfirmed(event.target.checked)} />
                  Üyelik koşullarını okudum ve kabul ediyorum.
                </label>
                {acceptanceUnconfirmed ? <>
                  <p role="alert">Koşul kabulünün sonucu doğrulanamadı. Güncel üyelik durumunu kontrol edin.</p>
                  <Button variant="outline" onClick={onUpdated}>Üyelik durumunu yenile</Button>
                </> : <Button disabled={!confirmed || busy} onClick={accept}>
                  {busy ? 'Kabul kaydediliyor…' : 'Koşulları kabul et'}
                </Button>}
              </div>
            ) : checkoutPaused ? null : (
              <>
                {failedInvoiceId && <p role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-amber-950">
                  Ödeme sağlayıcısı önceki işlemi başarısız olarak doğruladı. Paketinizi seçip yeniden deneyebilirsiniz.
                </p>}
                <ul className="divide-y">
                  {plans.map(option => (
                    <li key={option} className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <span>{planLabels[option]} · {currency.format(Math.round(offer.prices[option] / 1.2))} + KDV
                        <span className="block text-sm text-gray-600">KDV dahil {currency.format(offer.prices[option])}</span></span>
                      <Button onClick={() => setPlan(option)}>Seç ve öde</Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
        {plan && !checkoutPaused && !offer.activation_status && offer.accepted_at && (
          <PaymentModal key={plan} isOpen onClose={() => { setPlan(null); onUpdated(); }} planTitle={planLabels[plan]}
            amount={offer.prices[plan]} onSuccess={onUpdated} failedInvoiceId={failedInvoiceId} isMembership
            action={{ type: 'membership', data: { offer_id: offer.id, user_id: userId, plan } }} />
        )}
      </>
    )}
  </main>;
}
