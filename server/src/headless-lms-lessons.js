import { canViewDocument, readDocumentBytes, sendDocumentAttachment } from './documents.js';
import { groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import {
  activePilotMemberships, activityVideos, catalogueReader, headlessCatalogueEnabled, publishedCourse, readCourseWithModules, validCourseId,
} from './headless-lms-course.js';
import { assignmentMatchesMembership, memberCatalogue } from './headless-lms-assignments.js';

const unavailable = () => groupError('LMS_LEARNING_CONTENT_UNAVAILABLE', 'Eğitim içeriği erişime açık değil.', 404);
export const courseAccess = `EXISTS (
  ${activePilotMemberships} AND o.user_id=$1 AND (
    $2=coalesce((SELECT course_id FROM membership_headless_lms_course WHERE singleton),$3::text)
    OR EXISTS (SELECT 1 FROM membership_headless_lms_assignments a
      WHERE a.course_id=$2 AND a.revoked_at IS NULL AND ${assignmentMatchesMembership})
  )
)`;

export async function requireCourseAccess(pool, userId, courseId) {
  if (!validCourseId(courseId)) throw unavailable();
  const params = [userId, courseId, process.env.HEADLESS_LMS_COURSE_ID || null];
  const { rows: [{ allowed, opened_at }] } = await pool.query(
    `SELECT ${courseAccess} AS allowed, statement_timestamp()::text AS opened_at`, params);
  if (!allowed) throw unavailable();
  return { params, openedAt: opened_at };
}

export function visibleLesson(activity) {
  return activity?.settings?.published === true && validCourseId(activity.id)
    && typeof activity.settings.title === 'string' && Boolean(activity.settings.title.trim());
}

function isManual(settings) {
  return settings?.completion === 'manual' || settings?.completion?.rule === 'manual';
}

function nodeText(node) {
  if (typeof node?.text === 'string') return node.text;
  return Array.isArray(node?.children) ? node.children.map(nodeText).join('') : '';
}

const textBlockTypes = new Map([
  ['p', 'paragraph'], ['h1', 'heading'], ['h2', 'heading'], ['h3', 'heading'],
  ['blockquote', 'quote'], ['code_block', 'code'],
]);

function lessonContent(settings) {
  const content = settings.content;
  if (content?.type !== 'plate' || content.version !== 1 || !Array.isArray(content.config)) {
    return { blocks: [], resources: [], videos: [] };
  }
  const blocks = [];
  const videos = activityVideos(content);
  const links = new Map(videos.map(video => [video.url, 'Videoyu aç']));
  for (const node of content.config) {
    const type = textBlockTypes.get(node?.type);
    const text = nodeText(node);
    if (type && text.trim()) blocks.push({ type, text });
    if (node?.type === 'ul' || node?.type === 'ol') {
      const items = Array.isArray(node.children) ? node.children.map(nodeText).filter(text => text.trim()) : [];
      if (items.length) blocks.push({ type: node.type === 'ol' ? 'ordered-list' : 'list', items });
    }
  }
  const pending = [...content.config].reverse();
  while (pending.length) {
    const node = pending.pop();
    if (node?.type === 'a' && typeof node.url === 'string' && URL.canParse(node.url)) {
      const url = new URL(node.url);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        links.set(url.href, nodeText(node).trim() || url.hostname);
      }
    }
    if (Array.isArray(node?.children)) for (const child of node.children.toReversed()) pending.push(child);
  }
  return { blocks, resources: [...links].map(([url, label]) => ({ url, label })), videos };
}

export async function readVisibleCourseLesson(read, courseId, lessonId) {
  if (!validCourseId(lessonId)) return null;
  const lesson = await read(`/api/courses/${courseId}/activities/${lessonId}`);
  if (!visibleLesson(lesson) || lesson.id !== lessonId || lesson.courseId !== courseId) return null;
  const content = lessonContent(lesson.settings);
  return {
    id: lesson.id,
    title: lesson.settings.title.trim(),
    canComplete: isManual(lesson.settings) && Boolean(content.blocks.length || content.resources.length),
    ...content,
  };
}

async function openLesson(read, courseId, lessonId) {
  if (!validCourseId(lessonId) || !await publishedCourse(read, courseId)) throw unavailable();
  const lesson = await readVisibleCourseLesson(read, courseId, lessonId);
  if (!lesson) throw unavailable();
  return lesson;
}

async function visibleLessonDocuments(db, params, lessonId, documentId = null) {
  const { rows } = await db.query(`
    SELECT d.id,d.title,d.filename,d.mime_type,d.size_bytes,d.uploaded_by,d.allowed_roles,u.role AS viewer_role
    FROM membership_headless_lms_lesson_documents link
    JOIN document_library d ON d.id=link.document_id
    JOIN users u ON u.id=$1
    WHERE link.course_id=$2 AND link.lesson_id=$4 AND link.removed_at IS NULL AND d.archived_at IS NULL
      AND ($5::uuid IS NULL OR d.id=$5) AND ${courseAccess}
    ORDER BY link.attached_at,d.id`, [...params, lessonId, documentId]);
  return rows.filter(document => canViewDocument(document, { id: params[0], role: document.viewer_role }));
}

async function lessonWithDocuments(pool, params, lesson) {
  const documents = await visibleLessonDocuments(pool, params, lesson.id);
  return { ...lesson, documents: documents.map(({ id, title, filename }) => ({ id, title, filename })) };
}

