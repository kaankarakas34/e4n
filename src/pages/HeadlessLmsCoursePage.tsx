import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, headlessLmsWriteError, type HeadlessLmsCourseProgram, type HeadlessLmsExam, type HeadlessLmsExamResult, type HeadlessLmsLesson, type HeadlessLmsLessonDocument, type HeadlessLmsLessonLink } from '../api/api';
import { ExamRunner, ExamCreditStatus, type ExamRunnerAnswers } from '../components/lms/ExamRunner';
import { LessonReadingContent } from '../components/lms/LessonContentBlocks';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';

function LessonReader({ userId, courseId, item, onCompletion }: {
  userId: string;
  courseId: string;
  item: HeadlessLmsLessonLink;
  onCompletion: (lessonId: string) => void;
}) {
  const [lesson, setLesson] = useState<HeadlessLmsLesson | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    let active = true;
    api.openHeadlessLmsLesson(userId, courseId, item.id).then(result => {
      if (!active) return;
      if (result.enabled) setLesson(result.lesson);
      else setReadFailed(true);
    }).catch(() => { if (active) setReadFailed(true); });
    return () => { active = false; };
  }, [userId, courseId, item.id, revision]);

  async function complete() {
    if (!lesson?.canComplete || saving || item.completed) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const result = await api.completeHeadlessLmsLesson(userId, courseId, item.id);
      if (!result.enabled) throw new Error('Course disabled');
      onCompletion(item.id);
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function download(file: HeadlessLmsLessonDocument) {
    if (downloading) return;
    const token = useAuthStore.getState().token;
    setDownloading(file.id);
    setDownloadError('');
    try {
      const blob = await api.downloadHeadlessLmsLessonDocument(userId, courseId, item.id, file.id);
      if (useAuthStore.getState().token !== token) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setDownloadError('Belge indirilemedi. Erişiminizi kontrol etmek için dersi yeniden açın.');
    } finally {
      setDownloading(null);
    }
  }

  return <article aria-labelledby="headless-lesson-title" className="min-w-0 space-y-5 rounded-lg border border-slate-200 bg-white p-5 sm:p-8">
    <h2 id="headless-lesson-title" className="break-words text-2xl font-bold text-slate-900">{item.title}</h2>
    {readFailed ? <div className="space-y-2">
      <p role="alert" className="text-red-800">Ders açılmadı.</p>
      <Button type="button" variant="outline" onClick={() => {
        setReadFailed(false);
        setRevision(value => value + 1);
      }}>Tekrar dene</Button>
    </div> : !lesson ? <p role="status">Ders yükleniyor…</p> : <>
      <LessonReadingContent lesson={lesson} hasDocuments={lesson.documents.length > 0} />
      {item.completed ? <p role="status" className="border-t border-slate-200 pt-4 text-sm font-medium text-green-800">
        Dersi tamamladınız.
      </p> : lesson.canComplete && <div className="space-y-2 border-t border-slate-200 pt-4">
        <Button type="button" onClick={complete} disabled={saving}>Dersi tamamla</Button>
        {saveFailed && <p role="alert" className="text-sm text-red-800">Ders durumu kaydedilemedi. Tekrar deneyin.</p>}
      </div>}
      {lesson.documents.length > 0 && <details className="border-t border-slate-200 pt-3">
        <summary className="cursor-pointer text-sm font-medium">Ek materyaller</summary>
        <ul aria-label="Ders ekleri" className="mt-2 divide-y divide-slate-100">
          {lesson.documents.map(file => <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words">{file.title}</span>
            <Button type="button" size="sm" variant="outline" disabled={!!downloading}
              aria-label={file.title + ' belgesini indir'} onClick={() => void download(file)}>
              {downloading === file.id ? 'İndiriliyor…' : 'İndir'}
            </Button>
          </li>)}
        </ul>
        {downloadError && <p role="alert" className="mt-2 text-sm text-red-800">{downloadError}</p>}
      </details>}
    </>}
  </article>;
}

