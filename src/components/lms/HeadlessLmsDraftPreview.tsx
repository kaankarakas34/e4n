import { useEffect, useState } from 'react';
import { headlessLmsAuthoringApi, headlessLmsWriteError, type HeadlessLmsCourseDraft, type HeadlessLmsDraftLesson, type HeadlessLmsLesson } from '../../api/api';
import { Button } from '../../shared/Button';
import { LessonReadingContent } from './LessonContentBlocks';

function DraftLessonPreview({ userId, courseId, item }: {
  userId: string;
  courseId: string;
  item: HeadlessLmsDraftLesson;
}) {
  const [lesson, setLesson] = useState<Omit<HeadlessLmsLesson, 'documents'> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const lessonId = item.id;

  useEffect(() => {
    let active = true;
    headlessLmsAuthoringApi.readLessonPreview(userId, courseId, lessonId).then(result => {
      if (!active) return;
      if (result.enabled) setLesson(result.lesson);
      else setError('Kurs önizlemesi şu anda açılamıyor.');
    }).catch(error => { if (active) setError(headlessLmsWriteError(error)); });
    return () => { active = false; };
  }, [userId, courseId, lessonId, revision]);

  return <article aria-labelledby="draft-preview-lesson-title" className="min-w-0 space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-6">
    <h4 id="draft-preview-lesson-title" className="break-words text-xl font-semibold">{lesson?.title ?? item.title}</h4>
    {error ? <div className="space-y-2">
      <p role="alert" className="text-sm text-red-800">{error}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => {
        setError('');
        setRevision(value => value + 1);
      }}>Tekrar dene</Button>
    </div> : !lesson ? <p role="status" className="text-sm">Ders yükleniyor…</p> : <>
      <LessonReadingContent lesson={lesson} hasDocuments={item.documents.length > 0} />
      {item.documents.length > 0 && <details className="border-t border-slate-200 pt-3">
        <summary className="cursor-pointer text-sm font-medium">Ek materyaller</summary>
        <p className="mt-2 text-sm text-slate-700">Üye erişimi kurs ve belge izinlerine bağlıdır.</p>
        <ul aria-label="Derse bağlı belgeler" className="mt-2 space-y-2 text-sm">
          {item.documents.map(document => <li key={document.id} className="break-words">{document.title}</li>)}
        </ul>
      </details>}
    </>}
  </article>;
}

export function HeadlessLmsDraftPreview({ userId, course, onClose }: {
  userId: string;
  course: HeadlessLmsCourseDraft;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const modules = course.modules.map(module => ({
    ...module, lessons: module.lessons.filter(lesson => lesson.previewable),
  })).filter(module => module.lessons.length > 0);
  const lessons = modules.flatMap(module => module.lessons);
  const selected = lessons.find(lesson => lesson.id === selectedId) ?? lessons[0];

  return <section aria-labelledby="draft-course-preview" className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id="draft-course-preview" className="font-semibold">Kurs önizlemesi</h4>
      <Button type="button" size="sm" variant="outline" onClick={onClose}>Düzenlemeye dön</Button>
    </div>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
      <nav aria-label="Taslak kurs dersleri" className="max-h-72 space-y-4 overflow-auto rounded-lg border border-slate-200 bg-white p-3">
        {modules.map(module => <section key={module.id}>
          <h5 className="mb-2 break-words text-sm font-semibold">{module.title}</h5>
          <ul className="space-y-1">
            {module.lessons.map(lesson => <li key={lesson.id}>
              <button type="button" aria-current={selected?.id === lesson.id ? 'true' : undefined}
                onClick={() => setSelectedId(lesson.id)}
                className={`w-full break-words rounded px-2 py-1.5 text-left text-sm ${selected?.id === lesson.id
                  ? 'bg-indigo-50 font-semibold text-indigo-900' : 'text-slate-700 hover:bg-slate-50'}`}>
                {lesson.title}
              </button>
            </li>)}
          </ul>
        </section>)}
        {course.exams.length > 0 && <section>
          <h5 className="mb-2 text-sm font-semibold">Sınavlar</h5>
          <ul className="space-y-1 text-sm text-slate-700">
            {course.exams.map(exam => <li key={exam.id} className="break-words px-2 py-1.5">{exam.title}</li>)}
          </ul>
        </section>}
      </nav>
      {selected ? <DraftLessonPreview key={selected.id} userId={userId} courseId={course.id} item={selected} />
        : <p className="text-sm text-slate-700">Önizlenebilecek ders bulunamadı.</p>}
    </div>
  </section>;
}
