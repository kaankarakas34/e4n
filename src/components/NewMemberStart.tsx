import { Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { MembershipOrientation } from '../api/api';
import { Button } from '../shared/Button';
import { MembershipTrainingContribution } from './MembershipTrainingContribution';
import { MembershipBadges } from './MembershipBadges';
import { membershipIntroRoleLabels } from '../config/membershipIntroRoles';
import { meetingCalendarPath } from '../utils/calendarDates';

const dateFormat = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', weekday: 'long', day: 'numeric', month: 'long',
});
const appointmentFormat = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});
const actionClass = 'inline-flex min-h-10 items-center rounded font-semibold text-red-800 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700';

export function UpcomingMemberMeeting({ date, time }: {
  date: string | null; time: string | null;
}) {
  const label = date ? dateFormat.format(new Date(date + 'T12:00:00+03:00')) : null;
  return <section aria-label="Sonraki grup toplantısı">
    <h3 className="font-semibold text-slate-950">Sonraki grup toplantısı</h3>
    {label && date
      ? <time dateTime={time ? date + 'T' + time.slice(0, 5) + ':00+03:00' : date} className="mt-1 block text-slate-700">
          {label}{time && <span className="ml-3 tabular-nums">{time.slice(0, 5)}</span>}
        </time>
      : <p className="mt-1 text-slate-700">Takvimde yaklaşan toplantı tarihi yok.</p>}
    <a href="#my-groups" className={actionClass}>Grup sorumluları ve toplantılar</a>
  </section>;
}

