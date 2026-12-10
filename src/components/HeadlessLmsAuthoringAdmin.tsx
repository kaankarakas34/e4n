import { useEffect, useRef, useState, type FormEvent } from 'react';
import { lessonTextBlocks } from '../../shared/headless-lesson-text.js';
import { supportedVideo } from '../../shared/headless-video.js';
import { headlessLmsAuthoringApi as api, headlessLmsWriteError, type HeadlessLmsCourseDraft, type HeadlessLmsDraftLesson, type HeadlessLmsLessonFormat } from '../api/api';
import { documentsApi, type LibraryDocument } from '../api/documents';
import { Button } from '../shared/Button';
import { HeadlessLmsDraftPreview } from './lms/HeadlessLmsDraftPreview';
import { HeadlessLmsDraftVersionCopy } from './lms/HeadlessLmsDraftVersionCopy';
import { HeadlessLmsVersionChanges } from './lms/HeadlessLmsVersionChanges';
import { LessonReadingContent } from './lms/LessonContentBlocks';

const fieldClass = 'mt-1 w-full max-w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900';
type CourseList = Awaited<ReturnType<typeof api.list>>;
type LessonEditor = {
  moduleId: string; id?: string; title: string; content: string; revision?: string; format: HeadlessLmsLessonFormat; videoUrl: string;
};
type OrderGroup = { key: string; label: string; moduleId: string | null; items: { id: string; title: string }[] };

function DraftOrderEditor({ groups, busy, onSave, onCancel }: {
  groups: OrderGroup[];
  busy: boolean;
  onSave: (moduleId: string | null, currentIds: string[], orderedIds: string[]) => void;
  onCancel: () => void;
}) {
  const [groupKey, setGroupKey] = useState(groups[0].key);
  const [draft, setDraft] = useState<string[] | null>(null);
  const group = groups.find(item => item.key === groupKey) ?? groups[0];
  const names = new Map(group.items.map(item => [item.id, item.title]));
  const currentIds = group.items.map(item => item.id);
  const orderedIds = draft ?? currentIds;
  const changed = orderedIds.some((id, index) => id !== currentIds[index]);

  function move(index: number, offset: number) {
    const next = [...orderedIds];
    const [id] = next.splice(index, 1);
    next.splice(index + offset, 0, id);
    setDraft(next);
  }

  return <form aria-label="Sırayı düzenle" className="max-w-2xl space-y-3" onSubmit={event => {
    event.preventDefault();
    if (changed && !busy) onSave(group.moduleId, currentIds, orderedIds);
  }}>
    <label className="block text-sm font-medium">Sıralanacak bölüm
      <select className={fieldClass} value={groupKey} disabled={busy || changed} onChange={event => {
        setGroupKey(event.target.value);
        setDraft(null);
      }}>
        {groups.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
    </label>
    <ol aria-label={group.label} className="divide-y divide-slate-100 border-y border-slate-200">
      {orderedIds.map((id, index) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="min-w-0 break-words text-sm">{names.get(id)}</span>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="sm" disabled={busy || index === 0}
            aria-label={names.get(id) + ' yukarı taşı'} onClick={() => move(index, -1)}>Yukarı</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy || index === orderedIds.length - 1}
            aria-label={names.get(id) + ' aşağı taşı'} onClick={() => move(index, 1)}>Aşağı</Button>
        </div>
      </li>)}
    </ol>
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !changed}>Sırayı kaydet</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Vazgeç</Button>
    </div>
  </form>;
}

