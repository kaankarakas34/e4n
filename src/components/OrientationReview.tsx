import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type OrientationReviewDetail, type OrientationReviewPage } from '../api/api';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';

const groupUrl = (params: Record<string, string>) => '/group-management?' + new URLSearchParams(params);
const dateLabel = (date: string) => new Date(date).toLocaleString('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});
const profileStatusLabels = { not_started: 'Başlanmadı', draft: 'Taslak', completed: 'Tamamlandı' } as const;

export function OrientationReviewTasks({ groupId }: { groupId?: string }) {
  const ownerId = useAuthStore(state => state.user?.id);
  if (!ownerId) return null;
  return <OrientationReviewTaskList key={ownerId + ':' + (groupId ?? '')} groupId={groupId} />;
}

function OrientationReviewTaskList({ groupId }: { groupId?: string }) {
  const [page, setPage] = useState<OrientationReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'reload' | 'retry' | null>(null);
  const [query, setQuery] = useState<{ after: string | null }>({ after: null });
  const [addedId, setAddedId] = useState<string | null>(null);
  const addedReview = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const { after } = query;
    let current = true;
    api.getOrientationReviews(groupId, after).then(data => {
      if (!current) return;
      setPage(previous => after && previous?.enabled && data.enabled
        ? { ...data, reviews: [...previous.reviews, ...data.reviews] }
        : data);
      if (after) setAddedId(data.reviews[0]?.id ?? null);
    }).catch((failure: unknown) => {
      if (!current) return;
      const status = failure instanceof Error && 'status' in failure ? failure.status : null;
      if (status === 401 || status === 403) setPage(null);
      setError(status === 400 && after ? 'reload' : 'retry');
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [groupId, query]);

  useEffect(() => { if (addedId) addedReview.current?.focus(); }, [addedId]);

  function load(after: string | null) {
    if (loading) return;
    setAddedId(null);
    setLoading(true);
    setError(null);
    setQuery({ after });
  }

  const tasks = page?.reviews ?? [];
  if (page?.enabled === false || (!groupId && !tasks.length)) return null;
  return <section className="mb-6 rounded-xl border bg-white p-5" aria-label="Yeni Üye değerlendirme görevleri">
    <h2 className="text-lg font-bold">Yeni Üye değerlendirme görevleri</h2>
    {loading && <p role="status">Değerlendirme görevleri yükleniyor…</p>}
    {error && <div className="mt-2 space-y-2" role="alert">
      <p>{error === 'reload' ? 'Değerlendirme listesi değişti. Listeyi baştan yükleyin.'
        : 'Değerlendirme görevleri yüklenemedi.'}</p>
      <Button variant="outline" onClick={() => load(error === 'reload' ? null : query.after)}>
        {error === 'reload' ? 'Listeyi baştan yükle' : 'Tekrar dene'}
      </Button>
    </div>}
    {page?.enabled && !loading && !error && !tasks.length && <p>Bekleyen değerlendirme görevi yok.</p>}
    {tasks.length > 0 && <ul className="divide-y" aria-busy={loading}>
      {tasks.map(task => <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0 break-words">
          <p className="font-semibold">{task.member_name}</p><p className="text-sm text-gray-600">{task.group_name}</p>
        </div>
        <Link className="font-semibold underline" ref={task.id === addedId ? addedReview : undefined}
          to={groupUrl({ tab: 'orientation-review', group: task.group_id, review: task.id })}>Üyeliği değerlendir</Link>
      </li>)}
    </ul>}
    {page?.next && !error && <Button className="mt-3" variant="outline" disabled={loading} onClick={() => load(page.next)}>
      Daha fazla değerlendirme göster
    </Button>}
  </section>;
}

export function OrientationReviewPanel({ id }: { id: string }) {
  const [review, setReview] = useState<OrientationReviewDetail | null>(null);
  const [feedbackReviewed, setFeedbackReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    api.getOrientationReview(id).then(result => { if (current) setReview(result); })
      .catch(() => { if (current) setError('Bu üye değerlendirmesine erişilemiyor.'); });
    return () => { current = false; };
  }, [id, reload]);

  function refreshReview() {
    setFeedbackReviewed(false);
    setReview(null);
    setError('');
    setReload(value => value + 1);
  }

  async function approve() {
    if (!review?.evidence.ready || !review.reviewRevision || !feedbackReviewed || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.approveOrientationReview(id, review.reviewRevision);
      const saved = await api.getOrientationReview(id).catch(() => null);
      setReview(saved);
      if (!saved) setError('Onay kaydedildi. Değerlendirme kaydı yeniden yüklenemedi.');
    } catch (failure: unknown) {
      setFeedbackReviewed(false);
      const current = await api.getOrientationReview(id).catch(() => null);
      setReview(current);
      if (!current?.approvedAt) {
        const changed = failure instanceof Error && 'status' in failure && failure.status === 409;
        setError(changed && current
          ? 'Değerlendirme bilgileri değişti. Güncel kaydı inceleyip tekrar teyit edin.'
          : 'Onay kaydedilemedi. Güncel koşulları kontrol edin.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!review) return <section className="mx-auto max-w-3xl p-6">
    <Link className="underline" to="/group-management">Grup yönetimine dön</Link>
    {error ? <div className="mt-3 space-y-2">
      <p role="alert">{error}</p>
      <Button variant="outline" onClick={refreshReview}>
        Değerlendirmeyi yeniden yükle
      </Button>
    </div> : <p role="status">Üye değerlendirmesi yükleniyor.</p>}
  </section>;

  const { evidence } = review;
  const feedbackContacts = new Map(review.feedbackContacts?.map(contact => [contact.id, contact]));
  const watchedCount = evidence.videos.filter(video => video.declaredWatchedAt).length;
  const profileStatus = evidence.profileStatus ?? (evidence.profileCompleted ? 'completed' : 'not_started');
  const missingSteps = [
    !evidence.firstBirebirCompletedAt && 'İlk birebirin gerçekleşme kaydı',
    evidence.minimumBirebirs !== null && evidence.partners.length < evidence.minimumBirebirs && 'Zorunlu birebir sayısı',
    !evidence.profileCompleted && 'İş Profilinin tamamlanması',
    evidence.minimumBirebirs === null && 'Giriş programı',
    watchedCount < evidence.videos.length && (evidence.videos.length - watchedCount) + ' giriş videosunun izleme beyanı',
    evidence.minimumBirebirs !== null && !evidence.rulesAcceptedAt && 'Kural kabulü',
  ].filter((step): step is string => typeof step === 'string');
  return <section className="mx-auto max-w-3xl space-y-5 p-6" aria-label="Yeni Üye değerlendirmesi">
    <Link className="underline" to={groupUrl({ tab: 'applications', group: review.groupId, section: 'new-member' })}>Yeni Üye görevlerine dön</Link>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold">{review.memberName}</h1>
        <p>{review.groupName} · Yeni Üye değerlendirmesi</p>
      </div>
      {!review.approvedAt && <Button variant="outline" disabled={busy} onClick={refreshReview}>Değerlendirmeyi yenile</Button>}
    </header>
    {!review.approvedAt && !evidence.ready && missingSteps.length > 0 && <div className="space-y-1 rounded border bg-white p-4">
      <h2 className="font-semibold">Onay için tamamlanması gerekenler</h2>
      <ul className="list-inside list-disc">{missingSteps.map(step => <li key={step}>{step}</li>)}</ul>
    </div>}
    <div className="space-y-4 rounded-xl border bg-white p-5">
      <section aria-label="İlk birebirler">
        <h2 className="font-semibold">İlk birebirler</h2>
        <p>{evidence.partners.length}{evidence.minimumBirebirs && ' / ' + evidence.minimumBirebirs} · {evidence.firstBirebirCompletedAt ? 'İlk görüşme gerçekleşti' : 'İlk görüşme bekleniyor'}</p>
        {evidence.partners.length > 0 && (
          <ul className="mt-2 divide-y">
            {evidence.partners.map(partner => {
              const contact = feedbackContacts.get(partner.id);
              const dialable = contact?.phone?.replace(/[^+0-9]/g, '');
              const phoneLink = dialable && /^\+?\d+$/.test(dialable) ? 'tel:' + dialable : null;
              return <li key={partner.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <div className="min-w-0">
                  <p className="break-words font-medium">{partner.name}</p>
                  <time className="text-sm text-gray-700" dateTime={partner.completed_at}>{dateLabel(partner.completed_at)}</time>
                </div>
                {(phoneLink || contact?.email) && <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-indigo-700">
                  {phoneLink && <a className="break-all underline"
                    aria-label={partner.name + ' için telefonla ara. ' + contact?.phone}
                    href={phoneLink}>{contact?.phone}</a>}
                  {contact?.email && <a className="break-all underline"
                    href={'mailto:' + encodeURIComponent(contact.email).replace('%40', '@')}
                    aria-label={partner.name + ' için e-posta yaz. ' + contact.email}>{contact.email}</a>}
                </div>}
              </li>;
            })}
          </ul>
        )}
      </section>
      <section aria-label="İş Profili">
        <h2 className="font-semibold">İş Profili</h2>
        <p>{profileStatusLabels[profileStatus]}</p>
        <Link className="underline" to={groupUrl({ tab: 'intro-tasks', group: review.groupId, task: id, from: 'orientation-review' })}>Üye kartını aç</Link>
      </section>
      <section aria-label="Eğitim ve kural kabulü">
        <h2 className="font-semibold">Eğitim ve kural kabulü</h2>
        {evidence.version && <p>Sürüm {evidence.version}</p>}
        {evidence.videos.length ? <p>{watchedCount} / {evidence.videos.length} video beyanı alındı</p>
          : <p>Giriş programı için video kaydı bulunmuyor.</p>}
        <ul className="list-inside list-disc">
          {evidence.videos.map(video => <li key={video.id}>
            {video.title} · {video.declaredWatchedAt
              ? <>İzleme beyanı <time dateTime={video.declaredWatchedAt}>{dateLabel(video.declaredWatchedAt)}</time></>
              : 'İzleme beyanı bekleniyor'}
          </li>)}
        </ul>
        <p>{evidence.rulesAcceptedAt
          ? <>Kabul edildi · <time dateTime={evidence.rulesAcceptedAt}>{dateLabel(evidence.rulesAcceptedAt)}</time></>
          : 'Kural kabulü bekleniyor'}</p>
        {evidence.rulesText && <details className="mt-2 rounded border p-3">
          <summary className="cursor-pointer font-medium">Kabul edilen kuralları aç</summary>
          <p className="mt-2 whitespace-pre-wrap break-words text-gray-700">{evidence.rulesText}</p>
        </details>}
      </section>
    </div>
    {review.approvedAt ? <div role="status">
      <p>Derece I · Member onaylandı · <time dateTime={review.approvedAt}>{dateLabel(review.approvedAt)}</time></p>
      {evidence.feedbackReviewed && <p>Görüşen üyelerden alınan geri bildirim başkan tarafından teyit edildi.</p>}
    </div> :
      <div className="space-y-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={feedbackReviewed} disabled={!evidence.ready || !review.reviewRevision || busy} onChange={event => setFeedbackReviewed(event.target.checked)} />
          Birebir yapan üyelerden geri bildirim aldım ve giriş adımlarını inceledim.
        </label>
        <Button disabled={!evidence.ready || !review.reviewRevision || !feedbackReviewed || busy} onClick={approve}>Derece I üyeliğini onayla</Button>
      </div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