export function NewMemberStart({ name, orientation, onRefresh, refreshing }: {
  name: string;
  orientation: MembershipOrientation;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const { program } = orientation;
  const watched = program?.videos.filter(video => video.declaredWatchedAt).length ?? 0;
  const meetingsReady = Boolean(program?.canStudy);
  const videosReady = Boolean(program && watched === program.videos.length);
  const rulesReady = Boolean(program?.rulesAcceptedAt);
  const readyForReview = Boolean(program?.canStudy && videosReady && rulesReady && orientation.profileCompleted);
  const trainingHref = program?.canStudy ? '/lms#orientation-training' : null;
  const firstDate = orientation.firstBirebirAt;
  const nextBirebir = orientation.nextBirebir;
  const meetingStatus = orientation.firstBirebirCompletedAt
    ? program && !meetingsReady && !nextBirebir
      ? 'İlk birebir gerçekleşti. Kalan görüşmeleri sorumlunuz sizinle planlayacak.'
      : 'İlk birebir gerçekleşti.'
    : firstDate
      ? orientation.firstBirebirAwaitingRecord
        ? 'İlk birebirin gerçekleşme kaydı bekleniyor.'
        : 'İlk birebir planlandı.'
      : orientation.assignedName
        ? 'Görüşme tarihini sorumlunuz sizinle telefonda belirleyecek.'
        : 'İlk birebir için sorumlu ataması bekleniyor.';
  const profileText = orientation.profileCompleted ? 'İş Profilini görüntüle'
    : orientation.profileStatus === 'draft' ? 'Taslağa devam et' : 'İş Profilini başlat';
  const steps = [
    {
      title: 'İlk birebirler', done: meetingsReady, detail: <>
        {meetingStatus}
        {firstDate && !orientation.firstBirebirCompletedAt && <span className="mt-1 block break-words">
          <time className="font-medium" dateTime={firstDate}>{appointmentFormat.format(new Date(firstDate))}</time>
          {orientation.firstBirebirHostName && <> · {orientation.firstBirebirHostName}</>}
          {orientation.firstBirebirId && <Link className={actionClass + ' ml-2 text-sm'} to={meetingCalendarPath(orientation.firstBirebirId, firstDate)}>
            İlk birebiri takvimde aç
          </Link>}
        </span>}
        {nextBirebir && <span className="mt-1 block break-words">
          {orientation.firstBirebirCompletedAt ? 'Sıradaki birebir' : 'Planlanan takip birebiri'}{' '}
          <time className="font-medium" dateTime={nextBirebir.startsAt}>
            {appointmentFormat.format(new Date(nextBirebir.startsAt))}
          </time> · {nextBirebir.hostName}
          {nextBirebir.id && <Link className={actionClass + ' ml-2 text-sm'} to={meetingCalendarPath(nextBirebir.id, nextBirebir.startsAt)}>
            Takip birebirini takvimde aç
          </Link>}
        </span>}
      </>,
      status: program ? `${orientation.completedBirebirs} / ${program.minimumBirebirs} görüşme` : null,
    },
    {
      title: 'İş Profili', done: orientation.profileCompleted,
      detail: orientation.profileCompleted ? 'İş Profiliniz tamamlandı.'
        : 'İşinizi, hedef müşterilerinizi ve iş birliği alanlarınızı tanıtın.',
      href: '/is-profili', action: profileText,
    },
    {
      title: 'Giriş videoları', done: videosReady,
      detail: !program ? 'Giriş programı yayımlandığında videolar burada görünecek.'
        : !program.canStudy ? 'Videolar gerekli ilk birebirler tamamlanınca açılır.'
          : null,
      status: program ? `${watched} / ${program.videos.length} video` : null,
      href: trainingHref, action: videosReady ? 'Giriş videolarını görüntüle' : 'Giriş videolarına git',
    },
    {
      title: 'Kurallar ve sorumluluklar', done: rulesReady,
      detail: rulesReady ? 'Kuralları ve üye sorumluluklarını kabul ettiniz.'
        : videosReady ? 'Kuralları okuyup kabul edin.' : 'Kabul adımı giriş videoları tamamlandığında açılır.',
      href: !rulesReady && videosReady && meetingsReady ? '/lms#orientation-rules' : null, action: 'Kuralları incele',
    },
  ];

  return <section aria-labelledby="new-member-heading" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 border-b border-slate-200 px-5 py-6 sm:px-8">
      <div className="min-w-0">
        <p className="break-words text-sm font-semibold text-red-800">{orientation.groupName}</p>
        <h1 id="new-member-heading" className="mt-1 break-words text-2xl font-bold tracking-tight text-slate-950 sm:text-4xl">Hoş geldiniz, {name}</h1>
      </div>
      <Button variant="outline" disabled={refreshing} onClick={onRefresh}>Durumu yenile</Button>
    </header>
    <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <aside aria-label="Grup bilgileri" className="grid min-w-0 gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:grid-cols-2 sm:px-8 lg:col-start-2 lg:row-start-1 lg:content-start lg:grid-cols-1 lg:border-b-0 lg:border-l lg:py-6">
        <div>
          <h2 className="font-semibold text-slate-950">İlk görüşme sorumlusu</h2>
          <p className="mt-1 break-words text-slate-700">{orientation.assignedName ?? 'Atama bekleniyor'}</p>
          {orientation.assignedRole && <p className="mt-1 text-sm text-slate-700">{membershipIntroRoleLabels[orientation.assignedRole]}</p>}
          {orientation.assignedRole === 'COORDINATOR' && <Link className={actionClass + ' text-sm'} to="/rehber#birebir-koordinatoru">
            Birebir koordinatörünün görevleri
          </Link>}
        </div>
        <div className="border-t border-slate-200 pt-3 sm:border-t-0 sm:pt-0 lg:border-t lg:pt-4">
          <UpcomingMemberMeeting date={orientation.nextGroupDate} time={orientation.nextGroupTime} />
        </div>
        <MembershipTrainingContribution contribution={orientation.trainingContribution} className="sm:col-span-2 lg:col-span-1" />
        <MembershipBadges badges={orientation.badges} className="sm:col-span-2 lg:col-span-1" />
      </aside>
      <div className="min-w-0 px-5 py-6 sm:px-8 lg:col-start-1 lg:row-start-1">
        <h2 className="text-xl font-bold text-slate-950">Yeni Üye adımları</h2>
        <ul className="mt-3 divide-y divide-slate-200">
          {steps.map(step => <li key={step.title} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3 py-3">
            <span aria-hidden="true" className={`mt-1 grid size-5 place-items-center rounded-full border ${step.done
              ? 'border-green-700 bg-green-50 text-green-800' : 'border-slate-400'}`}>
              {step.done && <Check size={14} />}
            </span>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="font-semibold text-slate-950">{step.title}</h3>
                <span className="text-sm tabular-nums text-slate-600">{step.done ? 'Tamamlandı' : step.status ?? 'Bekliyor'}</span>
              </div>
              {step.detail && <p className="mt-1 text-sm text-slate-700">{step.detail}</p>}
              {step.href && <Link className={actionClass + ' text-sm'} to={step.href}>{step.action}</Link>}
            </div>
          </li>)}
        </ul>
        <section className="mt-2 rounded-md border-l-2 border-red-700 bg-slate-50 px-4 py-3" aria-label="Başkan onayı">
          <h3 className="font-semibold text-slate-950">Başkan onayı</h3>
          <p className="mt-1 text-sm text-slate-700" role="status">{readyForReview
            ? 'Adımlarınız tamamlandı. Başkan değerlendirmesi bekleniyor.'
            : 'Başkan, adımlarınız tamamlandığında Normal Üye geçişinizi değerlendirecek.'}</p>
        </section>
      </div>
    </div>
  </section>;
}