function LessonDraftForm({ lesson, busy, onChange, onSave, onCancel }: {
  lesson: LessonEditor;
  busy: boolean;
  onChange: (lesson: LessonEditor) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const blocks = lessonTextBlocks(lesson.content.trim(), lesson.format).filter(block => 'items' in block || block.text.trim());
  const video = supportedVideo(lesson.videoUrl.trim());
  const videoInvalid = Boolean(lesson.videoUrl.trim()) && (!video || video.url.length > 2000);
  const videos = video && !videoInvalid ? [video] : [];
  const canSave = Boolean(lesson.title.trim()) && (blocks.length > 0 || videos.length > 0) && !videoInvalid;

  function prefixLine(prefix: string) {
    const input = textarea.current;
    if (!input) return;
    const start = input.selectionStart > 0 ? lesson.content.lastIndexOf('\n', input.selectionStart - 1) + 1 : 0;
    const oldPrefix = lesson.content.slice(start).match(/^(?:##|-|\d+\.)[ \t]+/)?.[0] ?? '';
    const content = lesson.content.slice(0, start) + prefix + lesson.content.slice(start + oldPrefix.length);
    if (content.length > input.maxLength) return;
    const caret = Math.max(start + prefix.length, input.selectionStart + prefix.length - oldPrefix.length);
    onChange({ ...lesson, content });
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(caret, caret);
    });
  }

  return <form className="min-w-0 space-y-3 border-t border-slate-200 pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0"
    onSubmit={event => { event.preventDefault(); if (canSave && !busy) onSave(); }}>
    <h4 className="font-semibold">{lesson.id ? 'Ders içeriğini düzenle' : 'Ders içeriği ekle'}</h4>
    <label className="block text-sm font-medium">Ders başlığı
      <input className={fieldClass} value={lesson.title} maxLength={200} required disabled={busy}
        onChange={event => onChange({ ...lesson, title: event.target.value })} />
    </label>
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4" checked={lesson.format === 'structured'} disabled={busy}
        onChange={event => onChange({ ...lesson, format: event.target.checked ? 'structured' : 'text' })} />
      Başlık ve liste kullan
    </label>
    {lesson.format === 'structured' && <div role="group" aria-label="Ders metni biçimi" className="flex flex-wrap gap-1">
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => prefixLine('## ')}>Ara başlık</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => prefixLine('- ')}>Madde</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => prefixLine('1. ')}>Numaralı adım</Button>
    </div>}
    <label className="block text-sm font-medium">Ders metni
      <textarea ref={textarea} className={fieldClass} rows={7} value={lesson.content} maxLength={20000} disabled={busy}
        onChange={event => onChange({ ...lesson, content: event.target.value })} />
    </label>
    <div>
      <label className="block text-sm font-medium">Video bağlantısı
        <input className={fieldClass} value={lesson.videoUrl} inputMode="url" maxLength={2000} disabled={busy}
          aria-describedby="headless-draft-video-help" aria-invalid={videoInvalid || undefined}
          onChange={event => onChange({ ...lesson, videoUrl: event.target.value })} />
      </label>
      <p id="headless-draft-video-help" className={`mt-1 text-sm ${videoInvalid ? 'text-red-800' : 'text-slate-700'}`}>
        {videoInvalid ? 'Bağlantıyı kontrol edin. YouTube veya doğrudan HTTPS MP4, WebM ya da OGV bağlantısı girin.'
          : 'İsteğe bağlı. YouTube veya doğrudan HTTPS MP4, WebM ya da OGV bağlantısı.'}
      </p>
    </div>
    {(blocks.length > 0 || videos.length > 0) && <details className="rounded-md border border-slate-200 px-3 py-2"
      onToggle={event => setPreviewOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">Üye önizlemesi</summary>
      {previewOpen && <div className="mt-3 space-y-4 break-words text-sm leading-relaxed text-slate-800">
        <LessonReadingContent lesson={{ title: lesson.title.trim() || 'Ders videosu', blocks, resources: [], videos }} hasDocuments={false} />
      </div>}
    </details>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || !canSave}>Dersi kaydet</Button>
      <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Vazgeç</Button>
    </div>
  </form>;
}

function DraftLessonDocuments({ lesson, userId, busy, onChange }: {
  lesson: HeadlessLmsDraftLesson;
  userId: string;
  busy: boolean;
  onChange: (id: string, attached: boolean) => Promise<void>;
}) {
  const [library, setLibrary] = useState<LibraryDocument[] | null>(null);
  const [selected, setSelected] = useState('');
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    documentsApi.list(userId).then(result => {
      if (active) setLibrary(result.documents);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [userId, revision]);
  const available = library?.filter(document => !lesson.documents.some(item => item.id === document.id));
  const canAttach = Boolean(available?.some(document => document.id === selected));

  function refreshLibrary() {
    setFailed(false);
    setLibrary(null);
    setRevision(value => value + 1);
  }

  return <div className="min-w-0 space-y-3">
    {lesson.documents.length > 0 && <ul className="divide-y divide-slate-100">
      {lesson.documents.map(document => <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span className="min-w-0 break-words">{document.title}</span>
        <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={document.title + ' ders bağlantısını kaldır'}
          onClick={() => void onChange(document.id, false)}>Bağlantıyı kaldır</Button>
      </li>)}
    </ul>}
    {failed ? <div className="space-y-2">
      <p role="alert" className="text-sm text-red-800">Belge kitaplığı yüklenemedi.</p>
      <Button type="button" size="sm" variant="outline" onClick={refreshLibrary} disabled={busy}>Tekrar dene</Button>
    </div> : !available ? <p role="status" className="text-sm">Kitaplık yükleniyor…</p>
      : available.length === 0 ? <p className="text-sm text-slate-700">Kitaplıkta eklenebilecek belge yok.</p>
      : <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        if (canAttach) void onChange(selected, true);
      }}>
        <label className="block text-sm font-medium">Kitaplıktan belge seç
          <select className={fieldClass} value={canAttach ? selected : ''} disabled={busy}
            onChange={event => setSelected(event.target.value)}>
            <option value="">Belge seçin</option>
            {available.map(document => <option key={document.id} value={document.id}>
              {document.title} ({document.filename})
            </option>)}
          </select>
        </label>
        <Button type="submit" size="sm" disabled={busy || !canAttach}>Belgeyi derse ekle</Button>
      </form>}
    {available && <Button type="button" size="sm" variant="ghost" onClick={refreshLibrary} disabled={busy}>
      Kitaplığı yenile
    </Button>}
  </div>;
}

