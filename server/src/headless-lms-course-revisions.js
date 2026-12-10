import { isDeepStrictEqual } from 'node:util';
import { groupError } from './group-capacity.js';
import { authoringRoute, draftOnly, editableLesson, readCourse, readOutline, withCourseWrite } from './headless-lms-authoring.js';
import { activePilotMemberships, catalogueReader, courseWriter, headlessAdminRoute, selectedCourseId, validCourseId } from './headless-lms-course.js';
import { assignmentMatchesMembership } from './headless-lms-assignments.js';

const batchSize = 6;
const historyPageSize = 12;
const comparisonPageSize = 24;
const conflict = () => groupError('HEADLESS_REVISION_CONFLICT', 'Kopyalama için bu kaynağa ayrılmış boş bir taslak seçin.', 409);
const unsupported = () => groupError('HEADLESS_REVISION_CONTENT', 'Bu kursun tüm dersleri E4N metin düzenleyicisinde açılabiliyor olmalı.', 409);
const unavailable = () => groupError('HEADLESS_REVISION_UNAVAILABLE', 'Kurs kopyası doğrulanamadı. Aynı taslaktan yeniden deneyin.', 503);

async function makeSnapshot(client, read, source) {
  const [outline, { rows: documents }, { rows: exams }] = await Promise.all([
    readOutline(read, source.id),
    client.query(`SELECT link.lesson_id,link.document_id
      FROM membership_headless_lms_lesson_documents link JOIN document_library d ON d.id=link.document_id
      WHERE link.course_id=$1 AND link.removed_at IS NULL AND d.archived_at IS NULL
      ORDER BY link.attached_at,link.document_id`, [source.id]),
    client.query(`SELECT source_exam_id,title,pass_score,questions,duration_minutes,ceu_enabled
      FROM membership_headless_lms_exams WHERE course_id=$1 ORDER BY created_at,id`, [source.id]),
  ]);
  const documentsByLesson = new Map();
  for (const { lesson_id, document_id } of documents) {
    const ids = documentsByLesson.get(lesson_id) ?? [];
    ids.push(document_id);
    documentsByLesson.set(lesson_id, ids);
  }
  const modules = outline.modules.map(module => ({
    title: module.title,
    lessons: outline.lessons.get(module.id).map(activity => {
      if (!editableLesson(activity)) throw unsupported();
      const { title, e4nTextLesson, content, published, completion } = activity.settings;
      return {
        settings: { title, e4nTextLesson, content, published, completion, e4nRevisionSourceLesson: activity.id },
        documents: documentsByLesson.get(activity.id) ?? [],
      };
    }),
  }));
  if (!modules.some(module => module.lessons.length > 0)) throw unsupported();
  return { modules, exams };
}

async function prepareCopy(draft, read, client, sourceId, adminId) {
  draftOnly(draft);
  if (!validCourseId(sourceId) || sourceId === draft.id) throw conflict();
  const { rows: [previous] } = await client.query(`SELECT source_id,completed_at
    FROM membership_headless_lms_course_revisions WHERE draft_id=$1`, [draft.id]);
  if (previous) {
    if (previous.source_id !== sourceId) throw conflict();
    return { complete: previous.completed_at !== null };
  }
  const [source, target, { rows: [occupied] }] = await Promise.all([
    readCourse(read, sourceId),
    readOutline(read, draft.id),
    client.query(`SELECT EXISTS(SELECT 1 FROM membership_headless_lms_exams WHERE course_id=$1)
      OR EXISTS(SELECT 1 FROM membership_headless_lms_lesson_documents WHERE course_id=$1) AS occupied`, [draft.id]),
  ]);
  if (source.status !== 'published' || target.modules.length || occupied.occupied) throw conflict();
  const snapshot = await makeSnapshot(client, read, source);
  await client.query(`INSERT INTO membership_headless_lms_course_revisions(draft_id,source_id,source_title,snapshot,created_by)
    VALUES($1,$2,$3,$4::jsonb,$5)`, [draft.id, source.id, source.title, JSON.stringify(snapshot), adminId]);
  return { complete: false };
}

