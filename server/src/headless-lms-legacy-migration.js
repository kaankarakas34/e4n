import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { groupError, isUuid } from './group-capacity.js';
import { draftOnly, readOutline, withCourseWrite } from './headless-lms-authoring.js';
import { authoringEnabled, courseWriter, headlessAdminRoute, supportedVideo, validCourseId } from './headless-lms-course.js';
import { legacyExamChoices } from './headless-lms-exams.js';

const importModuleTitle = 'Aktarılan dersler';
const batchSize = 8;
const invalid = () => groupError('HEADLESS_MIGRATION_INPUT', 'Kurs seçimini ve geçiş önizlemesini kontrol edin.', 400);
const destinationConflict = () => groupError('HEADLESS_MIGRATION_DRAFT_CONFLICT',
  'Bu taslakta başka içerik var. Kopyalama için boş bir taslak seçin.', 409);
const sourceChanged = () => groupError('HEADLESS_MIGRATION_SOURCE_CHANGED',
  'Eski kursun kopyalanabilir içeriği değişti. Önizlemeyi yenileyin. Yarım kalan kopya için yeni taslak kullanın.', 409);
const unavailable = () => groupError('HEADLESS_MIGRATION_UNAVAILABLE',
  'Kopyalama doğrulanamadı. Aynı taslağı seçerek tekrar deneyin.', 503);

function portableLink(material) {
  const value = material.url?.trim();
  if (!value || value.length > 2000 || !URL.canParse(value)) return null;
  const url = new URL(value);
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !hostname.includes('.')
    || isIP(hostname) || /\.(localhost|local|internal|lan|test)$/.test(hostname)) return null;
  const video = material.type === 'video' && supportedVideo(value);
  if (video && video.playback.type === 'youtube') return video.url;
  if (url.search || url.hash || /\/storage\/v1\/object\/(?:sign|authenticated)(?:\/|$)/i.test(url.pathname)) return null;
  return url.href;
}

async function readLegacyCourse(pool, courseId) {
  if (!isUuid(courseId)) throw invalid();
  const { rows: [course] } = await pool.query(`
    SELECT c.id, c.title,
      (SELECT count(*)::int FROM enrollments e WHERE e.course_id=c.id) AS enrollments,
      (SELECT count(*)::int FROM exams e WHERE e.course_id=c.id) AS exams,
      (SELECT count(*)::int FROM exam_attempts a JOIN exams e ON e.id=a.exam_id WHERE e.course_id=c.id) AS attempts,
      ARRAY(SELECT jsonb_build_object('id',l.id,'title',l.title,'materials',ARRAY(
        SELECT jsonb_build_object('title',m.title,'type',m.type,'url',m.url)
        FROM materials m WHERE m.lesson_id=l.id ORDER BY m.created_at,m.id
      )) FROM lessons l WHERE l.course_id=c.id ORDER BY l.order_index,l.created_at,l.id) AS lessons
    FROM courses c WHERE c.id=$1`, [courseId]);
  if (!course) throw groupError('HEADLESS_MIGRATION_COURSE_MISSING', 'Eski kurs bulunamadı.', 404);
  const lessons = course.lessons.map(lesson => {
    const links = lesson.materials.map(material => ({ title: material.title, url: portableLink(material) }));
    const portable = links.filter(link => link.url);
    return { id: lesson.id, title: lesson.title, links: portable, total: links.length, review: links.length - portable.length };
  });
  const transferable = lessons.filter(lesson => lesson.links.length).map(({ id, title, links }) => ({ id, title, links }));
  const fingerprint = createHash('sha256').update(JSON.stringify([course.id, transferable])).digest('hex');
  return { course, lessons, transferable, fingerprint };
}

function importedSettings(plan, lesson) {
  return {
    title: lesson.title, published: true, completion: 'manual',
    e4nLegacyImport: {
      sourceCourseId: plan.course.id, lessonId: lesson.id, fingerprint: plan.fingerprint, expectedCount: plan.transferable.length,
    },
    content: { type: 'plate', version: 1, config: lesson.links.map(link => ({
      type: 'p', children: [{ type: 'a', url: link.url, children: [{ text: link.title }] }],
    })) },
  };
}

async function copyBatch(course, read, plan) {
  draftOnly(course);
  const path = '/api/courses/' + course.id;
  const outline = await readOutline(read, course.id);
  if (outline.modules.length > 1 || (outline.modules.length === 1 && outline.modules[0].title !== importModuleTitle)) {
    throw destinationConflict();
  }
  const write = courseWriter();
  let module = outline.modules[0];
  if (!module) {
    const created = await write(path + '/modules', 'POST', { title: importModuleTitle });
    module = Array.isArray(created) && created.length === 1 ? created[0] : null;
    if (!validCourseId(module?.id) || module.courseId !== course.id || module.title !== importModuleTitle) throw unavailable();
  }
  const existing = (outline.lessons.get(module.id) ?? []).map(lesson => lesson.settings?.e4nLegacyImport);
  if (existing.some(item => item?.sourceCourseId !== plan.course.id) || new Set(existing.map(item => item.lessonId)).size !== existing.length) {
    throw destinationConflict();
  }
  const expected = new Set(plan.transferable.map(lesson => lesson.id));
  if (existing.some(item => item.fingerprint !== plan.fingerprint || !expected.has(item.lessonId)
    || item.expectedCount !== plan.transferable.length)) throw sourceChanged();
  const copied = new Set(existing.map(item => item.lessonId));
  const next = plan.transferable.filter(lesson => !copied.has(lesson.id)).slice(0, batchSize);
  for (const lesson of next) {
    const result = await write(path + '/modules/' + module.id + '/activities', 'POST', { settings: importedSettings(plan, lesson) });
    if (!Array.isArray(result)) throw unavailable();
  }
  const count = existing.length + next.length;
  return { draftId: course.id, copied: count, total: plan.transferable.length };
}

export function installHeadlessLmsLegacyMigration(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-migration/courses/:courseId', authenticateToken, headlessAdminRoute(pool, async req => {
    const { course, lessons, transferable, fingerprint } = await readLegacyCourse(pool, req.params.courseId);
    const examChoices = course.exams > 0 ? await legacyExamChoices(pool, course.id) : [];
    return {
      enabled: true, canCopy: authoringEnabled(),
      report: {
        title: course.title, fingerprint,
        exams: course.exams, examChoices, attempts: course.attempts, enrollments: course.enrollments, transferableLessons: transferable.length,
        lessons: lessons.map(({ id, title, links, total, review }) => ({ id, title, transferable: links.length, total, review })),
      },
    };
  }));

  app.post('/api/admin/membership/headless-migration/courses/:courseId/draft', authenticateToken, headlessAdminRoute(pool, async req => {
    if (!authoringEnabled()) throw groupError('HEADLESS_MIGRATION_DISABLED', 'Kurs içeriği yazma bağlantısı kapalı.', 404);
    const { draftId, fingerprint } = req.body ?? {};
    if (!validCourseId(draftId) || typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) throw invalid();
    const plan = await readLegacyCourse(pool, req.params.courseId);
    if (plan.fingerprint !== fingerprint) throw sourceChanged();
    if (!plan.transferable.length) throw groupError('HEADLESS_MIGRATION_EMPTY', 'Bu kursta kopyalanabilir bağlantı yok.', 409);
    return withCourseWrite(pool, draftId, (course, read) => copyBatch(course, read, plan));
  }));
}
