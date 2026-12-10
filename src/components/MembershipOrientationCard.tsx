import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api, type MembershipOrientation } from '../api/api';
import { Button } from '../shared/Button';
import { MembershipDegree } from './MembershipDegree';
import { EducationVideoPlayer } from './lms/EducationVideoPlayer';

const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

function AcceptedOrientationRecord({ program, acceptedAt }: {
  program: NonNullable<MembershipOrientation['program']>;
  acceptedAt: string;
}) {
  return <details className="space-y-3 border-t border-slate-200 pt-4">
    <summary className="w-fit cursor-pointer rounded font-semibold underline focus-visible:outline focus-visible:outline-2">
      Kabul kaydını aç
    </summary>
    <p className="text-sm text-slate-700">
      Sürüm {program.version} · <time dateTime={acceptedAt}>{dateLabel.format(new Date(acceptedAt))}</time>
    </p>
    {program.rulesText && <section aria-label="Kabul edilen kurallar ve sorumluluklar">
      <h3 className="font-semibold">Kabul edilen kurallar ve sorumluluklar</h3>
      <p className="mt-2 whitespace-pre-wrap break-words text-slate-700">{program.rulesText}</p>
    </section>}
    <section aria-label="Video izleme beyanları">
      <h3 className="font-semibold">Video izleme beyanları</h3>
      <ul className="mt-2 space-y-2">
        {program.videos.map(video => <li key={video.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
          <span className="min-w-0 break-words">{video.title}</span>
          {video.declaredWatchedAt && <time className="text-sm text-slate-700" dateTime={video.declaredWatchedAt}>
            {dateLabel.format(new Date(video.declaredWatchedAt))}
          </time>}
        </li>)}
      </ul>
    </section>
  </details>;
}

function actionError(error: unknown, fallback: string) {
  if (error instanceof Error) {
    try {
      const body = JSON.parse(error.message);
      if (typeof body.error === 'string') return body.error;
    } catch { /* Fall back to a short message. */ }
  }
  return fallback;
}

export function MembershipOrientationCard({ userId, view }: {
  userId: string; view: 'lms' | 'profile';
}) {
  const { hash, key } = useLocation();
  const training = useRef<HTMLElement>(null);
  const rules = useRef<HTMLElement>(null);
  const [orientation, setOrientation] = useState<MembershipOrientation | null>(null);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rulesConfirmed, setRulesConfirmed] = useState(false);
  const hasTraining = !!orientation && (orientation.status !== 'MEMBER' || Boolean(orientation.program?.rulesAcceptedAt));
  const showRuleTarget = hash === '#orientation-rules' && !!orientation?.program?.rulesText
    && orientation.program.canStudy && !orientation.program.rulesAcceptedAt;

  useEffect(() => {
    if (view !== 'lms' || !hasTraining) return;
    const target = showRuleTarget ? rules.current
      : hash === '#orientation-training' || hash === '#orientation-rules' ? training.current : null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }, [view, hash, key, hasTraining, showRuleTarget]);

  useEffect(() => {
    let current = true;
    api.getMembershipOrientation(userId).then(data => {
      if (current) {
        setOrientation(data.orientation);
      }
    }).catch(error => {
      if (current) setError(actionError(error, 'Yeni Üye adımları yüklenemedi.'));
    });
    return () => { current = false; };
  }, [userId, retry]);

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      setRetry(value => value + 1);
    } catch (failure) {
      setError(actionError(failure, 'Giriş eğitimi kaydedilemedi.'));
    } finally {
      setBusy(false);
    }
  };

  if (!orientation) {
    if (view === 'profile') return null;
    return error ? <div className="mb-6 rounded border bg-white p-4" role="alert">
      <p>{error}</p>
      <Button variant="outline" onClick={() => { setError(null); setRetry(value => value + 1); }}>Tekrar dene</Button>
    </div> : null;
  }
  if (view === 'profile') return <MembershipDegree degreeId={orientation.degree}
    trainingContribution={orientation.trainingContribution} badges={orientation.badges} compact />;
  const { program } = orientation;
  const finished = orientation.status === 'MEMBER';
  if (finished && !program?.rulesAcceptedAt) return null;
  const profileAction = orientation.profileCompleted ? 'İş Profilini görüntüle'
    : orientation.profileStatus === 'draft' ? 'İş Profili taslağına devam et' : 'İş Profilini başlat';
  const confirmed = program?.videos.filter(video => video.declaredWatchedAt).length ?? 0;

  return <section id="orientation-training" ref={training} tabIndex={-1} className="mb-6 scroll-mt-24 space-y-5 rounded-xl border bg-white p-6"
    aria-label={finished ? 'Giriş eğitimi kabul kaydı' : 'Yeni Üye giriş eğitimi'}>
    <header>
      <h2 className="text-2xl font-bold">{finished ? 'Giriş eğitimi kaydım' : 'Giriş eğitimleri'}</h2>
      <p className="text-gray-700">{orientation.groupName}</p>
    </header>
    {!program ? <p>Yönetim giriş eğitimlerini yayımladığında burada görünecek.</p> : (
      <div className="space-y-4">
        {!finished && <p>İlk birebirler {orientation.completedBirebirs}/{program.minimumBirebirs} · Giriş videoları {confirmed}/{program.videos.length}</p>}
        {program.rulesAcceptedAt ? <>
          <div role="status" className="space-y-1">
            <p>Giriş eğitimi ve kural kabulü tamamlandı.</p>
            {!finished && program.canStudy && orientation.profileCompleted && <p>Başkan değerlendirmesi bekleniyor.</p>}
            {!finished && !orientation.profileCompleted && <Link className="font-semibold underline" to="/is-profili">{profileAction}</Link>}
            {!finished && !program.canStudy && orientation.profileCompleted && <p>İlk birebir adımlarınızı kontrol edin.</p>}
          </div>
          <AcceptedOrientationRecord program={program} acceptedAt={program.rulesAcceptedAt} />
        </>
          : !program.canStudy ? <p>Giriş videolarını açmak için gerekli ilk birebirleri tamamlayın.</p>
            : (
              <>
                <ul className="divide-y">
                  {program.videos.map(video => <li key={video.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 break-words">
                        <p className="font-medium">{video.title}</p>
                        <p className="text-sm text-gray-600">{video.courseTitle} · {video.lessonTitle}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        {video.url && <a href={video.url} target="_blank" rel="noopener noreferrer" className="underline">Videoyu aç</a>}
                        {video.declaredWatchedAt ? <span>İzlendi</span> :
                          <Button variant="outline" disabled={busy} onClick={() => run(() => api.confirmOrientationVideo(video.id, program.version))}>Videoyu izledim</Button>}
                      </div>
                    </div>
                    {video.playback && <EducationVideoPlayer title={video.title} playback={video.playback} />}
                  </li>)}
                </ul>
                {program.rulesText && <section id="orientation-rules" ref={rules} tabIndex={-1}
                  className="scroll-mt-24 space-y-3" aria-label="Grup kuralları ve sorumluluklar">
                  <h3 className="font-bold">Kurallar ve üye sorumlulukları</h3>
                  <p className="whitespace-pre-wrap break-words rounded border p-3">{program.rulesText}</p>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={rulesConfirmed} onChange={event => setRulesConfirmed(event.target.checked)} />
                    Kuralları ve sorumlulukları okudum, kabul ediyorum.
                  </label>
                  <Button disabled={!rulesConfirmed || busy} onClick={() => run(() => api.acceptOrientationRules(program.version))}>Kuralları kabul et</Button>
                </section>}
              </>
            )}
      </div>
    )}
    {error && <p role="alert">{error}</p>}
  </section>;
}
