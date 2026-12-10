import { useEffect, useState } from 'react';
import { getMembershipLearningHistory, type LearningHistoryPage, type LearningHistoryRecord } from '../api/api';
import { Button } from '../shared/Button';

const dateFormatter = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });
const entryLabels = { enrollment: 'Kurs kaydı', exam: 'Sınav sonucu', ceu: 'CEU kaydı' } as const;

function recordDetails(record: LearningHistoryRecord) {
  if (record.kind === 'enrollment') return null;
  if (record.kind === 'ceu') return record.hours === null ? 'Saat bilgisi yok' : record.hours.replace('.', ',') + ' saat';
  if (!record.completed) return 'Tamamlanmadı';
  const outcome = record.passed === null ? 'Sonuç kaydı yok' : record.passed ? 'Geçti' : 'Geçemedi';
  return record.score === null ? outcome : outcome + ' · ' + record.score + ' puan';
}

export function MembershipLearningHistory({ userId }: { userId: string }) {
  const [result, setResult] = useState<LearningHistoryPage | null>(null);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    getMembershipLearningHistory(userId).then(data => {
      if (active) setResult(data);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [userId, revision]);

  async function loadMore() {
    if (loading || failed || !result?.enabled || !result.nextCursor) return;
    setLoading(true);
    try {
      const next = await getMembershipLearningHistory(userId, result.nextCursor);
      setResult(next.enabled ? { ...next, records: [...result.records, ...next.records] } : next);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  function reload() {
    setResult(null);
    setFailed(false);
    setRevision(value => value + 1);
  }

  if (result?.enabled === false || (!expanded && !failed && !result?.records.length)) return null;

  return <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
    className="mb-5 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:px-5">
    <summary className="cursor-pointer py-1 font-semibold text-slate-900">Eğitim geçmişim</summary>
    <section aria-label="Eğitim geçmişim" className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      {!result && !failed && <p role="status" className="text-sm text-slate-700">Eğitim geçmişi yükleniyor…</p>}
      {result?.enabled && result.records.length === 0 && <p className="text-sm text-slate-700">Önceki eğitim kaydı bulunamadı.</p>}
      {!!result?.records.length && <ul className="divide-y divide-slate-100">
        {result.records.map(record => {
          const date = record.occurredAt && new Date(record.occurredAt);
          const details = recordDetails(record);
          return <li key={record.kind + ':' + record.id} className="grid gap-1 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_8rem] sm:gap-4">
            <p className="text-sm text-slate-700">{entryLabels[record.kind]}</p>
            <div className="min-w-0">
              <p className="break-words font-medium text-slate-900">{record.title}</p>
              {record.kind === 'exam' && <p className="break-words text-sm text-slate-700">{record.courseTitle}</p>}
              {details && <p className="text-sm text-slate-700">{details}</p>}
            </div>
            {date && Number.isFinite(date.getTime())
              ? <time dateTime={record.occurredAt ?? undefined} className="text-sm text-slate-700 sm:text-right">{dateFormatter.format(date)}</time>
              : <p className="text-sm text-slate-700 sm:text-right">Tarih bilgisi yok</p>}
          </li>;
        })}
      </ul>}
      {failed ? <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-red-800">Eğitim geçmişi alınamadı.</p>
        <Button type="button" variant="outline" size="sm" onClick={reload}>Geçmişi yenile</Button>
      </div> : result?.enabled && result.nextCursor && <Button type="button" variant="outline" size="sm"
        disabled={loading} onClick={() => void loadMore()}>{loading ? 'Yükleniyor…' : 'Daha fazla kayıt göster'}</Button>}
    </section>
  </details>;
}