function CourseExam({ userId, courseId, examId, onResult, onClose }: {
  userId: string; courseId: string; examId: string; onResult: (result: HeadlessLmsExamResult) => void; onClose: () => void;
}) {
  const [view, setView] = useState<{ exam: HeadlessLmsExam; deadline: number | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [revision, setRevision] = useState(0);
  const requestId = useRef<string | null>(null);

  function showExam(exam: HeadlessLmsExam) {
    setView({ exam, deadline: exam.attempt ? performance.now() + exam.attempt.remainingMs : null });
  }

  useEffect(() => {
    let active = true;
    api.getHeadlessLmsExam(userId, courseId, examId).then(result => {
      if (!active) return;
      if (result.enabled) showExam(result.exam);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId, courseId, examId, revision]);

  async function start() {
    if (starting) return;
    setStarting(true);
    setStartError('');
    try {
      const response = await api.startHeadlessLmsExam(userId, courseId, examId);
      if (!response.enabled) throw new Error('Exam unavailable');
      showExam(response.exam);
    } catch (error) {
      setStartError(headlessLmsWriteError(error));
    } finally {
      setStarting(false);
    }
  }

  async function submit(answers: ExamRunnerAnswers) {
    requestId.current ??= crypto.randomUUID();
    try {
      const response = await api.submitHeadlessLmsExam(userId, courseId, examId, view?.exam.attempt?.id ?? requestId.current, answers);
      if (!response.enabled) throw new Error('Exam unavailable');
      requestId.current = null;
      onResult(response.result);
      return response.result;
    } catch (error) {
      if (error instanceof Error && 'status' in error && error.status === 409 && view?.exam.attempt) {
        setView(null);
        setRevision(value => value + 1);
      }
      throw error;
    }
  }

  return <section aria-label="Kurs sınavı" className="min-w-0 break-words rounded-lg border border-slate-200 bg-white">
    {startError && <p role="alert" className="px-4 pt-4 text-sm text-red-800">{startError}</p>}
    {failed ? <div className="space-y-2 p-4">
      <p role="alert" className="text-red-800">Sınav açılmadı.</p>
      <Button type="button" variant="outline" onClick={() => {
        setFailed(false);
        setRevision(value => value + 1);
      }}>Tekrar dene</Button>
    </div> : !view ? <p role="status" className="p-4">Sınav yükleniyor…</p>
      : view.exam.durationMinutes !== null && !view.exam.attempt ? <div className="space-y-3 p-4 sm:p-6">
        <h2 className="text-xl font-semibold">{view.exam.title}</h2>
        <p className="text-sm text-slate-700">{view.exam.durationMinutes} dakika · Geçme notu {view.exam.pass_score}</p>
        {view.exam.ceuEnabled && <p className="text-sm text-slate-700">Başarıda 1 saat CEU</p>}
        {view.exam.expired && <p role="status" className="text-sm text-slate-700">Önceki denemenin süresi doldu.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={starting} onClick={() => void start()}>
            {starting ? 'Başlatılıyor…' : view.exam.expired ? 'Yeni deneme başlat' : 'Sınavı başlat'}
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>Kursa dön</Button>
        </div>
      </div> : <ExamRunner key={view.exam.attempt?.id ?? view.exam.id} exam={view.exam} onSubmit={submit}
        onComplete={onClose} onCancel={onClose} timing={view.exam.attempt && view.deadline !== null ? {
          deadline: view.deadline, draftKey: 'e4n-exam:' + userId + ':' + view.exam.attempt.id, restarting: starting,
          onRestart: () => void start(),
        } : undefined} />}
  </section>;
}

function CourseProgram({ userId, courseId }: { userId: string; courseId: string }) {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const [course, setCourse] = useState<HeadlessLmsCourseProgram | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    api.getHeadlessLmsCourseProgram(userId, courseId).then(result => {
      if (!active) return;
      if (result.enabled) setCourse(result.course);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId, courseId, revision]);

  const lessons = course?.modules.flatMap(module => module.lessons) ?? [];
  const requestedLessonId = search.get('ders');
  const resumedLesson = lessons.find(lesson => lesson.id === course?.resumeLessonId);
  const selected = lessons.find(lesson => lesson.id === requestedLessonId) ?? resumedLesson ?? lessons[0];
  const activeExam = course?.exams.find(exam => exam.id === search.get('sinav'));
  const completedCount = lessons.filter(lesson => lesson.completed).length;

  function recordCompletion(lessonId: string) {
    setCourse(current => current && ({
      ...current,
      modules: current.modules.map(module => ({
        ...module,
        lessons: module.lessons.map(lesson => lesson.id === lessonId ? { ...lesson, completed: true } : lesson),
      })),
    }));
  }

  return <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 sm:px-6 md:py-8">
    <Link to="/lms" className="font-medium text-indigo-700 underline">E-Akademi</Link>
    {failed ? <div className="mt-4 space-y-2">
      <p role="alert" className="text-red-800">Kurs açılmadı.</p>
      <Button type="button" variant="outline" onClick={() => {
        setFailed(false);
        setRevision(value => value + 1);
      }}>Tekrar dene</Button>
    </div> : !course ? <p role="status" className="mt-4">Kurs yükleniyor…</p> : <>
      <h1 className="mt-3 break-words text-3xl font-bold text-slate-900">{course.title}</h1>
      {course.description && <p className="mt-2 max-w-3xl break-words text-slate-700">{course.description}</p>}
      {selected && <p className="mt-3 text-sm text-slate-700">
        {lessons.length} ders · {completedCount} tamamlandı
      </p>}
      {selected || course.exams.length > 0 ? <div className="mt-6 grid items-start gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <nav aria-label="Kurs dersleri" className="max-h-80 space-y-4 overflow-auto rounded-lg border border-slate-200 bg-white p-4 md:max-h-[72vh]">
          {course.modules.filter(module => module.lessons.length).map(module => <section key={module.id}>
            <h2 className="mb-2 break-words text-sm font-semibold text-slate-900">{module.title}</h2>
            <ul className="space-y-1">
              {module.lessons.map(lesson => <li key={lesson.id}>
                <Link to={'?ders=' + encodeURIComponent(lesson.id)} aria-current={!activeExam && selected?.id === lesson.id ? 'page' : undefined}
                  className={`block break-words rounded px-2 py-1.5 text-sm ${!activeExam && selected?.id === lesson.id
                    ? 'bg-indigo-50 font-semibold text-indigo-900' : 'text-slate-700 hover:bg-slate-50'}`}>
                  {lesson.title}
                  {lesson.completed && <span className="ml-2 text-xs font-medium text-green-800">Tamamlandı</span>}
                </Link>
              </li>)}
            </ul>
          </section>)}
          {!!course.exams.length && <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Sınavlar</h2>
            <ul className="space-y-1">
              {course.exams.map(exam => <li key={exam.id}>
                <Link to={'?' + new URLSearchParams({ ...(selected ? { ders: selected.id } : {}), sinav: exam.id })}
                  aria-current={activeExam?.id === exam.id ? 'page' : undefined}
                  className={`block break-words rounded px-2 py-1.5 text-sm ${activeExam?.id === exam.id
                    ? 'bg-indigo-50 font-semibold text-indigo-900' : 'text-slate-700 hover:bg-slate-50'}`}>
                  {exam.title}
                  {exam.lastResult && <span className="block text-xs text-slate-700">
                    Son sonuç {exam.lastResult.score} puan · {exam.lastResult.passed ? 'Geçti' : 'Geçemedi'}
                  </span>}
                  {exam.lastResult?.creditStatus && <ExamCreditStatus status={exam.lastResult.creditStatus}
                    className="block text-xs text-slate-700" />}
                </Link>
              </li>)}
            </ul>
          </section>}
        </nav>
        {activeExam ? <CourseExam key={activeExam.id} userId={userId} courseId={courseId} examId={activeExam.id}
          onClose={() => navigate(selected ? '?ders=' + encodeURIComponent(selected.id) : '?')}
          onResult={result => setCourse(current => current && ({
            ...current, exams: current.exams.map(exam => exam.id === activeExam.id ? { ...exam, lastResult: result } : exam),
          }))} />
          : selected && <LessonReader key={selected.id} userId={userId} courseId={courseId} item={selected} onCompletion={recordCompletion} />}
      </div> : <p className="mt-4 text-slate-700">Bu kursta yayımlanmış ders bulunamadı.</p>}
    </>}
  </main>;
}

export function HeadlessLmsCoursePage() {
  const { courseId } = useParams<{ courseId: string }>();
  const userId = useAuthStore(state => state.user?.id);
  return courseId && userId ? <CourseProgram key={userId + ':' + courseId} userId={userId} courseId={courseId} /> : null;
}
