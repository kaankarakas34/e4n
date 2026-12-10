import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { headlessLmsAuthoringApi, headlessLmsMigrationApi, headlessLmsWriteError, type HeadlessLmsExamGrading, type HeadlessLmsMigrationReport } from '../api/api';
import { Button } from '../shared/Button';
import { useAuthStore } from '../stores/authStore';

const fieldClass = 'mt-1 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900';

function DraftCopy({ userId, courseId, report }: { userId: string; courseId: string; report: HeadlessLmsMigrationReport }) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [drafts, setDrafts] = useState<Awaited<ReturnType<typeof headlessLmsAuthoringApi.list>> | null>(null);
  const [draftError, setDraftError] = useState('');
  const [copyError, setCopyError] = useState('');
  const [draftId, setDraftId] = useState('');
  const [examId, setExamId] = useState('');
  const [grading, setGrading] = useState<HeadlessLmsExamGrading>('legacy');
  const [busy, setBusy] = useState<'lessons' | 'exam' | null>(null);
  const [progress, setProgress] = useState(0);
  const [copiedDraftId, setCopiedDraftId] = useState('');
  const [notice, setNotice] = useState('');
  const supportedExams = report.examChoices.filter(exam => exam.canCopy);
  const selectedExam = supportedExams.find(exam => exam.id === examId);

  useEffect(() => {
    let active = true;
    headlessLmsAuthoringApi.list(userId, query.page, query.search).then(result => {
      if (active) setDrafts(result);
    }).catch(error => {
      if (active) setDraftError(headlessLmsWriteError(error));
    });
    return () => { active = false; };
  }, [userId, query]);

  function loadDrafts(page: number) {
    setDraftId('');
    setDrafts(null);
    setDraftError('');
    setQuery({ page, search: page === 1 ? search.trim() : query.search });
  }

  async function copy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !draftId || !report.transferableLessons) return;
    setBusy('lessons');
    setCopyError('');
    setProgress(0);
    setCopiedDraftId('');
    try {
      let confirmed = 0;
      while (confirmed < report.transferableLessons) {
        const result = await headlessLmsMigrationApi.copy(userId, courseId, draftId, report.fingerprint);
        if (result.draftId !== draftId || result.total !== report.transferableLessons
          || !Number.isInteger(result.copied) || result.copied <= confirmed || result.copied > result.total) {
          throw new Error('Invalid migration progress');
        }
        confirmed = result.copied;
        setProgress(confirmed);
      }
      setCopiedDraftId(draftId);
      setNotice(report.transferableLessons + ' ders taslağa kopyalandı.');
    } catch (error) {
      setCopyError(headlessLmsWriteError(error));
    } finally {
      setBusy(null);
    }
  }

  async function copyExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !draftId || !examId) return;
    setBusy('exam');
    setCopyError('');
    setCopiedDraftId('');
    try {
      const { exam } = await headlessLmsMigrationApi.copyExam(userId, courseId, draftId, examId, grading);
      setCopiedDraftId(draftId);
      setNotice(exam.title + ' taslağa kopyalandı.');
    } catch (error) {
      setCopyError(headlessLmsWriteError(error));
    } finally {
      setBusy(null);
    }
  }

  return <div className="space-y-3 border-t border-slate-200 pt-4">
    <h3 className="font-semibold">Headless LMS taslağına kopyala</h3>
    {report.transferableLessons > 0 && <p className="text-sm text-slate-700">Dersler için boş bir taslak seçin. Kopyalama kesilirse aynı taslakta devam edebilirsiniz.</p>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); loadDrafts(1); }}>
      <label className="min-w-0 flex-1 text-sm font-medium">Hedef taslağı ara
        <input className={fieldClass} value={search} maxLength={200} disabled={!!busy} onChange={event => setSearch(event.target.value)} />
      </label>
      <Button type="submit" variant="outline" disabled={!!busy}>Ara</Button>
    </form>
    {draftError && <p role="alert" className="text-sm text-red-800">{draftError}</p>}
    {!drafts && !draftError && <p role="status" className="text-sm text-slate-700">Taslaklar yükleniyor…</p>}
    {drafts?.enabled && (drafts.courses.length > 0 ? <form className="flex flex-wrap items-end gap-2" onSubmit={copy}>
      <label className="min-w-0 flex-1 text-sm font-medium">Hedef taslak
        <select className={fieldClass} value={draftId} disabled={!!busy} onChange={event => setDraftId(event.target.value)}>
          <option value="">Taslak seçin</option>
          {drafts.courses.map(course => <option key={course.id} value={course.id}>{course.title}</option>)}
        </select>
      </label>
      {report.transferableLessons > 0 && <Button type="submit" disabled={!!busy || !draftId}>Taslağa kopyala</Button>}
    </form> : <p className="text-sm text-slate-700">
      Taslak bulunamadı. <Link to="/admin/lms" className="font-medium text-indigo-700 underline">E-Akademi yönetiminde taslak oluşturun.</Link>
    </p>)}
    {drafts?.enabled && <div className="flex flex-wrap gap-2">
      {query.page > 1 && <Button type="button" size="sm" variant="outline" disabled={!!busy}
        onClick={() => loadDrafts(query.page - 1)}>Önceki taslaklar</Button>}
      {drafts.hasNext && <Button type="button" size="sm" variant="outline" disabled={!!busy}
        onClick={() => loadDrafts(query.page + 1)}>Sonraki taslaklar</Button>}
    </div>}
    {!!supportedExams.length && <form className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3" onSubmit={copyExam}>
      <label className="min-w-0 flex-1 text-sm font-medium">Kopyalanacak sınav
        <select className={fieldClass} value={examId} disabled={!!busy} onChange={event => {
          setExamId(event.target.value);
          setGrading('legacy');
        }}>
          <option value="">Sınav seçin</option>
          {supportedExams.map(exam => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
        </select>
      </label>
      {!!selectedExam?.multiQuestionCount && <label className="min-w-0 flex-1 text-sm font-medium">Çok cevaplı sorularda puanlama
        <select className={fieldClass} value={grading} disabled={!!busy}
          onChange={event => setGrading(event.target.value === 'all' ? 'all' : 'legacy')}>
          <option value="legacy">Doğru seçeneklerden biri yeterli (eski kural)</option>
          <option value="all">Tüm doğru seçenekler gerekli</option>
        </select>
      </label>}
      <Button type="submit" variant="outline" disabled={!!busy || !draftId || !examId}>Sınavı kopyala</Button>
    </form>}
    {busy === 'lessons' && <p role="status" className="text-sm text-slate-700">{progress}/{report.transferableLessons} ders kopyalandı.</p>}
    {busy === 'exam' && <p role="status" className="text-sm text-slate-700">Sınav kopyalanıyor…</p>}
    {copiedDraftId && <div className="flex flex-wrap items-center gap-2 text-sm">
      <p role="status" className="text-green-800">{notice}</p>
      <Link className="font-medium text-indigo-700 underline" to={'/admin/lms?taslak=' + encodeURIComponent(copiedDraftId)}>
        Headless LMS taslağını aç
      </Link>
    </div>}
    {copyError && <p role="alert" className="text-sm text-red-800">{copyError}</p>}
  </div>;
}

function MigrationPreview({ userId, courseId }: { userId: string; courseId: string }) {
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof headlessLmsMigrationApi.preview>> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    headlessLmsMigrationApi.preview(userId, courseId).then(result => {
      if (active) setPreview(result);
    }).catch(reason => {
      if (active) setError(headlessLmsWriteError(reason));
    });
    return () => { active = false; };
  }, [userId, courseId, revision]);

  function refresh() {
    setPreview(null);
    setError('');
    setRevision(value => value + 1);
  }

  if (error) return <div className="mt-4 flex flex-wrap items-center gap-2">
    <p role="alert" className="text-sm text-red-800">{error}</p>
    <Button type="button" size="sm" variant="outline" onClick={refresh}>Tekrar dene</Button>
  </div>;
  if (!preview) return <p role="status" className="mt-4 text-sm text-slate-700">Geçiş önizlemesi hazırlanıyor…</p>;
  if (!preview.enabled) return <p className="mt-4 text-sm text-slate-700">Headless LMS bağlantısı kapalı.</p>;

  const { report } = preview;
  const reviewCount = report.lessons.reduce((total, lesson) => total + lesson.review, 0);
  return <section aria-label="Headless LMS geçiş önizlemesi" className="mt-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="min-w-0 break-words font-semibold">{report.title}</h2>
      <Button type="button" variant="outline" size="sm" onClick={refresh}>Önizlemeyi yenile</Button>
    </div>
    <dl className="grid grid-cols-2 gap-3 border-y border-slate-200 py-3 sm:grid-cols-4">
      <div><dt className="text-sm text-slate-700">Kopyalanabilir ders</dt><dd className="font-semibold">{report.transferableLessons}</dd></div>
      <div><dt className="text-sm text-slate-700">İncelenecek bağlantı</dt><dd className="font-semibold">{reviewCount}</dd></div>
      <div><dt className="text-sm text-slate-700">Eski kurs kaydı</dt><dd className="font-semibold">{report.enrollments}</dd></div>
      <div><dt className="text-sm text-slate-700">Eski sınav / deneme</dt><dd className="font-semibold">{report.exams} / {report.attempts}</dd></div>
    </dl>
    {report.lessons.length ? <ul aria-label="Derslerin geçiş durumu" className="divide-y divide-slate-100">
      {report.lessons.map(lesson => <li key={lesson.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2 text-sm">
        <span className="min-w-0 break-words font-medium">{lesson.title}</span>
        <span className="text-slate-700">{lesson.total ? lesson.transferable + ' bağlantı kopyalanabilir' : 'Bağlantı yok'}
          {lesson.review > 0 && ' · ' + lesson.review + ' inceleme bekliyor'}</span>
      </li>)}
    </ul> : <p className="text-sm text-slate-700">Bu kursa ders eklenmemiş.</p>}
    {!!report.examChoices.length && <div className="space-y-1">
      <h3 className="font-semibold">Eski sınavlar</h3>
      <ul className="divide-y divide-slate-100">
        {report.examChoices.map(exam => <li key={exam.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
          <span className="min-w-0 break-words font-medium">{exam.title}</span>
          <span className="text-slate-700">{exam.questionCount} soru · {exam.canCopy ? 'Kopyalanabilir' : 'İnceleme gerekiyor'}</span>
        </li>)}
      </ul>
    </div>}
    {preview.canCopy && (report.transferableLessons > 0 || report.examChoices.some(exam => exam.canCopy)) && <DraftCopy key={report.fingerprint}
      userId={userId} courseId={courseId} report={report} />}
  </section>;
}

export function LegacyLmsMigrationAdmin({ courseId, sourceRevision }: { courseId: string; sourceRevision: number }) {
  const user = useAuthStore(state => state.user);
  const [open, setOpen] = useState(false);
  if (user?.role !== 'ADMIN') return null;
  return <details className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold text-indigo-700">Headless LMS’e geçiş</summary>
    {open && <MigrationPreview key={user.id + ':' + sourceRevision} userId={user.id} courseId={courseId} />}
  </details>;
}
