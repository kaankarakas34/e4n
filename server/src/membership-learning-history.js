import { membershipPilotEnabled } from './membership-pilot.js';
import { groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { activePilotMemberships } from './headless-lms-course.js';

const pageSize = 20;
const kinds = new Set(['enrollment', 'exam', 'ceu']);

function historyCursor(value) {
  if (value === undefined) return [null, null];
  if (typeof value === 'string' && value.length <= 50) {
    const [kind, id, extra] = value.split(':');
    if (kinds.has(kind) && isUuid(id) && extra === undefined) return [id, kind];
  }
  throw groupError('LEARNING_HISTORY_CURSOR_INVALID', 'Eğitim geçmişini yeniden açın.', 400);
}

const historySql = `
  WITH permission AS (SELECT EXISTS (${activePilotMemberships} AND o.user_id=$1) AS allowed),
  history AS (
    SELECT 'enrollment'::text AS kind, e.id, c.title, e.enrolled_at AS occurred_at,
      NULL::text AS course_title, NULL::boolean AS completed, NULL::int AS score,
      NULL::boolean AS passed, NULL::text AS hours
    FROM enrollments e JOIN courses c ON c.id=e.course_id
    WHERE e.user_id=$1 AND (SELECT allowed FROM permission)
    UNION ALL
    SELECT 'exam', a.id, x.title, COALESCE(a.completed_at,a.started_at),
      c.title, a.completed_at IS NOT NULL,
      CASE WHEN a.completed_at IS NOT NULL THEN a.score END,
      CASE WHEN a.completed_at IS NOT NULL THEN a.passed END, NULL::text
    FROM exam_attempts a JOIN exams x ON x.id=a.exam_id JOIN courses c ON c.id=x.course_id
    WHERE a.user_id=$1 AND (SELECT allowed FROM permission)
    UNION ALL
    SELECT 'exam', a.id, e.title, a.submitted_at, e.course_title, true, a.score, a.passed, NULL::text
    FROM membership_headless_lms_exam_attempts a JOIN membership_headless_lms_exams e ON e.id=a.exam_id
    WHERE a.member_id=$1 AND (SELECT allowed FROM permission)
    UNION ALL
    SELECT 'ceu', e.id, e.title, e.completed_date, NULL::text, NULL::boolean,
      NULL::int, NULL::boolean, e.hours::text
    FROM education e WHERE e.user_id=$1 AND e.notes='LMS Sınav Başarısı'
      AND (SELECT allowed FROM permission)
  ),
  anchor AS (SELECT * FROM history WHERE id=$2::uuid AND kind=$3),
  page AS (
    SELECT h.* FROM history h
    WHERE $2::uuid IS NULL OR EXISTS (
      SELECT 1 FROM anchor a WHERE
        (COALESCE(h.occurred_at,'-infinity'::timestamptz), h.id, h.kind)
        < (COALESCE(a.occurred_at,'-infinity'::timestamptz), a.id, a.kind)
    )
    ORDER BY COALESCE(h.occurred_at,'-infinity'::timestamptz) DESC, h.id DESC, h.kind DESC
    LIMIT $4
  )
  SELECT allowed, ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM anchor)) AS cursor_valid,
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'kind', kind, 'id', id, 'title', title, 'occurredAt', occurred_at,
      'courseTitle', course_title, 'completed', completed, 'score', score, 'passed', passed, 'hours', hours
    ) ORDER BY COALESCE(occurred_at,'-infinity'::timestamptz) DESC,id DESC,kind DESC) FROM page),'[]'::jsonb) AS records
  FROM permission`;

export function installMembershipLearningHistory(app, { pool, authenticateToken }) {
  app.get('/api/membership/learning-history', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) return res.json({ enabled: false });
    try {
      const [id, kind] = historyCursor(req.query.cursor);
      const { rows: [result] } = await pool.query(historySql, [req.user.id, id, kind, pageSize + 1]);
      if (!result.allowed) return res.json({ enabled: false });
      if (!result.cursor_valid) throw groupError('LEARNING_HISTORY_CURSOR_STALE', 'Eğitim geçmişini yenileyin.', 409);
      const records = result.records.slice(0, pageSize);
      const last = records[records.length - 1];
      const nextCursor = result.records.length > pageSize ? last.kind + ':' + last.id : null;
      return res.json({ enabled: true, records, nextCursor });
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  });
}