async function copyBatch(draft, read, client) {
  draftOnly(draft);
  const { rows: [job] } = await client.query(`SELECT snapshot,created_by,completed_at
    FROM membership_headless_lms_course_revisions WHERE draft_id=$1`, [draft.id]);
  if (!job) throw conflict();
  if (job.completed_at) return { complete: true };

  const outline = await readOutline(read, draft.id);
  const { modules, exams } = job.snapshot;
  if (outline.modules.length > modules.length) throw conflict();
  const pending = [];
  const links = [];
  const modulesPath = '/api/courses/' + draft.id + '/modules';
  for (const [index, source] of modules.entries()) {
    const target = outline.modules[index];
    if (!target) {
      pending.push({ path: modulesPath, body: { title: source.title } });
      continue;
    }
    const lessons = outline.lessons.get(target.id);
    if (target.title !== source.title || lessons.length > source.lessons.length) throw conflict();
    for (const [lessonIndex, lesson] of source.lessons.entries()) {
      const existing = lessons[lessonIndex];
      if (!existing) {
        pending.push({ path: modulesPath + '/' + target.id + '/activities', body: { settings: lesson.settings } });
        continue;
      }
      if (!isDeepStrictEqual(existing.settings, lesson.settings)) throw conflict();
      links.push(...lesson.documents.map(id => ({ lesson_id: existing.id, document_id: id })));
    }
  }

  if (pending.length) {
    for (const { path, body } of pending.slice(0, batchSize)) {
      if (!await courseWriter()(path, 'POST', body)) throw unavailable();
    }
    return { complete: false };
  }

  await client.query(`INSERT INTO membership_headless_lms_lesson_documents(course_id,lesson_id,document_id,attached_by)
    SELECT $1,l.lesson_id,l.document_id,$2
    FROM jsonb_to_recordset($3::jsonb) AS l(lesson_id text,document_id uuid)
    JOIN document_library d ON d.id=l.document_id AND d.archived_at IS NULL`, [draft.id, job.created_by, JSON.stringify(links)]);
  await client.query(`INSERT INTO membership_headless_lms_exams(course_id,course_title,source_exam_id,title,pass_score,questions,
    duration_minutes,ceu_enabled,created_by)
    SELECT $1,$2,e.source_exam_id,e.title,e.pass_score,e.questions,e.duration_minutes,e.ceu_enabled,$3
    FROM jsonb_to_recordset($4::jsonb) AS e(source_exam_id uuid,title text,pass_score integer,questions jsonb,
      duration_minutes integer,ceu_enabled boolean)`, [draft.id, draft.title, job.created_by, JSON.stringify(exams)]);
  await client.query(`UPDATE membership_headless_lms_course_revisions SET completed_at=clock_timestamp(),snapshot=NULL
    WHERE draft_id=$1`, [draft.id]);
  return { complete: true };
}