function DraftWorkspace({ userId, courseId, onClose, onPublished }: {
  userId: string;
  courseId: string;
  onClose: () => void;
  onPublished: (title: string) => void;
}) {
  const [course, setCourse] = useState<HeadlessLmsCourseDraft | null>(null);
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [moduleTitle, setModuleTitle] = useState('');
  const [editor, setEditor] = useState<LessonEditor | null>(null);
  const [mode, setMode] = useState<'order' | 'preview' | 'version-copy' | null>(null);
  const [documentLessonId, setDocumentLessonId] = useState('');
  const [confirmPublication, setConfirmPublication] = useState(false);
  const [pendingCeu, setPendingCeu] = useState<{ examId: string; enabled: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    api.read(userId, courseId).then(result => {
      if (!active) return;
      if (result.enabled) setCourse(result.course);
      else setLoadError('Kurs içeriği yazma bağlantısı kapalı.');
    }).catch(error => {
      if (active) setLoadError(headlessLmsWriteError(error));
    });
    return () => { active = false; };
  }, [userId, courseId, revision]);

  function refresh() {
    setCourse(null);
    setLoadError('');
    setRevision(value => value + 1);
  }

  async function save(run: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setSaveError('');
    setNotice('');
    try { await run(); } catch (error) { setSaveError(headlessLmsWriteError(error)); } finally { setBusy(false); }
  }

  const canPublish = course?.publicationState === 'ready';
  const canPreview = course?.modules.some(module => module.lessons.some(lesson => lesson.previewable)) || Boolean(course?.exams.length);
  const pendingCopy = course?.versionCopy?.complete === false;
  const copyOpen = pendingCopy || mode === 'version-copy';
  const editing = mode === null && !pendingCopy;
  const modulesWithLessons = course?.modules.filter(module => module.lessons.length > 0) ?? [];
  const documentLesson = modulesWithLessons.flatMap(module => module.lessons).find(lesson => lesson.id === documentLessonId);
  const orderGroups: OrderGroup[] = course && course.modules.length > 1
    ? [{ key: 'modules', label: 'Modüller', moduleId: null, items: course.modules }] : [];
  for (const module of modulesWithLessons) {
    if (module.lessons.length > 1) orderGroups.push({
      key: 'module:' + module.id, label: module.title + ' · Dersler', moduleId: module.id, items: module.lessons,
    });
  }

  return <div className="space-y-5">
    <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={busy || !!editor || mode !== null}>Taslaklara dön</Button>
    {loadError && <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-red-800">{loadError}</p>
      <Button type="button" variant="outline" size="sm" onClick={refresh}>Tekrar dene</Button>
    </div>}
    {!course && !loadError && <p role="status" className="text-sm text-slate-700">Kurs içeriği yükleniyor…</p>}
    {course && <>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="min-w-0">
          <h3 className="break-words text-xl font-semibold">{course.title}</h3>
          {course.description && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{course.description}</p>}
        </div>
        {editing && <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={refresh} disabled={busy || !!editor}>Taslağı yenile</Button>
          {canPreview && <Button type="button" size="sm" variant="outline" disabled={busy || !!editor}
            onClick={() => { setSaveError(''); setNotice(''); setMode('preview'); }}>Kurs önizlemesi</Button>}
        </div>}
      </div>
      {copyOpen ? <HeadlessLmsDraftVersionCopy userId={userId} course={course}
        onClose={pendingCopy ? undefined : () => { setMode(null); refresh(); }}
        onReady={() => { setMode(null); setNotice('Yeni sürüm taslağı hazır.'); refresh(); }} />
        : mode === 'preview' ? <HeadlessLmsDraftPreview userId={userId} course={course} onClose={() => setMode(null)} />
        : mode === 'order' ? <DraftOrderEditor groups={orderGroups} busy={busy}
        onCancel={() => { setMode(null); setSaveError(''); }}
        onSave={(moduleId, currentIds, orderedIds) => void save(async () => {
          await api.saveOrder(userId, courseId, moduleId, currentIds, orderedIds);
          setMode(null);
          setNotice('Sıralama kaydedildi.');
          refresh();
        })} /> : <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">Modüller ve dersler</h4>
            {orderGroups.length > 0 && <Button type="button" size="sm" variant="outline" disabled={busy || !!editor}
              onClick={() => { setSaveError(''); setNotice(''); setMode('order'); }}>Sırayı düzenle</Button>}
            {course.modules.length === 0 && !course.exams.length && !course.versionCopy &&
              <Button type="button" size="sm" variant="outline" disabled={busy}
                onClick={() => { setSaveError(''); setNotice(''); setMode('version-copy'); }}>Yayındaki kurstan kopyala</Button>}
          </div>
          {!course.modules.length && <p className="text-sm text-slate-700">İlk modülü ekleyerek başlayın.</p>}
          <ul className="space-y-2">
            {course.modules.map(module => <li key={module.id} className="space-y-2 border-l-2 border-slate-200 pl-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="min-w-0 break-words text-sm">{module.title}</strong>
                <Button type="button" variant="outline" size="sm" disabled={busy || !!editor}
                  aria-label={module.title + ' modülüne ders ekle'}
                  onClick={() => { setSaveError(''); setEditor({ moduleId: module.id, title: '', content: '', format: 'structured', videoUrl: '' }); }}>
                  Ders ekle
                </Button>
              </div>
              {!!module.lessons.length && <ul className="divide-y divide-slate-100">
                {module.lessons.map(lesson => <li key={lesson.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 break-words text-sm">{lesson.title}</span>
                  {lesson.content !== null && <Button type="button" size="sm" variant="ghost" disabled={busy || !!editor}
                    aria-label={lesson.title + ' dersini düzenle'} onClick={() => {
                      if (lesson.content === null) return;
                      setSaveError('');
                      const { id, title, content, revision, format, videoUrl } = lesson;
                      setEditor({ id, title, content, revision, format, videoUrl: videoUrl ?? '', moduleId: module.id });
                    }}>Düzenle</Button>}
                </li>)}
              </ul>}
            </li>)}
          </ul>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
            event.preventDefault();
            void save(async () => {
              await api.addModule(userId, courseId, moduleTitle);
              setModuleTitle('');
              setNotice('Modül eklendi.');
              refresh();
            });
          }}>
            <label className="min-w-0 flex-1 text-sm font-medium">Modül adı
              <input className={fieldClass} value={moduleTitle} maxLength={200} required disabled={busy || !!editor}
                onChange={event => setModuleTitle(event.target.value)} />
            </label>
            <Button type="submit" disabled={busy || !!editor || !moduleTitle.trim()}>Modül ekle</Button>
          </form>
        </div>
        {editor && <LessonDraftForm lesson={editor} busy={busy} onChange={setEditor}
          onCancel={() => { setEditor(null); setSaveError(''); }}
          onSave={() => void save(async () => {
            const { moduleId, ...lesson } = editor;
            await api.saveLesson(userId, courseId, moduleId, lesson);
            setEditor(null);
            setNotice('Ders taslağa kaydedildi.');
            refresh();
          })} />}
      </div>}
      {editing && modulesWithLessons.length > 0 && <details className="border-t border-slate-200 pt-4">
        <summary className="cursor-pointer text-sm font-medium">Ek materyaller</summary>
        <section aria-label="Ders ekleri" className="mt-3 max-w-xl space-y-3">
          <p className="text-sm text-slate-700">
            Yeni dosyayı Doküman Merkezi’ne yükleyip burada derse bağlayabilirsiniz.
          </p>
          <a href="/documents" target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-medium text-indigo-700 underline">
            Doküman Merkezi’ni aç (yeni sekme)
          </a>
          <label className="block text-sm font-medium">Materyalin ekleneceği ders
            <select className={fieldClass} disabled={busy || !!editor} value={documentLesson?.id ?? ''} onChange={event => {
              setDocumentLessonId(event.target.value);
              setSaveError('');
              setNotice('');
            }}>
              <option value="">Ders seçin</option>
              {modulesWithLessons.map(module => <optgroup key={module.id} label={module.title}>
                {module.lessons.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
              </optgroup>)}
            </select>
          </label>
          {documentLesson && <DraftLessonDocuments key={documentLesson.id} lesson={documentLesson} userId={userId}
            busy={busy || !!editor} onChange={(id, attached) => save(async () => {
              const { document } = await api.setLessonDocument(userId, courseId, documentLesson.id, id, attached);
              setCourse(current => current && ({ ...current, modules: current.modules.map(module => ({
                ...module, lessons: module.lessons.map(lesson => {
                  if (lesson.id !== documentLesson.id) return lesson;
                  const documents = lesson.documents.filter(item => item.id !== id);
                  if (document) documents.push(document);
                  return { ...lesson, documents };
                }),
              })) }));
              setNotice(attached ? 'Belge derse eklendi.' : 'Belgenin ders bağlantısı kaldırıldı.');
            })} />}
        </section>
      </details>}
      {editing && !!course.exams.length && <section aria-label="Taslak sınavları" className="space-y-2 border-t border-slate-200 pt-4">
        <h4 className="font-semibold">Taslak sınavları</h4>
        <ul className="divide-y divide-slate-100">
          {course.exams.map(exam => <li key={exam.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words">{exam.title}</span>
            <span className="text-slate-700">Geçme notu {exam.pass_score}{exam.durationMinutes !== null && ' · ' + exam.durationMinutes + ' dk'}</span>
            {exam.multiGrading && <span className="w-full text-slate-700">
              {exam.multiGrading === 'all' ? 'Tüm doğru seçenekler gerekli' : 'Doğru seçeneklerden biri yeterli'}
            </span>}
            <label className="flex w-full cursor-pointer items-center gap-2">
              <input type="checkbox" className="size-4 accent-indigo-600"
                checked={pendingCeu?.examId === exam.id ? pendingCeu.enabled : exam.ceuEnabled} disabled={busy || !!editor}
                aria-label={exam.title + ' için başarıda 1 saat CEU'} onChange={event => {
                  const enabled = event.target.checked;
                  void save(async () => {
                    setPendingCeu({ examId: exam.id, enabled });
                    try {
                      const { exam: saved } = await api.setExamCeu(userId, courseId, exam.id, enabled);
                      setCourse(current => current && ({ ...current, exams: current.exams.map(item =>
                        item.id === saved.id ? { ...item, ceuEnabled: saved.ceuEnabled } : item) }));
                      setNotice(enabled ? 'Başarıda 1 saat CEU etkinleştirildi.' : 'CEU ayarı kapatıldı.');
                    } finally {
                      setPendingCeu(null);
                    }
                  });
                }} />
              Başarıda 1 saat CEU
            </label>
          </li>)}
        </ul>
      </section>}
      {editing && !editor && !busy && course.versionCopy?.complete && <HeadlessLmsVersionChanges userId={userId} courseId={courseId} />}
      {editing && <div className="space-y-3 border-t border-slate-200 pt-4">
        {course.publicationState === 'empty' && <p className="text-sm text-slate-700">Yayımlamak için en az bir ders ekleyin.</p>}
        {course.publicationState === 'incomplete_import' && <p className="text-sm text-slate-700">
          Yayımlamadan önce eski derslerin kopyalanmasını tamamlayın.
        </p>}
        {confirmPublication ? <>
          <p className="text-sm text-slate-700">Kurs yayımlandığında ortak kurs seçimi ve kurs atamalarında kullanılabilir.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy || !!editor || !canPublish} onClick={() => void save(async () => {
              const { course: released } = await api.publish(userId, courseId);
              onPublished(released.title);
            })}>Yayını onayla</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmPublication(false)}>Vazgeç</Button>
          </div>
        </> : <Button type="button" disabled={busy || !!editor || !canPublish} onClick={() => setConfirmPublication(true)}>
          Kursu yayımla
        </Button>}
      </div>}
    </>}
    {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
    {saveError && <p role="alert" className="text-sm text-red-800">{saveError}</p>}
  </div>;
}

