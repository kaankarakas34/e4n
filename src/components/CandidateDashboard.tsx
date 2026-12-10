import { Link, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { api, type MembershipOfferState } from '../api/api';
import { Button } from '../shared/Button';
import { MembershipIntroTasks } from './MembershipIntroTasks';
import { MembershipVisitTasks } from './MembershipVisitTasks';
import { OrientationReviewTasks } from './OrientationReview';
import { membershipEntryReferral } from '../utils/membershipEntry';

type CandidateOffer = Extract<MembershipOfferState, { mode: 'offer' }>;
const visitDate = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

function nextStep({ offer, visitRight, offerClosed, introRequest, blockedPayment, pendingPayment, failedInvoiceId, checkoutPaused }: CandidateOffer) {
  if (blockedPayment || offer?.activation_status === 'BLOCKED') return {
    title: 'Üyelik açılışı inceleniyor',
    detail: 'Ödemeniz doğrulandı. Grup üyeliğinizin açılması için yönetimin incelemesi bekleniyor.',
    action: 'Üyelik durumunu aç',
  };
  if (pendingPayment) return {
    title: 'Ödeme sonucu bekleniyor',
    detail: 'Başlattığınız ödemenin durumunu üyelik ekranından takip edebilirsiniz.',
    action: 'Ödeme durumunu aç',
  };
  if (checkoutPaused && offer && !offer.activation_status) return {
    title: 'Üyelik ödemelerine ara verildi',
    detail: 'Üyelik teklifinizi inceleyebilir ve ödeme durumu için ekranı yenileyebilirsiniz.',
    action: 'Üyelik teklifini aç',
  };
  if (failedInvoiceId) return {
    title: 'Ödeme tamamlanmadı',
    detail: 'Ödeme sağlayıcısı önceki işlemi başarısız olarak doğruladı. Üyelik ekranından yeniden deneyebilirsiniz.',
    action: 'Üyelik teklifini aç',
  };
  if (offer) return offer.accepted_at ? {
    title: 'Teklif koşullarını kabul ettiniz',
    detail: 'Paket seçimini ve mevcut ödeme işleminizi üyelik ekranından açabilirsiniz.',
    action: 'Teklif ve ödeme durumunu aç',
  } : {
    title: 'Üyelik teklifiniz hazır',
    detail: 'Paket seçimine geçmek için grup üyeliği koşullarını inceleyip kabul edin.',
    action: 'Teklifi incele',
  };
  if (offerClosed) return {
    title: 'Üyelik teklifiniz kapandı',
    detail: 'Grup başkanı yeni bir teklif gönderirse üyelik ekranınızda görünecek.',
    action: 'Üyelik durumunu aç',
  };
  if (!visitRight && introRequest?.kabumiAppointment) {
    const appointment = introRequest.kabumiAppointment;
    if (appointment.status === 'cancelled') return {
      title: 'Tanışma randevunuz iptal edildi',
      detail: 'Kabumi bağlantısından yeniden tarih seçebilirsiniz.',
    };
    return {
      title: 'Tanışma randevunuz planlandı',
      detail: visitDate.format(new Date(appointment.startsAt)) + ' – ' + visitDate.format(new Date(appointment.endsAt)) + ' · İstanbul saati',
      meetUrl: appointment.meetUrl,
    };
  }
  if (!visitRight && introRequest?.localAppointment) {
    const { startsAt, endsAt } = introRequest.localAppointment;
    return {
      title: 'Tanışma randevunuz planlandı',
      detail: visitDate.format(new Date(startsAt)) + ' – ' + visitDate.format(new Date(endsAt)) + ' · İstanbul saati · Yerel deneme',
    };
  }
  if (!visitRight && introRequest?.requestedAt) return {
    title: 'Tanışma isteğiniz kaydedildi',
    detail: 'Tanışma görüşmesi ve ziyaret hakkı için yönetimin bilgilendirmesini bekleyin.',
  };
  if (!visitRight && introRequest) return {
    title: 'Tanışma isteği gönderin',
    detail: 'İsteğiniz yönetimin listesine düşer. Tanışma görüşmesinden sonra grup ziyareti için yönlendirilirsiniz.',
  };
  if (!visitRight) return {
    title: 'Tanışma ve ziyaret hakkı bekleniyor',
    detail: 'Grup başkanı veya admin tanışmayı doğrulayıp ziyaret hakkı açtığında grup toplantısının tarihini seçebilirsiniz.',
  };
  if (visitRight.visit_status === 'ATTENDED') return {
    title: 'Grup başkanının kararı bekleniyor',
    detail: 'Ziyaretiniz doğrulandı. Grup başkanı üyelik kararını verdiğinde bu ekran güncellenir.',
  };
  if (visitRight.visit_status === 'NO_SHOW') return {
    title: 'Ziyarete katılmadınız',
    detail: 'Yeniden ziyaret için grup sorumlunuza ulaşabilirsiniz.',
  };
  if (visitRight.booked_date) {
    const time = visitRight.visited_at ? Date.parse(visitRight.visited_at) : NaN;
    return {
      title: time <= Date.now() ? 'Ziyaret doğrulaması bekleniyor' : 'Ziyaretiniz planlandı',
      detail: Number.isFinite(time) ? visitDate.format(time) : 'Ziyaret tarihini üyelik ekranından açabilirsiniz.',
      action: 'Ziyaret kaydını aç',
    };
  }
  return visitRight.dates.length ? {
    title: visitRight.last_closed_visit_id ? 'Yeni ziyaret tarihinizi seçin' : 'Ziyaret tarihinizi seçin',
    detail: 'Size atanan grubun toplantı takvimi üyelik ekranında.',
    action: 'Ziyaret tarihi seç',
  } : {
    title: 'Grup toplantısının tarihi bekleniyor',
    detail: 'Grup takvimi açıldığında ziyaret tarihini seçebilirsiniz.',
  };
}

export function CandidateDashboard({ name, state, onRefresh }: {
  name: string; state: CandidateOffer; onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [searchParams] = useSearchParams();
  const step = nextStep(state);
  const group = state.blockedPayment?.groupName ?? state.pendingPayment?.groupName ?? state.offer?.group_name ?? state.visitRight?.group_name;
  const canRequest = !state.blockedPayment && !state.pendingPayment && !state.offer && !state.offerClosed
    && !state.visitRight && state.introRequest?.requestedAt === null;

  async function requestIntroduction() {
    setBusy(true);
    setError(false);
    try {
      await api.requestMembershipIntroduction(membershipEntryReferral(searchParams));
      onRefresh();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
    <header>
      <h1 className="text-3xl font-bold tracking-tight text-gray-900">Hoş geldiniz, {name}</h1>
    </header>
    <section className="rounded-xl border border-gray-200 bg-white px-5 py-6 sm:p-7" aria-label="Üyelik durumunuz">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-2">
          {group && <p className="text-sm font-medium text-gray-600">{group}</p>}
          <h2 className="text-2xl font-bold text-gray-900">{step.title}</h2>
          <p className="text-gray-700">{step.detail}</p>
          {step.meetUrl && <a className="inline-flex min-h-10 items-center font-semibold text-indigo-700 underline"
            href={step.meetUrl} target="_blank" rel="noreferrer">Google Meet görüşmesine katıl</a>}
          {step.action && <Link className="inline-flex min-h-10 items-center font-semibold text-indigo-700 underline" to="/membership">
            {step.action}
          </Link>}
          {canRequest && <Button disabled={busy} onClick={requestIntroduction}>
            {busy ? 'İstek kaydediliyor…' : 'Tanışma isteği gönder'}
          </Button>}
          {error && <p role="alert" className="text-sm text-red-800">Tanışma isteği kaydedilemedi. Durumu yenileyip tekrar deneyin.</p>}
        </div>
        <Button variant="outline" disabled={busy} onClick={onRefresh}>Durumu yenile</Button>
      </div>
    </section>
    <MembershipVisitTasks />
    <MembershipIntroTasks />
    <OrientationReviewTasks />
    <nav aria-label="E4N’yi keşfet" className="flex flex-wrap gap-x-6 gap-y-2 border-t border-gray-200 pt-4">
      <Link className="py-2 font-medium text-indigo-700 underline" to="/e4n-nedir">E4N nedir?</Link>
      <Link className="py-2 font-medium text-indigo-700 underline" to="/etkinlikler">Herkese açık etkinlikler</Link>
      <Link className="py-2 font-medium text-indigo-700 underline" to="/topluluklarimiz">Toplulukları keşfet</Link>
      <Link className="py-2 font-medium text-indigo-700 underline" to="/rehber">Çalışma rehberi</Link>
    </nav>
  </main>;
}