export function installHeadlessLmsLessons(app, { pool, authenticateToken }) {
  app.get('/api/membership/headless-courses/:courseId', authenticateToken, memberCatalogue(async req => {
    const { courseId } = req.params;
    await requireCourseAccess(pool, req.user.id, courseId);
    const [data, { rows: [progress] }] = await Promise.all([
      readCourseWithModules(catalogueReader(), courseId, true),
      pool.query(`SELECT
        ARRAY(SELECT lesson_id FROM membership_headless_lms_lesson_completions
          WHERE member_id=$1 AND course_id=$2) AS completed_ids,
        (SELECT lesson_id FROM membership_headless_lms_course_resume
          WHERE member_id=$1 AND course_id=$2) AS resume_lesson_id,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'lastResult',
          (SELECT jsonb_strip_nulls(jsonb_build_object('score',a.score,'passed',a.passed,'creditStatus',a.ceu_status))
           FROM membership_headless_lms_exam_attempts a WHERE a.exam_id=q.id AND a.member_id=$1
           ORDER BY a.submitted_at DESC,a.id DESC LIMIT 1)) ORDER BY q.created_at,q.id)
          FROM membership_headless_lms_exams q WHERE q.course_id=$2),'[]'::jsonb) AS exams`, [req.user.id, courseId]),
    ]);
    if (!data) throw unavailable();
    const completed = new Set(progress.completed_ids);
    const byModule = new Map();
    for (const activity of data.activities) {
      if (!visibleLesson(activity)) continue;
      const lessons = byModule.get(activity.moduleId) ?? [];
      lessons.push({ id: activity.id, title: activity.settings.title.trim(), completed: completed.has(activity.id) });
      byModule.set(activity.moduleId, lessons);
    }
    const modules = data.modules.map(module => ({ id: module.id, title: module.title, lessons: byModule.get(module.id) ?? [] }));
    const resumeLessonId = modules.some(module => module.lessons.some(lesson => lesson.id === progress.resume_lesson_id))
      ? progress.resume_lesson_id : null;
    return { enabled: true, course: {
      title: data.course.title, description: data.course.description, modules, resumeLessonId, exams: progress.exams,
    } };
  }));

  app.get('/api/membership/headless-courses/:courseId/lessons/:lessonId', authenticateToken, memberCatalogue(async req => {
    const { courseId, lessonId } = req.params;
    const { params } = await requireCourseAccess(pool, req.user.id, courseId);
    const lesson = await openLesson(catalogueReader(), courseId, lessonId);
    return { enabled: true, lesson: await lessonWithDocuments(pool, params, lesson) };
  }));

  app.post('/api/membership/headless-courses/:courseId/lessons/:lessonId/open', authenticateToken, memberCatalogue(async req => {
    const { courseId, lessonId } = req.params;
    const { params, openedAt } = await requireCourseAccess(pool, req.user.id, courseId);
    const lesson = await openLesson(catalogueReader(), courseId, lessonId);
    const { rows: [{ allowed }] } = await pool.query(`
      WITH permitted AS (SELECT 1 WHERE ${courseAccess}),
      recorded AS (
        INSERT INTO membership_headless_lms_course_resume (member_id,course_id,lesson_id,opened_at)
        SELECT $1,$2,$4,$5::timestamptz FROM permitted
        ON CONFLICT (member_id,course_id) DO UPDATE SET lesson_id=excluded.lesson_id, opened_at=excluded.opened_at
        WHERE membership_headless_lms_course_resume.opened_at < excluded.opened_at
      )
      SELECT EXISTS(SELECT 1 FROM permitted) AS allowed`, [...params, lesson.id, openedAt]);
    if (!allowed) throw unavailable();
    return { enabled: true, lesson: await lessonWithDocuments(pool, params, lesson) };
  }));

  app.get('/api/membership/headless-courses/:courseId/lessons/:lessonId/documents/:documentId/download',
    authenticateToken, async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      let client;
      let releaseError;
      try {
        const { courseId, lessonId, documentId } = req.params;
        if (!headlessCatalogueEnabled() || !isUuid(documentId)) throw unavailable();
        const { params } = await requireCourseAccess(pool, req.user.id, courseId);
        await openLesson(catalogueReader(), courseId, lessonId);
        client = await pool.connect();
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const [document] = await visibleLessonDocuments(client, params, lessonId, documentId);
        if (!document) throw unavailable();
        const bytes = await readDocumentBytes(client, document);
        await client.query('COMMIT');
        return sendDocumentAttachment(res, document, bytes);
      } catch (error) {
        if (client) {
          try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
        }
        return sendGroupMutationError(res, error);
      } finally {
        client?.release(releaseError);
      }
    });

  app.put('/api/membership/headless-courses/:courseId/lessons/:lessonId/completion', authenticateToken, memberCatalogue(async req => {
    const { courseId, lessonId } = req.params;
    const { params } = await requireCourseAccess(pool, req.user.id, courseId);
    const lesson = await openLesson(catalogueReader(), courseId, lessonId);
    if (!lesson.canComplete) {
      throw groupError('LMS_MANUAL_COMPLETION_UNAVAILABLE', 'Bu ders elle tamamlanamıyor.', 409);
    }
    const { rows: [{ allowed }] } = await pool.query(`
      WITH permitted AS (SELECT 1 WHERE ${courseAccess}),
      recorded AS (
        INSERT INTO membership_headless_lms_lesson_completions (member_id,course_id,lesson_id)
        SELECT $1,$2,$4 FROM permitted ON CONFLICT DO NOTHING
      )
      SELECT EXISTS(SELECT 1 FROM permitted) AS allowed`, [...params, lesson.id]);
    if (!allowed) throw unavailable();
    return { enabled: true, completed: true };
  }));
}
