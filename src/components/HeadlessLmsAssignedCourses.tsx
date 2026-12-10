import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type HeadlessLmsCourse, type HeadlessLmsCourseOption } from '../api/api';
import { Button } from '../shared/Button';
import { HeadlessLmsCourseModules } from './HeadlessLmsCoursePreview';

function AssignedCourse({ option, userId }: { option: HeadlessLmsCourseOption; userId: string }) {
  const [open, setOpen] = useState(false);
  const [course, setCourse] = useState<HeadlessLmsCourse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    api.getAssignedHeadlessCourse(userId, option.id).then(result => {
      if (!active) return;
      if (result.enabled) setCourse(result.course);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [open, option.id, userId]);

  return <details onToggle={event => {
    setOpen(event.currentTarget.open);
    setCourse(null);
    setFailed(false);
  }}>
    <summary className="w-fit cursor-pointer break-words font-medium text-indigo-700">{option.title}</summary>
    {open && <div className="mt-2">
      {course ? <>
        {!!course.description && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{course.description}</p>}
        <HeadlessLmsCourseModules modules={course.modules} />
        <Link className="mt-2 inline-block font-medium text-indigo-700 underline"
          to={'/lms/egitim/' + encodeURIComponent(option.id)}>Kursu aç</Link>
      </> : <p role={failed ? 'alert' : 'status'} className="text-sm text-slate-700">
        {failed ? 'Kurs programı açılamadı. Kursu yeniden açarak tekrar deneyin.' : 'Kurs yükleniyor…'}
      </p>}
    </div>}
  </details>;
}

export function HeadlessLmsAssignedCourses({ userId }: { userId: string }) {
  const [result, setResult] = useState<{ courses: HeadlessLmsCourseOption[]; hasNext: boolean } | null>(null);
  const [query, setQuery] = useState({ page: 1 });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    api.getAssignedHeadlessCourses(userId, query.page).then(data => {
      if (active) setResult(data.enabled ? { courses: data.courses, hasNext: data.hasNext } : null);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [query, userId]);

  function load(page: number) {
    setResult(null);
    setFailed(false);
    setQuery({ page });
  }

  if (failed) return <div className="mb-5 flex flex-wrap items-center gap-3">
    <p role="alert" className="text-sm text-red-800">Atanan kurslar yüklenemedi.</p>
    <Button type="button" variant="outline" size="sm" onClick={() => load(query.page)}>Tekrar dene</Button>
  </div>;
  if (!result || (!result.courses.length && !result.hasNext && query.page === 1)) return null;
  return <section aria-label="Atanan kurslar" className="mb-5 space-y-3 rounded-lg border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-semibold">Atanan kurslar</h2>
    {result.courses.length ? <ul className="divide-y divide-slate-200">
      {result.courses.map(option => <li key={option.id} className="py-3"><AssignedCourse option={option} userId={userId} /></li>)}
    </ul> : <p className="text-sm text-slate-700">Bu sayfada açılabilir kurs bulunamadı.</p>}
    {(query.page > 1 || result.hasNext) && <div className="flex flex-wrap gap-2">
      {query.page > 1 && <Button type="button" variant="outline" size="sm" onClick={() => load(query.page - 1)}>Önceki kurslar</Button>}
      {result.hasNext && <Button type="button" variant="outline" size="sm" onClick={() => load(query.page + 1)}>Sonraki kurslar</Button>}
    </div>}
  </section>;
}
