import { useEffect, useState } from 'react';
import { headlessCeuReviewApi as api, headlessLmsWriteError, type HeadlessCeuReview } from '../api/api';
import { Button } from '../shared/Button';

const timeFormatter = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul',
});

function recordTime(value: string | null) {
  const timestamp = value ? new Date(value) : null;
  return timestamp && Number.isFinite(timestamp.getTime()) ? timeFormatter.format(timestamp) : 'Tarih bilgisi yok';
}

function EvidenceList({ title, records }: { title: string; records: { label: string; recordedAt: string | null }[] }) {
  return <section className="min-w-0">
    <h4 className="font-semibold text-slate-800">{title}</h4>
    {records.length ? <ul className="mt-1 space-y-2">
      {records.map((record, index) => <li key={index} className="min-w-0 break-words">
        <span>{record.label}</span>
        <span className="block text-slate-600">{recordTime(record.recordedAt)}</span>
      </li>)}
    </ul> : <p className="mt-1 text-slate-600">Kayıt bulunamadı.</p>}
  </section>;
}

function ReviewDetails({ userId, id }: { userId: string; id: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.detail>> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api.detail(userId, id).then(data => { if (active) setResult(data); })
      .catch(reason => { if (active) setError(headlessLmsWriteError(reason)); });
    return () => { active = false; };
  }, [userId, id, revision]);

  if (error) return <div className="mt-3 flex flex-wrap items-center gap-2">
    <p role="alert" className="text-sm text-red-800">{error}</p>
    <Button type="button" size="sm" variant="outline" onClick={() => {
      setError('');
      setRevision(value => value + 1);
    }}>Tekrar dene</Button>
  </div>;
  if (!result) return <p role="status" className="mt-3 text-sm">İnceleme yükleniyor…</p>;
  if (!result.enabled) return <p className="mt-3 text-sm">CEU incelemesi pilotta kapalı.</p>;

  const { review } = result;
  return <div className="mt-3 space-y-4 border-t border-slate-100 pt-3 text-sm">
    <p className="break-words text-slate-700">Kaynak sınav {review.sourceTitle ?? 'bulunamadı'}</p>
    <div className="grid gap-4 sm:grid-cols-3">
      <EvidenceList title="Kaynak sınav başarıları" records={review.attempts.map(item => ({
        label: item.score === null ? 'Başarılı' : item.score + ' puan', recordedAt: item.recordedAt,
      }))} />
      <EvidenceList title="Aynı başlıklı CEU kayıtları" records={review.creditCandidates.map(item => ({
        label: item.title + ' · ' + item.hours.replace('.', ',') + ' saat', recordedAt: item.recordedAt,
      }))} />
      <EvidenceList title="Aynı başlıklı başarı rozetleri" records={review.achievementCandidates.map(item => ({
        label: item.title, recordedAt: item.recordedAt,
      }))} />
    </div>
  </div>;
}

function ReviewRow({ userId, row }: { userId: string; row: HeadlessCeuReview }) {
  const [open, setOpen] = useState(false);
  return <details className="py-3" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer break-words text-sm">
      <span className="font-semibold">{row.memberName} · {row.title}</span>
      <span className="mt-1 block text-slate-700">{row.courseTitle} · {row.score} puan · {recordTime(row.submittedAt)}</span>
    </summary>
    {open && <ReviewDetails userId={userId} id={row.id} />}
  </details>;
}

function ReviewList({ userId }: { userId: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof api.list>> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api.list(userId).then(data => { if (active) setResult(data); })
      .catch(reason => { if (active) setError(headlessLmsWriteError(reason)); });
    return () => { active = false; };
  }, [userId, revision]);

  async function loadMore() {
    if (busy || error || !result?.enabled || !result.nextCursor) return;
    setBusy(true);
    try {
      const next = await api.list(userId, result.nextCursor);
      setResult(next.enabled ? { ...next, reviews: [...result.reviews, ...next.reviews] } : next);
    } catch (reason) {
      setError(headlessLmsWriteError(reason));
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label="CEU inceleme listesi" className="mt-3 space-y-3 border-t border-slate-200 pt-3">
    {!result && !error && <p role="status" className="text-sm">İncelemeler yükleniyor…</p>}
    {result?.enabled === false && <p className="text-sm">CEU incelemesi pilotta kapalı.</p>}
    {result?.enabled && (result.reviews.length ? <div className="divide-y divide-slate-100">
      {result.reviews.map(row => <ReviewRow key={row.id} row={row} userId={userId} />)}
    </div> : <p className="text-sm text-slate-700">CEU kontrolü bekleyen kayıt yok.</p>)}
    {error ? <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-red-800">{error}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => {
        setError('');
        setResult(null);
        setRevision(value => value + 1);
      }}>Listeyi yenile</Button>
    </div> : result?.enabled && result.nextCursor && <Button type="button" variant="outline" size="sm"
      disabled={busy} onClick={() => void loadMore()}>{busy ? 'Yükleniyor…' : 'Daha fazla kayıt göster'}</Button>}
  </section>;
}

export function HeadlessCeuReviewAdmin({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  return <details className="mb-6 rounded border border-slate-200 bg-white px-5 py-4"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-lg font-semibold">CEU incelemesi</summary>
    {open && <ReviewList userId={userId} />}
  </details>;
}
