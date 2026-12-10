import { isDeepStrictEqual } from 'node:util';
import { lessonTextBlocks } from '../../shared/headless-lesson-text.js';
import { groupError, isUuid } from './group-capacity.js';
import { authoringEnabled, catalogueReader, compareCourseSequence, courseWriter, headlessAdminRoute, supportedVideo, validCourseId } from './headless-lms-course.js';
import { readVisibleCourseLesson, visibleLesson } from './headless-lms-lessons.js';

const coursesPath = '/api/courses';
const pageSize = 20;
const unavailable = () => groupError('HEADLESS_AUTHORING_UNAVAILABLE', 'Kurs içeriği şu anda alınamadı.', 503);
const invalid = () => groupError('HEADLESS_AUTHORING_INPUT', 'Başlık ve ders içeriğini kontrol edin.', 400);
const missing = () => groupError('HEADLESS_AUTHORING_NOT_FOUND', 'Kurs, modül veya ders bulunamadı.', 404);
const published = () => groupError('HEADLESS_AUTHORING_PUBLISHED', 'Bu kurs yayımlanmış. Taslak işlemleri kapalı.', 409);

function textField(value, maxLength, required = true) {
  if (typeof value !== 'string' || value.length > maxLength || (required && !value.trim())) throw invalid();
  return value.trim();
}

function courseSummary(course) {
  return { id: course.id, title: course.title, description: course.description, status: course.status };
}

function validCourse(course) {
  return validCourseId(course?.id) && typeof course.title === 'string' && typeof course.description === 'string'
    && ['draft', 'published'].includes(course.status);
}

export async function readCourse(read, courseId) {
  if (!validCourseId(courseId)) throw missing();
  const course = await read(coursesPath + '/' + courseId);
  if (course === null) throw missing();
  if (!validCourse(course) || course.id !== courseId) throw unavailable();
  return course;
}

export async function readOutline(read, courseId) {
  const path = coursesPath + '/' + courseId;
  const [modules, activities] = await Promise.all([read(path + '/modules'), read(path + '/activities')]);
  const validItem = item => item?.courseId === courseId && validCourseId(item.id);
  if (!Array.isArray(modules) || modules.some(module => !validItem(module) || typeof module.title !== 'string')
    || !Array.isArray(activities) || activities.some(activity => !validItem(activity) || !validCourseId(activity.moduleId)
      || typeof activity.updatedAt !== 'string')) throw unavailable();
  const orderedModules = modules.toSorted(compareCourseSequence);
  const lessons = new Map(orderedModules.map(module => [module.id, []]));
  for (const activity of activities.toSorted(compareCourseSequence)) lessons.get(activity.moduleId)?.push(activity);
  return { modules: orderedModules, lessons };
}

const sameOrder = (current, expected) => current.length === expected.length && current.every((id, index) => id === expected[index]);
const validOrder = ids => Array.isArray(ids) && ids.length > 0 && ids.length <= 500
  && ids.every(validCourseId) && new Set(ids).size === ids.length;

function outlineOrder(outline, moduleId) {
  const items = moduleId === null ? outline.modules : outline.lessons.get(moduleId);
  if (!items) throw missing();
  return items.map(item => item.id);
}

async function saveOrder(course, read, body) {
  draftOnly(course);
  const { moduleId, currentIds, orderedIds } = body ?? {};
  if ((moduleId !== null && !validCourseId(moduleId)) || !validOrder(currentIds) || !validOrder(orderedIds)
    || currentIds.length !== orderedIds.length || !orderedIds.every(id => currentIds.includes(id))) {
    throw groupError('HEADLESS_AUTHORING_ORDER_INVALID', 'Ders ve modül sırasını kontrol edin.', 400);
  }
  const outline = await readOutline(read, course.id);
  const storedIds = outlineOrder(outline, moduleId);
  if (sameOrder(storedIds, orderedIds)) return { saved: true };
  if (!sameOrder(storedIds, currentIds)) {
    throw groupError('HEADLESS_AUTHORING_ORDER_STALE', 'Sıralama bu sırada değişti. Taslağı yenileyip tekrar deneyin.', 409);
  }

  const path = coursesPath + '/' + course.id + '/modules';
  const reorderPath = moduleId === null ? path + '/reorder' : path + '/' + moduleId + '/activities/reorder';
  if (!await courseWriter()(reorderPath, 'POST', { orderedIds })) throw missing();
  const saved = outlineOrder(await readOutline(read, course.id), moduleId);
  if (!sameOrder(saved, orderedIds)) throw unavailable();
  return { saved: true };
}

