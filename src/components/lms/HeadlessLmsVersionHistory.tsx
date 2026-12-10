import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, headlessLmsWriteError, type HeadlessLmsCourseOption, type HeadlessLmsVersionHistory as VersionHistory } from '../../api/api';
import { Button } from '../../shared/Button';
import { HeadlessLmsVersionChanges } from './HeadlessLmsVersionChanges';

const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

function VersionHistoryPanel({ userId, course }: { userId: string; course: HeadlessLmsCourseOption }) {
  const [view, setView] = useState(course);
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState<VersionHistory | null>(null);
  const [error, setError] = useState('');
  const source = result?.enabled ? result.source : null;

  useEffect(() => {
    let active = true;
    api.getHeadlessLmsVersionHistory(userId, view.id, page).then(response => {
      if (active) setResult(response);
    }).catch(failure => { if (active) setError(headlessLmsWriteError(failure)); });
    return () => { active = false; };
  }, [userId, view.id, page, request]);

  function load(next: HeadlessLmsCourseOption, nextPage: number) {
    setResult(null);
    setError('');
    setView(next);
    setPage(nextPage);
    setRequest(value => value + 1);
  }

  return <section aria-label="Sürüm ve ilerleme özeti" className="mt-4 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h3 className="min-w-0 break-words font-semibold">{result?.enabled ? result.course.title : view.title}</h3>
      {view.id !== course.id && <Button type="button" size="sm" variant="outline" onClick={() => load(course, 1)}>
        İlk seçilen kursa dön
      </Button>}
    </div>
    {error ? <div className="space-y-2">
      <p role="alert" className="text-sm text-red-800">{error}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => load(view, page)}>Tekrar dene</Button>
    </div> : !result ? <p role="status" className="text-sm">Sürüm geçmişi yükleniyor…</p>
      : !result.enabled ? <p className="text-sm">Kurs bağlantısı kapalı.</p> : <>
        {result.isCommon && <p className="text-sm text-slate-700">E-Akademi ortak kursu</p>}
        <dl className="grid gap-3 border-y border-slate-200 py-3 sm:grid-cols-3">
          <div><dt className="text-sm text-slate-700">Kursa erişen aktif üye</dt>
            <dd className="text-xl font-semibold tabular-nums">{result.progress.eligibleMembers}</dd></div>
          <div><dt className="text-sm text-slate-700">Ders açan veya tamamlayan</dt>
            <dd className="text-xl font-semibold tabular-nums">{result.progress.membersWithLessonProgress}</dd></div>
          <div><dt className="text-sm text-slate-700">Sınav sonucu olan</dt>
            <dd className="text-xl font-semibold tabular-nums">{result.progress.membersWithExamResults}</dd></div>
        </dl>
        {source && <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 break-words text-sm"><span className="text-slate-700">Kaynak kurs </span>{source.title}</div>
          <Button type="button" size="sm" variant="outline" onClick={() => load(source, 1)}>Kaynağı incele</Button>
        </div>}
        {source && <HeadlessLmsVersionChanges key={view.id} userId={userId} courseId={view.id} />}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Bu kurstan oluşturulan sürümler</h4>
          {result.successors.length ? <ul className="divide-y divide-slate-100">
            {result.successors.map(version => <li key={version.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 break-words text-sm">
                <p className="font-medium">{version.title ?? 'Kurs kaydı bulunamadı'}</p>
                <p className="text-slate-700">
                  {version.status === 'published' ? 'Yayında' : version.status === 'unavailable' ? 'Erişim dışı'
                    : version.copyComplete ? 'Taslak' : 'Kopyalama bekliyor'} · {dateFormat.format(new Date(version.createdAt))}
                </p>
              </div>
              {version.status === 'draft' && <Link className="text-sm font-medium text-indigo-700 underline"
                to={'/admin/lms?taslak=' + encodeURIComponent(version.id)}>Taslağı aç</Link>}
              {version.status === 'published' && <Button type="button" size="sm" variant="outline"
                aria-label={(version.title ?? 'Kurs') + ' sürümünü incele'}
                onClick={() => load({ id: version.id, title: version.title ?? 'Kurs' }, 1)}>Sürümü incele</Button>}
            </li>)}
          </ul> : <p className="text-sm text-slate-700">Bu sayfada sürüm kaydı yok.</p>}
        </div>
        {(page > 1 || result.hasNext) && <div className="flex flex-wrap gap-2">
          {page > 1 && <Button type="button" size="sm" variant="outline" onClick={() => load(view, page - 1)}>Önceki sürümler</Button>}
          {result.hasNext && <Button type="button" size="sm" variant="outline" onClick={() => load(view, page + 1)}>Sonraki sürümler</Button>}
        </div>}
      </>}
  </section>;
}

export function HeadlessLmsVersionHistory({ userId, course }: { userId: string; course: HeadlessLmsCourseOption }) {
  const [open, setOpen] = useState(false);
  return <details className="border-t border-slate-200 pt-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Sürüm geçmişi ve üye ilerlemesi</summary>
    {open && <VersionHistoryPanel userId={userId} course={course} />}
  </details>;
}
