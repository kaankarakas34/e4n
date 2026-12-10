import {
  activePilotMemberships, catalogueReader, headlessAdminRoute, headlessCatalogueEnabled,
  publishedCourse, readCourseWithModules, selectedCourseId, validCourseId,
} from './headless-lms-course.js';
import { groupError, isUuid, sendGroupMutationError } from './group-capacity.js';

const pageSize = 12;
const validScope = scope => scope === 'group' || scope === 'member';
const invalidInput = () => groupError('LMS_ASSIGNMENT_INVALID', 'Kurs ataması bilgileri geçersiz.', 400);
const targetUnavailable = () => groupError('LMS_ASSIGNMENT_TARGET_UNAVAILABLE', 'Aktif bir grup veya pilot üye seçin.', 404);
const noCourse = () => groupError('LMS_ASSIGNED_COURSE_UNAVAILABLE', 'Kurs erişime açık değil.', 404);

function pageOffset(page = '1') {
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) throw invalidInput();
  return (Number(page) - 1) * pageSize;
}

export function memberCatalogue(run) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!headlessCatalogueEnabled()) return res.json({ enabled: false });
      return res.json(await run(req));
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  };
}

export const assignmentMatchesMembership = `((a.scope='group' AND a.target_id=o.group_id)
  OR (a.scope='member' AND a.target_id=o.user_id))`;
const visibleAssignments = `FROM membership_headless_lms_assignments a
  WHERE a.revoked_at IS NULL AND EXISTS (${activePilotMemberships} AND o.user_id=$1 AND ${assignmentMatchesMembership})`;

export function installHeadlessLmsAssignments(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-assignment-targets', authenticateToken, headlessAdminRoute(pool, async req => {
    const { scope, search = '' } = req.query;
    if (!validScope(scope) || typeof search !== 'string' || search.length > 120) throw invalidInput();
    const term = search.trim();
    const offset = pageOffset(req.query.page);
    const groups = `SELECT id,name,NULL::text AS context FROM groups
      WHERE status='ACTIVE' AND strpos(lower(name),lower($1))>0
      ORDER BY name,id LIMIT $2 OFFSET $3`;
    const members = `SELECT u.id,u.name,string_agg(DISTINCT g.name, ' · ' ORDER BY g.name) AS context
      FROM (${activePilotMemberships}) p JOIN users u ON u.id=p.user_id JOIN groups g ON g.id=p.group_id
      WHERE strpos(lower(u.name),lower($1))>0 GROUP BY u.id
      ORDER BY u.name,u.id LIMIT $2 OFFSET $3`;
    const { rows } = await pool.query(scope === 'group' ? groups : members, [term, pageSize + 1, offset]);
    return { enabled: true, targets: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
  }));

  app.get('/api/admin/membership/headless-assignments', authenticateToken, headlessAdminRoute(pool, async req => {
    const offset = pageOffset(req.query.page);
    const { rows } = await pool.query(`SELECT a.id,a.scope,a.course_id AS "courseId",a.course_title AS "courseTitle",
      coalesce(g.name,u.name,a.target_label) AS "targetName"
      FROM membership_headless_lms_assignments a
      LEFT JOIN groups g ON a.scope='group' AND g.id=a.target_id
      LEFT JOIN users u ON a.scope='member' AND u.id=a.target_id
      WHERE a.revoked_at IS NULL ORDER BY a.assigned_at DESC,a.id DESC LIMIT $1 OFFSET $2`, [pageSize + 1, offset]);
    return { enabled: true, assignments: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
  }));

  app.post('/api/admin/membership/headless-assignments', authenticateToken, headlessAdminRoute(pool, async req => {
    const { scope, targetId, courseId } = req.body ?? {};
    if (!validScope(scope) || !isUuid(targetId) || !validCourseId(courseId)) throw invalidInput();
    const course = await publishedCourse(catalogueReader(), courseId);
    if (!course) throw noCourse();

    const target = scope === 'group'
      ? "SELECT name FROM groups WHERE id=$3 AND status='ACTIVE'"
      : `SELECT name FROM users WHERE id=$3 AND EXISTS(${activePilotMemberships} AND o.user_id=$3)`;
    const { rows: [assignment] } = await pool.query(`
      WITH actor AS (SELECT id FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'),
           target AS (${target})
      INSERT INTO membership_headless_lms_assignments(scope,target_id,target_label,course_id,course_title,assigned_by)
      SELECT $2,$3,target.name,$4,$5,actor.id FROM actor CROSS JOIN target
      ON CONFLICT(scope,target_id,course_id) WHERE revoked_at IS NULL
      DO UPDATE SET course_title=excluded.course_title,target_label=excluded.target_label
      RETURNING id`, [req.user.id, scope, targetId, courseId, course.title]);
    if (!assignment) throw targetUnavailable();
    return assignment;
  }));

  app.delete('/api/admin/membership/headless-assignments/:id', authenticateToken, headlessAdminRoute(pool, async req => {
    if (!isUuid(req.params.id)) throw invalidInput();
    const { rows } = await pool.query(`
      UPDATE membership_headless_lms_assignments a
      SET revoked_at=coalesce(a.revoked_at,clock_timestamp()),
          revoked_by=CASE WHEN a.revoked_at IS NULL THEN u.id ELSE a.revoked_by END
      FROM users u
      WHERE a.id=$1 AND u.id=$2 AND u.role='ADMIN' AND u.account_status='ACTIVE'
      RETURNING a.id`, [req.params.id, req.user.id]);
    if (!rows.length) throw groupError('LMS_ASSIGNMENT_NOT_FOUND', 'Kurs ataması bulunamadı.', 404);
    return { revoked: true };
  }));

  app.get('/api/membership/headless-assignments', authenticateToken, memberCatalogue(async req => {
    const offset = pageOffset(req.query.page);
    const commonCourse = await selectedCourseId(pool);
    const { rows } = await pool.query(`SELECT a.course_id ${visibleAssignments}
      AND a.course_id IS DISTINCT FROM $2
      GROUP BY a.course_id ORDER BY max(a.assigned_at) DESC,a.course_id LIMIT $3 OFFSET $4`,
    [req.user.id, commonCourse, pageSize + 1, offset]);
    const courses = [];
    if (rows.length) {
      const read = catalogueReader();
      const published = await Promise.all(rows.slice(0, pageSize).map(row => publishedCourse(read, row.course_id)));
      for (const course of published) {
        if (course) courses.push({ id: course.id, title: course.title });
      }
    }
    return { enabled: true, courses, hasNext: rows.length > pageSize };
  }));

  app.get('/api/membership/headless-assignments/:courseId', authenticateToken, memberCatalogue(async req => {
    const { courseId } = req.params;
    if (!validCourseId(courseId)) throw invalidInput();
    const { rows } = await pool.query(`SELECT 1 ${visibleAssignments} AND a.course_id=$2 LIMIT 1`, [req.user.id, courseId]);
    if (!rows.length) throw noCourse();
    const data = await readCourseWithModules(catalogueReader(), courseId);
    if (!data) throw noCourse();
    return { enabled: true, course: {
      title: data.course.title,
      description: data.course.description,
      modules: data.modules.map(({ id, title }) => ({ id, title })),
    } };
  }));
}
