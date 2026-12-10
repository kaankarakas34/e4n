import { useEffect, useState, type FormEvent } from 'react';
import { api, type HeadlessLmsCourseSelection } from '../api/api';
import { Button } from '../shared/Button';
import { HeadlessLmsAssignmentAdmin } from './HeadlessLmsAssignmentAdmin';
import { HeadlessLmsVersionHistory } from './lms/HeadlessLmsVersionHistory';

export function HeadlessLmsCourseAdmin({ userId, onCourseSelected }: {
  userId: string;
  onCourseSelected: () => void;
}) {
  const [result, setResult] = useState<HeadlessLmsCourseSelection | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [courseId, setCourseId] = useState('');
  const [saving, setSaving] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    let active = true;
    api.getHeadlessLmsCourseSelection(userId, query.page, query.search).then(data => {
      if (active) setResult(data);
    }).catch(() => {
      if (active) setReadFailed(true);
    });
    return () => { active = false; };
  }, [userId, query]);

  function load(page: number, searchTerm: string) {
    setResult(null);
    setCourseId('');
    setReadFailed(false);
    setSaveError('');
    setNotice('');
    setQuery({ page, search: searchTerm });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result?.enabled || saving || !courseId || courseId === result.selectedCourseId) return;
    setSaving(true);
    setNotice('');
    setSaveError('');
    try {
      const selected = await api.selectHeadlessLmsCourse(userId, courseId);
      setResult({ ...result, selectedCourseId: selected.id, selectedCourseTitle: selected.title });
      setNotice('Kurs seçimi kaydedildi.');
      onCourseSelected();
    } catch {
      setSaveError('Kurs seçimi kaydedilemedi. Kursun yayında olduğunu kontrol edip tekrar deneyin.');
    } finally {
      setSaving(false);
    }
  }

  if (result?.enabled === false) return null;
  const course = result?.courses.find(item => item.id === courseId);

  return <section aria-label="Headless LMS kurs seçimi" className="mb-6 space-y-4 rounded border bg-white p-5">
    <h2 className="text-lg font-semibold">Headless LMS kurs seçimi</h2>
    {readFailed && <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-red-800">Kurslar alınamadı.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => load(query.page, query.search)}>Tekrar dene</Button>
    </div>}
    {!result && !readFailed && <p role="status" className="text-sm text-slate-600">Kurslar yükleniyor…</p>}
    {result?.enabled && <>
      <p className="text-sm text-slate-700">Seçili kurs E-Akademi’de görünür ve yeni giriş programları için kaynak olur.</p>
      <p className="break-words text-sm text-slate-700">
        {result.selectedCourseTitle ? <>Seçili kurs <strong>{result.selectedCourseTitle}</strong></>
          : result.selectedCourseId ? 'Seçili kurs şu anda yayında görünmüyor.' : 'Henüz kurs seçilmedi.'}
      </p>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        load(1, search.trim());
      }}>
        <label className="block min-w-0 flex-1 text-sm font-medium">Kurs ara
          <input value={search} disabled={saving} maxLength={200} onChange={event => setSearch(event.target.value)}
            className="mt-1 block w-full rounded border px-3 py-2" />
        </label>
        <Button type="submit" variant="outline" disabled={saving}>Ara</Button>
      </form>
      {result.courses.length ? (
        <form className="flex flex-wrap items-end gap-2" onSubmit={save}>
          <label className="block min-w-0 flex-1 text-sm font-medium">Yayındaki kurslar
            <select value={courseId} disabled={saving} onChange={event => setCourseId(event.target.value)}
              className="mt-1 block w-full rounded border px-3 py-2">
              <option value="">Kurs seçin</option>
              {result.courses.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}
            </select>
          </label>
          <Button type="submit" disabled={saving || !courseId || courseId === result.selectedCourseId}>Kursu kullan</Button>
        </form>
      ) : <p className="text-sm text-slate-700">Bu aramada yayındaki kurs bulunamadı.</p>}
      {(query.page > 1 || result.hasNext) && <div className="flex flex-wrap gap-2">
        {query.page > 1 && <Button type="button" variant="outline" size="sm" disabled={saving}
          onClick={() => load(query.page - 1, query.search)}>Önceki sayfa</Button>}
        {result.hasNext && <Button type="button" variant="outline" size="sm" disabled={saving}
          onClick={() => load(query.page + 1, query.search)}>Sonraki sayfa</Button>}
      </div>}
      <HeadlessLmsAssignmentAdmin userId={userId} course={course} />
      {course && <HeadlessLmsVersionHistory key={course.id} userId={userId} course={course} />}
    </>}
    {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
    {saveError && <p role="alert" className="text-sm text-red-800">{saveError}</p>}
  </section>;
}