const videoBlock = url => ({ type: 'video', url, children: [{ text: '' }] });

export function editableLesson(activity) {
  const settings = activity.settings;
  const content = settings?.content;
  if (![1, 2].includes(settings?.e4nTextLesson) || settings.published !== true || settings.completion !== 'manual'
    || typeof settings.title !== 'string' || content?.type !== 'plate' || content.version !== 1
    || Object.keys(activity.assetUrls ?? {}).length || !Array.isArray(content.config) || !content.config.length) return null;
  const lastBlock = content.config.at(-1);
  const video = lastBlock?.type === 'video' ? supportedVideo(lastBlock.url) : null;
  const videoUrl = video && isDeepStrictEqual(lastBlock, videoBlock(video.url)) ? video.url : null;
  const config = videoUrl ? content.config.slice(0, -1) : content.config;
  if (settings.e4nTextLesson === 1) {
    if (config.some(node => node?.type !== 'p' || !Array.isArray(node.children)
      || node.children.length !== 1 || typeof node.children[0]?.text !== 'string')) return null;
    const body = config.map(node => node.children[0].text).join('\n');
    return body.trim() || videoUrl ? { content: body, format: 'text', videoUrl } : null;
  }
  const lines = [];
  for (const node of config) {
    const text = node?.children?.[0]?.text;
    if (node?.type === 'p' && typeof text === 'string') {
      lines.push(text);
    } else if (node?.type === 'h2' && typeof text === 'string') {
      lines.push('## ' + text);
    } else if (['ul', 'ol'].includes(node?.type) && Array.isArray(node.children)) {
      for (const [index, item] of node.children.entries()) {
        const label = item?.children?.[0]?.children?.[0]?.text;
        if (typeof label !== 'string') return null;
        lines.push((node.type === 'ol' ? `${index + 1}. ` : '- ') + label);
      }
    } else return null;
  }
  const body = lines.join('\n');
  if ((!body.trim() && !videoUrl) || !isDeepStrictEqual(config, lessonConfig(body, 'structured'))) return null;
  return { content: body, format: 'structured', videoUrl };
}

function lessonConfig(body, format) {
  return lessonTextBlocks(body, format).map(block => {
    if ('items' in block) {
      return {
        type: block.type === 'ordered-list' ? 'ol' : 'ul',
        children: block.items.map(text => ({ type: 'li', children: [{ type: 'lic', children: [{ text }] }] })),
      };
    }
    return { type: block.type === 'heading' ? 'h2' : 'p', children: [{ text: block.text }] };
  });
}

function lessonSettings(title, config, format) {
  return {
    title, e4nTextLesson: format === 'structured' ? 2 : 1, published: true, completion: 'manual',
    content: { type: 'plate', version: 1, config },
  };
}

export function authoringRoute(pool, run) {
  return headlessAdminRoute(pool, async req => {
    if (authoringEnabled()) return run(req);
    if (req.method === 'GET') return { enabled: false };
    throw groupError('HEADLESS_AUTHORING_DISABLED', 'Kurs içeriği yazma bağlantısı kapalı.', 404);
  });
}