async function readCourseHistory(pool, courseId, page) {
  const read = catalogueReader();
  const course = await readCourse(read, courseId);
  if (course.status !== 'published') throw groupError('HEADLESS_REVISION_NOT_PUBLISHED', 'Yayındaki kursu seçin.', 404);
  const selected = await selectedCourseId(pool);
  const isCommon = course.id === selected;
  const [{ rows: [source] }, { rows: versions }, { rows: [progress] }] = await Promise.all([
    pool.query(`SELECT source_id AS id, source_title AS title
      FROM membership_headless_lms_course_revisions WHERE draft_id=$1`, [course.id]),
    pool.query(`SELECT draft_id,created_at,completed_at
      FROM membership_headless_lms_course_revisions WHERE source_id=$1
      ORDER BY created_at DESC,draft_id DESC LIMIT $2 OFFSET $3`,
    [course.id, historyPageSize + 1, (page - 1) * historyPageSize]),
    pool.query(`WITH members AS (
      SELECT DISTINCT o.user_id FROM (${activePilotMemberships}) AS o
      WHERE $2::boolean OR EXISTS(SELECT 1 FROM membership_headless_lms_assignments a
        WHERE a.course_id=$1 AND a.revoked_at IS NULL AND ${assignmentMatchesMembership})
    )
    SELECT count(*)::int AS "eligibleMembers",
      count(*) FILTER (WHERE EXISTS(SELECT 1 FROM membership_headless_lms_course_resume r
          WHERE r.member_id=m.user_id AND r.course_id=$1)
        OR EXISTS(SELECT 1 FROM membership_headless_lms_lesson_completions l
          WHERE l.member_id=m.user_id AND l.course_id=$1))::int AS "membersWithLessonProgress",
      count(*) FILTER (WHERE EXISTS(SELECT 1 FROM membership_headless_lms_exam_attempts a
          JOIN membership_headless_lms_exams e ON e.id=a.exam_id
          WHERE a.member_id=m.user_id AND e.course_id=$1))::int AS "membersWithExamResults"
    FROM members m`, [course.id, isCommon]),
  ]);
  const successors = await Promise.all(versions.slice(0, historyPageSize).map(async row => {
    let version;
    try {
      version = await readCourse(read, row.draft_id);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    return {
      id: row.draft_id, title: version?.title ?? null, status: version?.status ?? 'unavailable',
      copyComplete: row.completed_at !== null, createdAt: row.created_at,
    };
  }));
  return { enabled: true, course: { id: course.id, title: course.title }, isCommon, source: source ?? null,
    successors, hasNext: versions.length > historyPageSize, progress };
}

function orderedLessons(outline) {
  return outline.modules.flatMap((module, moduleIndex) => outline.lessons.get(module.id).map((activity, lessonIndex) => ({
    id: activity.id, settings: activity.settings ?? {}, moduleTitle: module.title, moduleIndex, lessonIndex,
    title: typeof activity.settings?.title === 'string' && activity.settings.title.trim() ? activity.settings.title.trim() : 'İsimsiz ders',
  })));
}

function lessonDifferences(before, after) {
  const fields = [];
  if (before.title !== after.title) fields.push('title');
  if (!isDeepStrictEqual(before.settings.content, after.settings.content)) fields.push('content');
  if (before.moduleTitle !== after.moduleTitle || before.moduleIndex !== after.moduleIndex || before.lessonIndex !== after.lessonIndex) {
    fields.push('order');
  }
  if (before.settings.published !== after.settings.published) fields.push('visibility');
  if (!isDeepStrictEqual(before.settings.completion, after.settings.completion)) fields.push('completion');
  return fields;
}

async function compareVersion(pool, courseId, page) {
  const read = catalogueReader();
  const target = await readCourse(read, courseId);
  const { rows: [revision] } = await pool.query(`SELECT source_id,completed_at
    FROM membership_headless_lms_course_revisions WHERE draft_id=$1`, [target.id]);
  if (!revision?.completed_at) {
    throw groupError('HEADLESS_REVISION_COMPARISON_UNAVAILABLE', 'Karşılaştırma için kaynak kurstan kopyalama tamamlanmalı.', 409);
  }
  const [source, sourceOutline, targetOutline, { rows: documents }] = await Promise.all([
    readCourse(read, revision.source_id),
    readOutline(read, revision.source_id),
    readOutline(read, target.id),
    pool.query(`SELECT l.course_id,l.lesson_id,d.id,d.title
      FROM membership_headless_lms_lesson_documents l JOIN document_library d ON d.id=l.document_id
      WHERE l.course_id=ANY($1::text[]) AND l.removed_at IS NULL AND d.archived_at IS NULL
      ORDER BY d.title,d.id`, [[revision.source_id, target.id]]),
  ]);
  const documentsByLesson = new Map();
  for (const { course_id, lesson_id, id, title } of documents) {
    const key = course_id + '/' + lesson_id;
    const items = documentsByLesson.get(key) ?? [];
    items.push({ id, title });
    documentsByLesson.set(key, items);
  }
  const files = (id, lesson) => documentsByLesson.get(id + '/' + lesson.id) ?? [];
  const originals = new Map(orderedLessons(sourceOutline).map(lesson => [lesson.id, lesson]));
  const counts = { added: 0, updated: 0, sourceOnly: 0, unchanged: 0 };
  const changes = [];
  for (const lesson of orderedLessons(targetOutline)) {
    const previous = originals.get(lesson.settings.e4nRevisionSourceLesson);
    const details = { lessonId: lesson.id, title: lesson.title, moduleTitle: lesson.moduleTitle };
    if (!previous) {
      counts.added++;
      changes.push({ ...details, status: 'added', addedDocuments: files(target.id, lesson).map(file => file.title) });
      continue;
    }
    originals.delete(previous.id);
    const fields = lessonDifferences(previous, lesson);
    const sourceFiles = files(source.id, previous);
    const targetFiles = files(target.id, lesson);
    const addedDocuments = targetFiles.filter(file => !sourceFiles.some(item => item.id === file.id)).map(file => file.title);
    const removedDocuments = sourceFiles.filter(file => !targetFiles.some(item => item.id === file.id)).map(file => file.title);
    if (fields.length || addedDocuments.length || removedDocuments.length) {
      counts.updated++;
      changes.push({ ...details, status: 'updated', fields, previousTitle: fields.includes('title') ? previous.title : null,
        addedDocuments, removedDocuments });
    } else counts.unchanged++;
  }
  for (const lesson of originals.values()) {
    counts.sourceOnly++;
    changes.push({ lessonId: lesson.id, title: lesson.title, moduleTitle: lesson.moduleTitle, status: 'sourceOnly' });
  }
  const start = (page - 1) * comparisonPageSize;
  return { enabled: true, source: { id: source.id, title: source.title }, target: { id: target.id, title: target.title }, counts,
    changes: changes.slice(start, start + comparisonPageSize), hasNext: changes.length > start + comparisonPageSize };
}

export function installHeadlessLmsCourseRevisions(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-course/:courseId/versions', authenticateToken, headlessAdminRoute(pool, req => {
    const { page = '1' } = req.query;
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
      throw groupError('HEADLESS_REVISION_HISTORY_INPUT', 'Sürüm geçmişi sayfası geçersiz.', 400);
    }
    return readCourseHistory(pool, req.params.courseId, Number(page));
  }));
  app.get('/api/admin/membership/headless-course/:courseId/version-comparison', authenticateToken, headlessAdminRoute(pool, req => {
    const { page = '1' } = req.query;
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) {
      throw groupError('HEADLESS_REVISION_HISTORY_INPUT', 'Karşılaştırma sayfası geçersiz.', 400);
    }
    return compareVersion(pool, req.params.courseId, Number(page));
  }));

  app.put('/api/admin/membership/headless-authoring/courses/:courseId/version-copy', authenticateToken,
    authoringRoute(pool, req => withCourseWrite(pool, req.params.courseId,
    (draft, read, client) => prepareCopy(draft, read, client, req.body?.sourceId, req.user.id), { continueRevision: true })));
  app.post('/api/admin/membership/headless-authoring/courses/:courseId/version-copy/continue', authenticateToken,
    authoringRoute(pool, req => withCourseWrite(pool, req.params.courseId,
    copyBatch, { continueRevision: true })));
}