export function HeadlessLmsAuthoringAdmin({ userId, initialDraftId, onPublished, onDraftClosed }: {
  userId: string; initialDraftId: string; onPublished: () => void; onDraftClosed: () => void;
}) {
  const [expanded, setExpanded] = useState(Boolean(initialDraftId));
  const [result, setResult] = useState<CourseList | null>(null);
  const [query, setQuery] = useState({ page: 1, search: '' });
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState(initialDraftId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [releasing, setReleasing] = useState('');
  const [listError, setListError] = useState('');
  const [writeError, setWriteError] = useState('');

  useEffect(() => {
    if (!initialDraftId) return;
    setCourseId(initialDraftId);
    setExpanded(true);
    setReleasing('');
  }, [initialDraftId]);

  useEffect(() => {
    let active = true;
    api.list(userId, query.page, query.search).then(data => {
      if (active) setResult(data);
    }).catch(error => {
      if (active) setListError(headlessLmsWriteError(error));
    });
    return () => { active = false; };
  }, [userId, query]);

  function fetchList(page: number, searchTerm: string) {
    setResult(null);
    setListError('');
    setQuery({ page, search: searchTerm });
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    setWriteError('');
    setReleasing('');
    try {
      const { course } = await api.create(userId, title, description);
      setTitle('');
      setDescription('');
      setCourseId(course.id);
    } catch (error) {
      setWriteError(headlessLmsWriteError(error));
    } finally {
      setSaving(false);
    }
  }

  if (result?.enabled === false) return null;

  return <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}
    className="mb-6 rounded border-l-4 border-l-indigo-700 bg-white px-5 py-4 text-slate-900">
    <summary className="cursor-pointer text-lg font-semibold">Kurs içeriği</summary>
    <section aria-label="Headless LMS kurs içeriği" className="mt-4">
      {releasing && <p role="status" className="mb-4 break-words text-sm text-green-800">{releasing} yayımlandı.</p>}
      {courseId ? <DraftWorkspace key={courseId} userId={userId} courseId={courseId}
        onClose={() => { setCourseId(''); fetchList(query.page, query.search); onDraftClosed(); }}
        onPublished={courseTitle => {
          setCourseId('');
          setReleasing(courseTitle);
          fetchList(query.page, query.search);
          onPublished();
          onDraftClosed();
        }} /> : <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <h3 className="font-semibold">Taslak kurslar</h3>
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); fetchList(1, search.trim()); }}>
            <label className="min-w-0 flex-1 text-sm font-medium">Taslak ara
              <input className={fieldClass} value={search} maxLength={200} onChange={event => setSearch(event.target.value)} />
            </label>
            <Button type="submit" variant="outline">Ara</Button>
          </form>
          {listError && <p role="alert" className="text-sm text-red-800">{listError}</p>}
          {!result && !listError && <p role="status" className="text-sm text-slate-700">Taslaklar yükleniyor…</p>}
          {result?.enabled && (result.courses.length ? <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {result.courses.map(course => <li key={course.id}>
              <button type="button" disabled={saving} className="w-full break-words py-2 text-left text-sm font-medium text-indigo-700 underline disabled:text-slate-500"
                onClick={() => { setReleasing(''); setCourseId(course.id); }}>{course.title}</button>
            </li>)}
          </ul> : <p className="text-sm text-slate-700">Taslak kurs bulunamadı.</p>)}
          {result?.enabled && <div className="flex flex-wrap gap-2">
            {query.page > 1 && <Button type="button" variant="outline" size="sm"
              onClick={() => fetchList(query.page - 1, query.search)}>Önceki sayfa</Button>}
            {result.hasNext && <Button type="button" variant="outline" size="sm"
              onClick={() => fetchList(query.page + 1, query.search)}>Sonraki sayfa</Button>}
          </div>}
        </div>
        {result?.enabled && <form onSubmit={create} className="min-w-0 space-y-3 border-t border-slate-200 pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <h3 className="font-semibold">Yeni taslak</h3>
          <label className="block text-sm font-medium">Kurs adı
            <input className={fieldClass} value={title} maxLength={200} required disabled={saving}
              onChange={event => setTitle(event.target.value)} />
          </label>
          <label className="block text-sm font-medium">Kurs açıklaması <span className="font-normal text-slate-600">(isteğe bağlı)</span>
            <textarea className={fieldClass} value={description} rows={3} maxLength={5000} disabled={saving}
              onChange={event => setDescription(event.target.value)} />
          </label>
          <Button type="submit" disabled={saving || !title.trim()}>Taslak oluştur</Button>
          {writeError && <p role="alert" className="text-sm text-red-800">{writeError}</p>}
        </form>}
      </div>}
    </section>
  </details>;
}
