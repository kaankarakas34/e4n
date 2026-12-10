import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type HeadlessLmsCourse } from '../api/api';
import { Button } from '../shared/Button';

export function HeadlessLmsCourseModules({ modules }: { modules: HeadlessLmsCourse['modules'] }) {
  if (!modules.length) return null;
  return <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-800">
    {modules.map(module => <li key={module.id} className="break-words">{module.title}</li>)}
  </ol>;
}

export function HeadlessLmsCoursePreview({ userId }: { userId: string }) {
  const [course, setCourse] = useState<HeadlessLmsCourse | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    api.getHeadlessLmsCourse(userId).then(result => {
      if (active) setCourse(result.enabled ? result.course : null);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [userId, revision]);

  if (failed) return <div className="mb-5 flex flex-wrap items-center gap-3">
    <p role="alert" className="text-sm text-red-800">Eğitim programı yüklenemedi.</p>
    <Button type="button" variant="outline" size="sm" onClick={() => {
      setFailed(false);
      setRevision(value => value + 1);
    }}>Tekrar dene</Button>
  </div>;
  if (!course) return null;
  return <section aria-labelledby="pilot-education-title" className="mb-5 space-y-3 rounded-lg border border-slate-200 bg-white p-5">
    <h2 id="pilot-education-title" className="break-words text-lg font-semibold">{course.title}</h2>
    {!!course.description && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{course.description}</p>}
    {course.id && <Link className="inline-block font-medium text-indigo-700 underline"
      to={'/lms/egitim/' + encodeURIComponent(course.id)}>Kursu aç</Link>}
    {course.modules.length > 0 && <details>
      <summary className="w-fit cursor-pointer font-medium text-indigo-700">Programı incele</summary>
      <HeadlessLmsCourseModules modules={course.modules} />
    </details>}
  </section>;
}
