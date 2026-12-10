import { useEffect, useState } from 'react';
import { api, headlessLmsWriteError, type HeadlessLmsVersionChange, type HeadlessLmsVersionComparison, type HeadlessLmsVersionField } from '../../api/api';
import { Button } from '../../shared/Button';

const fieldLabels: Record<HeadlessLmsVersionField, string> = {
  title: 'Ders başlığı',
  content: 'Ders içeriği',
  order: 'Sıra veya modül',
  visibility: 'Görünürlük',
  completion: 'Tamamlama kuralı',
};
const statusLabels = { added: 'Yeni ders', updated: 'Güncellenen ders', sourceOnly: 'Yalnızca kaynakta' };

function ChangeRow({ change }: { change: HeadlessLmsVersionChange }) {
  return <li className="space-y-1 break-words py-2 text-sm">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <p className="font-medium">{change.title}</p>
      <p className="text-slate-700">{statusLabels[change.status]}</p>
    </div>
    <p className="text-slate-700">{change.moduleTitle}</p>
    {change.status === 'updated' && <>
      {change.previousTitle && <p className="text-slate-700">Kaynak başlık <span className="font-medium">{change.previousTitle}</span></p>}
      {change.fields.length > 0 && <p>{change.fields.map(field => fieldLabels[field]).join(' · ')}</p>}
      {change.removedDocuments.length > 0 && <p>Kaldırılan materyal <span className="font-medium">{change.removedDocuments.join(', ')}</span></p>}
    </>}
    {change.status !== 'sourceOnly' && change.addedDocuments.length > 0 &&
      <p>Eklenen materyal <span className="font-medium">{change.addedDocuments.join(', ')}</span></p>}
  </li>;
}

function VersionChangesPanel({ userId, courseId }: { userId: string; courseId: string }) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<HeadlessLmsVersionComparison | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.getHeadlessLmsVersionComparison(userId, courseId, page).then(data => {
      if (active) setResult(data);
    }).catch(error => { if (active) setError(headlessLmsWriteError(error)); });
    return () => { active = false; };
  }, [courseId, page, revision, userId]);

  function load(nextPage: number) {
    setResult(null);
    setError('');
    setPage(nextPage);
    setRevision(value => value + 1);
  }

  return <section aria-label="Ders ve materyal farkları" className="mt-3 space-y-3">
    {error ? <div className="space-y-2">
      <p role="alert" className="text-sm text-red-800">{error}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => load(page)}>Tekrar dene</Button>
    </div> : !result ? <p role="status" className="text-sm">Dersler karşılaştırılıyor…</p>
      : !result.enabled ? <p className="text-sm">Kurs bağlantısı kapalı.</p> : <>
        <p className="break-words text-sm text-slate-700">Kaynak kurs <strong>{result.source.title}</strong></p>
        <dl className="grid grid-cols-2 gap-3 border-y border-slate-200 py-3 text-sm sm:grid-cols-4">
          <div><dt>Yeni ders</dt><dd className="font-semibold tabular-nums">{result.counts.added}</dd></div>
          <div><dt>Güncellenen ders</dt><dd className="font-semibold tabular-nums">{result.counts.updated}</dd></div>
          <div><dt>Yalnızca kaynakta</dt><dd className="font-semibold tabular-nums">{result.counts.sourceOnly}</dd></div>
          <div><dt>Aynı kalan ders</dt><dd className="font-semibold tabular-nums">{result.counts.unchanged}</dd></div>
        </dl>
        {result.changes.length > 0 ? <ul className="divide-y divide-slate-100">
          {result.changes.map(change => <ChangeRow key={change.status + ':' + change.lessonId} change={change} />)}
        </ul> : <p className="text-sm text-slate-700">{page === 1 ? 'Dersler ve bağlı materyaller eşleşiyor.' : 'Bu sayfada fark kaydı yok.'}</p>}
        {(page > 1 || result.hasNext) && <div className="flex flex-wrap gap-2">
          {page > 1 && <Button type="button" size="sm" variant="outline" onClick={() => load(page - 1)}>Önceki farklar</Button>}
          {result.hasNext && <Button type="button" size="sm" variant="outline" onClick={() => load(page + 1)}>Sonraki farklar</Button>}
        </div>}
      </>}
  </section>;
}

export function HeadlessLmsVersionChanges({ userId, courseId }: { userId: string; courseId: string }) {
  const [open, setOpen] = useState(false);
  return <details className="border-t border-slate-200 pt-3" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Kaynakla karşılaştır</summary>
    {open && <VersionChangesPanel userId={userId} courseId={courseId} />}
  </details>;
}
