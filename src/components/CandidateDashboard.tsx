import { Marquee, Reveal } from '../shared/motion';
import { Link, useSearchParams } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { api, type MembershipOfferState } from '../api/api';
import { Button } from '../shared/Button';
import { MembershipIntroTasks } from './MembershipIntroTasks';
import { MembershipVisitTasks } from './MembershipVisitTasks';
import { OrientationReviewTasks } from './OrientationReview';
import { membershipEntryReferral } from '../utils/membershipEntry';
import { introPending } from '../utils/introGate';
import { CandidateDiscovery } from './CandidateDiscovery';
import { useAuthStore } from '../stores/authStore';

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
    if (Date.parse(appointment.endsAt) <= Date.now()) return {
      title: 'Tanışma görüşmenizin saati geçti',
      detail: visitDate.format(new Date(appointment.startsAt)) + ' için randevunuz vardı. Görüştüyseniz yönetimin onayını bekleyin; görüşemediyseniz yeni bir saat seçin.',
    };
    const hosts = appointment.hosts?.filter(Boolean).join(', ');
    return {
      title: 'Tanışma randevunuz planlandı',
      detail: (hosts ? hosts + ' ile randevunuz: ' : 'Randevunuz: ') + visitDate.format(new Date(appointment.startsAt)) + ' (İstanbul saati)',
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
  if (!visitRight) return {
    title: 'İlk adımınız: tanışma görüşmesi',
    detail: 'Size uygun saati takvimden seçin. Görüşmeyi yapıp yönetim onayladığında üyelik işlemleriniz açılır.',
  };
  if (visitRight.visit_status === 'ATTENDED') return {
    title: 'Üyelik kararı bekleniyor',
    detail: 'Ziyaretiniz doğrulandı. Yönetim veya grup başkanı üyelik kararını verdiğinde bu ekran güncellenir.',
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
  const locked = introPending(state);
  const email = useAuthStore(store => store.user?.email);
  const appointment = state.introRequest?.kabumiAppointment;
  const past = appointment?.status === 'confirmed' && Date.parse(appointment.endsAt) <= Date.now();
  const booked = appointment?.status === 'confirmed' && !past;
  const [calendar, setCalendar] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(640);
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  // Takvim kendi yüksekliğini bildirir; çerçeve ona göre uzar, içinde ayrıca kaydırma olmaz.
  useEffect(() => {
    const resize = (event: MessageEvent) => {
      if (event.origin !== 'https://kabumi.co' || event.source !== frame.current?.contentWindow) return;
      // Randevu alınır alınmaz ekran kendiliğinden yenilenir.
      if (event.data?.kabumiBooked === true) refresh.current();
      const next = event.data?.kabumiHeight;
      if (typeof next === 'number' && next > 0) setHeight(next);
    };
    window.addEventListener('message', resize);
    return () => window.removeEventListener('message', resize);
  }, []);

  // Takvimi açarken tanışma isteği de kaydedilir: yönetim adayı listesinde görür,
  // Kabumi'den gelen randevu aynı e-posta ile bu isteğe bağlanır.
  async function openCalendar() {
    setBusy(true);
    setError(false);
    try {
      if (state.introRequest?.requestedAt === null) {
        await api.requestMembershipIntroduction(membershipEntryReferral(searchParams));
      }
      setCalendar(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  // Ad ve e-posta adresin # kısmında gider; bu kısım sunucu kayıtlarına düşmez.
  const calendarUrl = 'https://kabumi.co/e4n#' + new URLSearchParams({ ad: name, eposta: email ?? '' }).toString();

  return <div className="min-h-screen text-e4n-white"><main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
    <header className="relative overflow-hidden py-2">
      <img src="/brand/hero.svg" alt="" aria-hidden="true" className="pointer-events-none absolute right-0 top-0 hidden h-full w-auto md:block" />
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-e4n-muted">Üye alanı / Başlangıç</p>
      <h1 className="mt-3 max-w-xl font-display text-4xl font-black leading-[0.95] tracking-[-0.05em] sm:text-5xl"><Reveal play={name}>{`Hoş geldin, ${name}.`}</Reveal></h1>
    </header>
    <Marquee items={['35 kişilik kapalı grup', 'Her meslekten tek temsilci', 'Haftalık toplantı']} />
    <section className={'rounded-lg border bg-e4n-surface px-5 py-6 sm:p-8 ' + (locked ? 'border-e4n-border border-l-4 border-l-e4n-red' : 'border-e4n-border')}
      aria-label="Üyelik durumunuz">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-2">
          {group && <p className="text-sm font-medium text-e4n-muted">{group}</p>}
          <h2 className="text-2xl font-bold tracking-tight">{step.title}</h2>
          <p className="text-e4n-muted">{step.detail}</p>
          {step.meetUrl && <p>Görüşme saatinde bu linkten katılacaksınız:{' '}
            <a className="break-all font-semibold underline decoration-e4n-red decoration-2 underline-offset-4"
              href={step.meetUrl} target="_blank" rel="noreferrer">{step.meetUrl}</a></p>}
          {step.action && <Link className="inline-flex min-h-10 items-center font-semibold underline decoration-e4n-red decoration-2 underline-offset-4" to="/membership">
            {step.action}
          </Link>}
          {locked && !booked && !calendar && <Button variant="brand" disabled={busy} onClick={openCalendar}>
            {busy ? 'Takvim açılıyor…' : past ? 'Yeni saat seç' : 'Tanışma saatini seç'}
          </Button>}
          {locked && booked && <p className="text-sm text-e4n-muted">
            Randevu bilgileri {email} adresine e-posta ile gönderilir; gelmediyse spam (gereksiz) klasörünü kontrol ediniz.
            Takvime eklemek, saati değiştirmek veya iptal etmek için o e-postayı kullanın.
          </p>}
          {error && <p role="alert" className="text-sm font-semibold">Takvim açılamadı. Durumu yenileyip tekrar deneyin.</p>}
        </div>
        <Button variant="quiet" disabled={busy} onClick={onRefresh}>Durumu yenile</Button>
      </div>
      {locked && calendar && !booked && <div className="-mx-5 mt-5 sm:mx-0">
        <iframe ref={frame} src={calendarUrl} title="Tanışma görüşmesi takvimi" style={{ height }}
          className="block w-full border-0 bg-white sm:rounded-xl" />
        <p className="mt-2 px-5 text-sm text-e4n-muted sm:px-0">
          Randevunuz bu ekranda görünmezse “Durumu yenile”ye basın. Takvim görünmüyorsa{' '}
          <a className="font-semibold underline" href={calendarUrl} target="_blank" rel="noreferrer">yeni sekmede açın</a>.
        </p>
      </div>}
    </section>
    <MembershipVisitTasks />
    <MembershipIntroTasks />
    <OrientationReviewTasks />
    <CandidateDiscovery locked={locked} />
  </main></div>;
}