export async function withCourseWrite(pool, courseId, run, { continueRevision = false } = {}) {
  if (!validCourseId(courseId)) throw missing();
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    // Keep draft edits and publication ordered across E4N server instances.
    const { rows: [{ locked }] } = await client.query(
      "SELECT pg_try_advisory_xact_lock(hashtextextended('headless-authoring:' || $1,0)) AS locked", [courseId]);
    if (!locked) throw groupError('HEADLESS_AUTHORING_BUSY', 'Kurs şu anda kaydediliyor. Sayfayı güncelleyip tekrar deneyin.', 409);
    if (!continueRevision && (await client.query(
      'SELECT 1 FROM membership_headless_lms_course_revisions WHERE draft_id=$1 AND completed_at IS NULL', [courseId])).rowCount) {
      throw groupError('HEADLESS_REVISION_PENDING', 'Önce kurs kopyalamayı tamamlayın.', 409);
    }
    const read = catalogueReader();
    const course = await readCourse(read, courseId);
    const result = await run(course, read, client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

export function draftOnly(course) {
  if (course.status !== 'draft') throw published();
}

function publicationState(lessons) {
  const imported = lessons.filter(lesson => lesson.settings?.e4nLegacyImport).map(lesson => lesson.settings.e4nLegacyImport);
  const first = imported[0];
  const validImport = !!first && isUuid(first.sourceCourseId) && typeof first.fingerprint === 'string'
    && Number.isSafeInteger(first.expectedCount) && first.expectedCount === imported.length
    && new Set(imported.map(item => item.lessonId)).size === imported.length
    && imported.every(item => item.sourceCourseId === first.sourceCourseId && item.fingerprint === first.fingerprint
      && item.expectedCount === first.expectedCount && isUuid(item.lessonId));
  if (first && !validImport) return 'incomplete_import';
  return validImport || lessons.some(lesson => editableLesson(lesson) !== null) ? 'ready' : 'empty';
}

async function saveLesson(course, read, moduleId, lessonId, body) {
  draftOnly(course);
  const title = textField(body?.title, 200);
  const content = textField(body?.content, 20000, false).replace(/\r\n?/g, '\n');
  const format = body.format ?? 'text';
  if (format !== 'text' && format !== 'structured') throw invalid();
  let videoUrl = null;
  if (body.videoUrl !== undefined && body.videoUrl !== null) {
    const link = textField(body.videoUrl, 2000, false);
    if (link) {
      const video = supportedVideo(link);
      if (!video || video.url.length > 2000) {
        throw groupError('HEADLESS_AUTHORING_VIDEO', 'YouTube veya doğrudan HTTPS MP4, WebM ya da OGV bağlantısı girin.', 400);
      }
      videoUrl = video.url;
    }
  }
  const outline = await readOutline(read, course.id);
  const lessons = outline.lessons.get(moduleId);
  if (!lessons) throw missing();
  const lesson = lessonId ? lessons.find(item => item.id === lessonId) : null;
  if (lessonId && !lesson) throw missing();
  const previous = lesson ? editableLesson(lesson) : null;
  if (lesson && !previous) throw groupError('HEADLESS_AUTHORING_FORMAT', 'Bu ders kendi içerik düzenleyicisinden güncellenebilir.', 409);
  if (body.videoUrl === undefined) videoUrl = previous?.videoUrl ?? null;
  if (!content && !videoUrl) throw invalid();
  const config = lessonConfig(content, format);
  if (videoUrl) config.push(videoBlock(videoUrl));
  const settings = lessonSettings(title, config, format);
  const savedContent = format === 'structured' ? textField(editableLesson({ settings })?.content, 20000, false) : content;
  const matches = (item, prior) => prior?.content === savedContent && prior.format === format
    && prior.videoUrl === videoUrl && item.settings.title === title;
  const path = coursesPath + '/' + course.id + '/modules/' + moduleId + '/activities';
  if (lesson) {
    if (matches(lesson, previous)) return { saved: true };
    if (body.revision !== lesson.updatedAt) {
      throw groupError('HEADLESS_AUTHORING_STALE', 'Ders bu sırada güncellendi. Taslağı yeniden açın.', 409);
    }
    if (!await courseWriter()(path + '/' + lessonId, 'PATCH', { settings: { ...lesson.settings, ...settings } })) {
      throw missing();
    }
  } else if (!lessons.some(lesson => matches(lesson, editableLesson(lesson)))) {
    if (!await courseWriter()(path, 'POST', { settings })) throw missing();
  }
  return { saved: true };
}

export function installHeadlessLmsAuthoring(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-authoring/courses', authenticateToken, authoringRoute(pool, async req => {
    const { page = '1', search = '' } = req.query;
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) throw invalid();
    const query = new URLSearchParams({ page, pageSize: String(pageSize), status: 'draft', search: textField(search, 200, false) });
    const result = await catalogueReader()(coursesPath + '?' + query);
    if (!Array.isArray(result?.rows) || !Number.isSafeInteger(result.total)
      || result.rows.some(course => !validCourse(course) || course.status !== 'draft')) throw unavailable();
    return { enabled: true, courses: result.rows.map(courseSummary), hasNext: Number(page) * pageSize < result.total };
  }));

  app.post('/api/admin/membership/headless-authoring/courses', authenticateToken, authoringRoute(pool, async req => {
    const title = textField(req.body?.title, 200);
    const description = textField(req.body?.description ?? '', 5000, false);
    const course = await courseWriter()(coursesPath, 'POST', { title, description });
    if (!validCourse(course) || course.status !== 'draft') throw unavailable();
    return { course: courseSummary(course) };
  }));

  app.get('/api/admin/membership/headless-authoring/courses/:courseId', authenticateToken, authoringRoute(pool, async req => {
    const read = catalogueReader();
    const course = await readCourse(read, req.params.courseId);
    draftOnly(course);
    const [outline, { rows: exams }, { rows: linkedDocuments }, { rows: [versionCopy] }] = await Promise.all([
      readOutline(read, course.id),
      pool.query(`SELECT id,title,pass_score,duration_minutes AS "durationMinutes",ceu_enabled AS "ceuEnabled",
        CASE WHEN questions @> '[{"answer_mode":"all"}]'::jsonb THEN 'all'
             WHEN questions @> '[{"answer_mode":"legacy"}]'::jsonb THEN 'legacy' END AS "multiGrading"
        FROM membership_headless_lms_exams WHERE course_id=$1 ORDER BY created_at,id`, [course.id]),
      pool.query(`SELECT link.lesson_id,d.id,d.title,d.filename
        FROM membership_headless_lms_lesson_documents link JOIN document_library d ON d.id=link.document_id
        WHERE link.course_id=$1 AND link.removed_at IS NULL AND d.archived_at IS NULL
        ORDER BY link.attached_at,d.id`, [course.id]),
      pool.query(`SELECT source_id AS "sourceId",source_title AS "sourceTitle",(completed_at IS NOT NULL) AS complete
        FROM membership_headless_lms_course_revisions WHERE draft_id=$1`, [course.id]),
    ]);
    const documentsByLesson = new Map();
    for (const { lesson_id, ...document } of linkedDocuments) {
      const documents = documentsByLesson.get(lesson_id) ?? [];
      documents.push(document);
      documentsByLesson.set(lesson_id, documents);
    }
    return { enabled: true, course: { ...courseSummary(course),
      exams, versionCopy: versionCopy ?? null,
      publicationState: publicationState([...outline.lessons.values()].flat()), modules: outline.modules.map(module => ({
      id: module.id, title: module.title, lessons: outline.lessons.get(module.id).map(activity => ({
        id: activity.id, title: typeof activity.settings?.title === 'string' ? activity.settings.title : 'İsimsiz ders',
        revision: activity.updatedAt, previewable: visibleLesson(activity), ...(editableLesson(activity) ?? { content: null, format: 'text', videoUrl: null }),
        documents: documentsByLesson.get(activity.id) ?? [],
      })),
    })) } };
  }));

  app.get('/api/admin/membership/headless-authoring/courses/:courseId/lessons/:lessonId/preview',
    authenticateToken, authoringRoute(pool, async req => {
      const read = catalogueReader();
      const course = await readCourse(read, req.params.courseId);
      draftOnly(course);
      const lesson = await readVisibleCourseLesson(read, course.id, req.params.lessonId);
      if (!lesson) throw missing();
      return { enabled: true, lesson };
    }));

  app.post('/api/admin/membership/headless-authoring/courses/:courseId/modules', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, async (course, read) => {
      draftOnly(course);
      const title = textField(req.body?.title, 200);
      const modules = await read(coursesPath + '/' + course.id + '/modules');
      if (!Array.isArray(modules)) throw unavailable();
      if (!modules.some(module => module.title === title)
        && !await courseWriter()(coursesPath + '/' + course.id + '/modules', 'POST', { title })) throw missing();
      return { saved: true };
    })));

  app.post('/api/admin/membership/headless-authoring/courses/:courseId/modules/:moduleId/lessons', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, (course, read) => saveLesson(course, read, req.params.moduleId, null, req.body))));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/modules/:moduleId/lessons/:lessonId', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, (course, read) => saveLesson(course, read, req.params.moduleId, req.params.lessonId, req.body))));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/order', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, (course, read) => saveOrder(course, read, req.body))));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/lessons/:lessonId/documents/:documentId',
    authenticateToken, authoringRoute(pool, req => withCourseWrite(pool, req.params.courseId, async (course, read, client) => {
      draftOnly(course);
      const { lessonId, documentId } = req.params;
      const { attached } = req.body ?? {};
      if (!validCourseId(lessonId) || !isUuid(documentId) || typeof attached !== 'boolean') {
        throw groupError('HEADLESS_LESSON_DOCUMENT_INPUT', 'Ders ve belge seçimini kontrol edin.', 400);
      }
      const outline = await readOutline(read, course.id);
      if (![...outline.lessons.values()].some(lessons => lessons.some(lesson => lesson.id === lessonId))) throw missing();
      const { rows: [admin] } = await client.query(
        "SELECT id FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE' FOR SHARE", [req.user.id]);
      if (!admin) throw groupError('HEADLESS_LESSON_DOCUMENT_FORBIDDEN', 'Ders dosyalarını yönetme yetkiniz yok.', 403);

      const link = [course.id, lessonId, documentId];
      if (!attached) {
        await client.query(`UPDATE membership_headless_lms_lesson_documents SET removed_at=clock_timestamp()
          WHERE course_id=$1 AND lesson_id=$2 AND document_id=$3 AND removed_at IS NULL`, link);
        return { document: null };
      }
      const { rows: [document] } = await client.query(
        'SELECT id,title,filename FROM document_library WHERE id=$1 AND archived_at IS NULL FOR SHARE', [documentId]);
      if (!document) throw groupError('HEADLESS_LESSON_DOCUMENT_NOT_FOUND', 'Kitaplıkta etkin belge bulunamadı.', 404);
      await client.query(`INSERT INTO membership_headless_lms_lesson_documents (course_id,lesson_id,document_id,attached_by)
        VALUES($1,$2,$3,$4) ON CONFLICT (course_id,lesson_id,document_id) DO UPDATE
        SET removed_at=NULL, attached_at=excluded.attached_at, attached_by=excluded.attached_by
        WHERE membership_headless_lms_lesson_documents.removed_at IS NOT NULL`, [...link, admin.id]);
      return { document };
    })));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/publication', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, async (course, read) => {
      if (course.status === 'published') return { course: courseSummary(course) };
      const outline = await readOutline(read, course.id);
      const state = publicationState([...outline.lessons.values()].flat());
      if (state === 'incomplete_import') {
        throw groupError('HEADLESS_AUTHORING_IMPORT_INCOMPLETE', 'Kursu yayımlamadan önce eski derslerin kopyalanmasını tamamlayın.', 409);
      }
      if (state === 'empty') {
        throw groupError('HEADLESS_AUTHORING_EMPTY', 'Kursu yayımlamak için en az bir ders ekleyin.', 409);
      }
      const result = await courseWriter()(coursesPath + '/' + course.id, 'PATCH', { status: 'published' });
      if (!validCourse(result) || result.id !== course.id || result.status !== 'published') throw unavailable();
      return { course: courseSummary(result) };
    })));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/exams/:examId/ceu', authenticateToken, authoringRoute(pool, req =>
    withCourseWrite(pool, req.params.courseId, async (course, _read, client) => {
      draftOnly(course);
      const { enabled } = req.body ?? {};
      if (typeof enabled !== 'boolean' || !isUuid(req.params.examId)) throw invalid();
      const { rows: [exam] } = await client.query(`UPDATE membership_headless_lms_exams
        SET ceu_enabled=$3 WHERE course_id=$1 AND id=$2
        AND EXISTS(SELECT 1 FROM users WHERE id=$4 AND role='ADMIN' AND account_status='ACTIVE')
        RETURNING id,ceu_enabled AS "ceuEnabled"`, [course.id, req.params.examId, enabled, req.user.id]);
      if (!exam) throw missing();
      return { exam };
    })));
}
