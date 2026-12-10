import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/api';
import { Button } from '../shared/Button';
import { LegacyLmsMigrationAdmin } from '../components/LegacyLmsMigrationAdmin';

type Course = { id: string; title: string; description: string | null; status: string };
type Material = { id: string; type: 'video' | 'doc'; title: string; url: string };
type Lesson = { id: string; title: string; order_index: number; materials: Material[] };

const inputClass = 'mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm';
const labelClass = 'block text-sm font-medium text-slate-800';

function readText(data: FormData, field: string) {
    return String(data.get(field) ?? '').trim();
}

function formData(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return new FormData(event.currentTarget);
}

export function AdminCourseEditor() {
    const { id } = useParams<{ id: string }>();
    return id ? <CourseEditor key={id} courseId={id} /> : null;
}

function CourseEditor({ courseId }: { courseId: string }) {
    const navigate = useNavigate();
    const isNew = courseId === 'new';
    const [course, setCourse] = useState<Course | null>(null);
    const [lessons, setLessons] = useState<Lesson[]>([]);
    const [readError, setReadError] = useState(false);
    const [revision, setRevision] = useState(0);
    const [sourceRevision, setSourceRevision] = useState(0);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        if (isNew) return;
        let active = true;
        Promise.all([api.lmsCourseDetail(courseId), api.lmsCourseLessons(courseId)])
            .then(([savedCourse, savedLessons]) => {
                if (!active) return;
                setCourse(savedCourse);
                setLessons(savedLessons);
            })
            .catch(() => { if (active) setReadError(true); });
        return () => { active = false; };
    }, [courseId, isNew, revision]);

    async function save(work: () => Promise<void>, success: string, failure: string) {
        if (busy) return;
        setBusy(true);
        setNotice('');
        setError('');
        try {
            await work();
            setSourceRevision(value => value + 1);
            setNotice(success);
        } catch {
            setError(failure);
        } finally {
            setBusy(false);
        }
    }

    function saveCourse(event: FormEvent<HTMLFormElement>) {
        const data = formData(event);
        const title = readText(data, 'title');
        if (!title) return;
        const fields = { title, description: readText(data, 'description'), status: readText(data, 'status') };
        void save(async () => {
            if (isNew) {
                const created: Course = await api.lmsCreateCourse(fields);
                navigate('/admin/lms/course/' + created.id, { replace: true });
            } else {
                setCourse(await api.lmsUpdateCourse(courseId, fields));
            }
        }, 'Kurs kaydedildi.', 'Kurs kaydedilemedi.');
    }

    function addLesson(event: FormEvent<HTMLFormElement>) {
        const form = event.currentTarget;
        const title = readText(formData(event), 'title');
        if (!title) return;
        const orderIndex = lessons.length ? Math.max(...lessons.map(lesson => lesson.order_index)) + 1 : 0;
        void save(async () => {
            const created = await api.lmsCreateLesson(courseId, { title, order_index: orderIndex });
            setLessons(current => [...current, { ...created, materials: [] }]);
            form.reset();
        }, 'Ders eklendi.', 'Ders eklenemedi.');
    }

    function saveLesson(event: FormEvent<HTMLFormElement>, lessonId: string) {
        const title = readText(formData(event), 'title');
        if (!title) return;
        void save(async () => {
            const updated = await api.lmsUpdateLesson(lessonId, { title });
            setLessons(current => current.map(lesson => lesson.id === lessonId ? { ...lesson, title: updated.title } : lesson));
        }, 'Ders kaydedildi.', 'Ders kaydedilemedi.');
    }

    function deleteLesson(lesson: Lesson) {
        if (!window.confirm(`“${lesson.title}” dersi ve bağlı materyalleri silinsin mi?`)) return;
        void save(async () => {
            await api.lmsDeleteLesson(lesson.id);
            setLessons(current => current.filter(item => item.id !== lesson.id));
        }, 'Ders silindi.', 'Ders silinemedi.');
    }

    function addMaterial(event: FormEvent<HTMLFormElement>, lessonId: string) {
        const form = event.currentTarget;
        const data = formData(event);
        const title = readText(data, 'title');
        const url = readText(data, 'url');
        const type = readText(data, 'type');
        if (!title || !url) return;
        const link = URL.canParse(url) ? new URL(url) : null;
        if (!link || !['http:', 'https:'].includes(link.protocol) || link.username || link.password) {
            setNotice('');
            setError('Geçerli bir web bağlantısı girin.');
            return;
        }
        void save(async () => {
            const material = await api.lmsCreateMaterial(lessonId, { title, url, type });
            setLessons(current => current.map(lesson => lesson.id === lessonId
                ? { ...lesson, materials: [...lesson.materials, material] }
                : lesson));
            form.reset();
        }, 'Materyal eklendi.', 'Materyal eklenemedi.');
    }

    return (
        <div className="min-h-screen bg-gray-50">
            <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
                <header>
                    <Link to="/admin/lms" className="text-sm font-medium text-indigo-700 underline">E-Akademi yönetimi</Link>
                    <h1 className="mt-2 text-2xl font-bold text-slate-900">{isNew ? 'Yeni kurs' : 'Kurs düzenle'}</h1>
                </header>
                {readError && <div className="flex flex-wrap items-center gap-3">
                    <p role="alert" className="text-red-800">Kurs yüklenemedi.</p>
                    <Button type="button" variant="outline" onClick={() => {
                        setReadError(false);
                        setRevision(value => value + 1);
                    }}>Tekrar dene</Button>
                </div>}
                {!isNew && !course && !readError && <p role="status">Kurs yükleniyor…</p>}
                {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
                {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
                {course && <LegacyLmsMigrationAdmin courseId={courseId} sourceRevision={sourceRevision} />}
                {(isNew || course) && (
                    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
                        <form onSubmit={saveCourse} className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
                            <h2 className="mb-4 text-lg font-semibold">Kurs bilgileri</h2>
                            <fieldset disabled={busy} className="space-y-3">
                                <label className={labelClass}>Kurs başlığı
                                    <input name="title" required defaultValue={course?.title} className={inputClass} />
                                </label>
                                <label className={labelClass}>Açıklama
                                    <textarea name="description" rows={4} defaultValue={course?.description ?? ''} className={inputClass} />
                                </label>
                                <label className={labelClass}>Durum
                                    <select name="status" defaultValue={course?.status ?? 'DRAFT'} className={inputClass}>
                                        <option value="DRAFT">Taslak</option>
                                        <option value="ACTIVE">Yayında</option>
                                        {course && !['DRAFT', 'ACTIVE'].includes(course.status) && (
                                            <option value={course.status} disabled>{course.status}</option>
                                        )}
                                    </select>
                                </label>
                                <Button type="submit">Kursu kaydet</Button>
                            </fieldset>
                        </form>
                        {course && <section aria-labelledby="course-lessons" className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
                            <h2 id="course-lessons" className="mb-4 text-lg font-semibold">Dersler</h2>
                            <form onSubmit={addLesson}>
                                <fieldset disabled={busy} className="flex flex-wrap items-end gap-2">
                                    <label className={labelClass + ' min-w-0 flex-1'}>Yeni ders başlığı
                                        <input name="title" required className={inputClass} />
                                    </label>
                                    <Button type="submit" variant="outline">Ders ekle</Button>
                                </fieldset>
                            </form>
                            <ul className="mt-3 divide-y divide-slate-200">
                                {lessons.map(lesson => <li key={lesson.id} className="space-y-4 py-4">
                                    <form onSubmit={event => saveLesson(event, lesson.id)}>
                                        <fieldset disabled={busy} className="flex flex-wrap items-end gap-2">
                                            <label className={labelClass + ' min-w-0 flex-1'}>Ders başlığı
                                                <input name="title" required defaultValue={lesson.title} className={inputClass} />
                                            </label>
                                            <Button type="submit" variant="outline" size="sm">Dersi kaydet</Button>
                                            <Button type="button" variant="ghost" size="sm" onClick={() => deleteLesson(lesson)}>Dersi sil</Button>
                                        </fieldset>
                                    </form>
                                    {lesson.materials.length > 0 && <ul className="space-y-1 text-sm text-slate-700">
                                        {lesson.materials.map(material => <li key={material.id} className="break-words">
                                            <span className="mr-2 text-xs text-slate-600">{material.type === 'video' ? 'Video' : 'Doküman'}</span>
                                            {material.title}
                                        </li>)}
                                    </ul>}
                                    <details>
                                        <summary className="w-fit cursor-pointer text-sm font-medium text-indigo-700">Materyal ekle</summary>
                                        <form onSubmit={event => addMaterial(event, lesson.id)} className="mt-3">
                                            <fieldset disabled={busy} className="space-y-3">
                                                <label className={labelClass}>Tür
                                                    <select name="type" defaultValue="video" className={inputClass}>
                                                        <option value="video">Video</option>
                                                        <option value="doc">Doküman</option>
                                                    </select>
                                                </label>
                                                <label className={labelClass}>Materyal başlığı
                                                    <input name="title" required className={inputClass} />
                                                </label>
                                                <label className={labelClass}>Materyal bağlantısı
                                                    <input name="url" type="url" required className={inputClass} />
                                                </label>
                                                <Button type="submit" size="sm">Materyali kaydet</Button>
                                            </fieldset>
                                        </form>
                                    </details>
                                </li>)}
                            </ul>
                        </section>}
                    </div>
                )}
            </main>
        </div>
    );
}
