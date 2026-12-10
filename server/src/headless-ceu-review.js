import { membershipPilotEnabled } from './membership-pilot.js';
import { groupError, isUuid } from './group-capacity.js';
import { headlessAdminRoute } from './headless-lms-course.js';
import { achievementTitle, creditNote, creditTitle } from './lms-exam-credit.js';

const pageSize = 20;
const evidenceLimit = 5;
const pilotEnabled = () => membershipPilotEnabled();
const invalid = () => groupError('HEADLESS_CEU_REVIEW_INPUT', 'CEU inceleme listesini yeniden açın.', 400);
const unavailable = () => groupError('HEADLESS_CEU_REVIEW_UNAVAILABLE', 'CEU incelemesi bulunamadı.', 404);
const awaitingReview = `FROM membership_headless_lms_exam_attempts a
  JOIN membership_headless_lms_exams x ON x.id=a.exam_id
  LEFT JOIN users u ON u.id=a.member_id
  WHERE a.ceu_status='review' AND NOT EXISTS (
    SELECT 1 FROM membership_headless_lms_ceu_grants g
    WHERE g.source_exam_id=x.source_exam_id AND g.member_id=a.member_id
  )`;
const columns = `a.id, a.member_id, x.source_exam_id, x.title,
  x.course_title AS "courseTitle", a.score, a.submitted_at AS "submittedAt",
  COALESCE(u.name,'Üye kaydı bulunamadı') AS "memberName"`;

export function installHeadlessCeuReview(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-ceu-reviews', authenticateToken, headlessAdminRoute(pool, async req => {
    const cursor = req.query.cursor;
    if (cursor !== undefined && !isUuid(cursor)) throw invalid();
    const { rows: [page] } = await pool.query(`
      WITH pending AS (
        SELECT DISTINCT ON (a.member_id,x.source_exam_id) ${columns}
        ${awaitingReview} ORDER BY a.member_id,x.source_exam_id,a.submitted_at DESC,a.id DESC
      ),
      anchor AS (SELECT id,"submittedAt" FROM pending WHERE id=$1::uuid),
      visible AS (
        SELECT id,title,"courseTitle","memberName",score,"submittedAt" FROM pending p
        WHERE $1::uuid IS NULL OR EXISTS (
          SELECT 1 FROM anchor n WHERE (p."submittedAt",p.id)<(n."submittedAt",n.id)
        )
        ORDER BY "submittedAt" DESC,id DESC LIMIT $2
      )
      SELECT ($1::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS cursor_valid,
        COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v."submittedAt" DESC,v.id DESC) FROM visible v),'[]'::jsonb) AS reviews`,
    [cursor ?? null, pageSize + 1]);
    if (!page.cursor_valid) throw groupError('HEADLESS_CEU_REVIEW_STALE', 'CEU inceleme listesini yenileyin.', 409);
    const reviews = page.reviews.slice(0, pageSize);
    return { enabled: true, reviews, nextCursor: page.reviews.length > pageSize ? reviews.at(-1).id : null };
  }, pilotEnabled));

  app.get('/api/admin/membership/headless-ceu-reviews/:id', authenticateToken, headlessAdminRoute(pool, async req => {
    if (!isUuid(req.params.id)) throw invalid();
    const { rows: [review] } = await pool.query(`SELECT ${columns} ${awaitingReview} AND a.id=$1`, [req.params.id]);
    if (!review) throw unavailable();
    const { rows: [source] } = await pool.query('SELECT title FROM exams WHERE id=$1', [review.source_exam_id]);
    const titles = [...new Set([review.title, source?.title].filter(Boolean))];
    const [attempts, credits, achievements] = await Promise.all([
      pool.query(`SELECT score,COALESCE(completed_at,started_at) AS "recordedAt"
        FROM exam_attempts WHERE exam_id=$1 AND user_id=$2 AND passed=true
        ORDER BY COALESCE(completed_at,started_at) DESC NULLS LAST,id DESC LIMIT $3`,
      [review.source_exam_id, review.member_id, evidenceLimit]),
      pool.query(`SELECT title,hours::text,completed_date AS "recordedAt" FROM education
        WHERE user_id=$1 AND notes=$2 AND title=ANY($3::text[])
        ORDER BY completed_date DESC,id DESC LIMIT $4`,
      [review.member_id, creditNote, titles.map(creditTitle), evidenceLimit]),
      pool.query(`SELECT title,earned_at AS "recordedAt" FROM user_achievements
        WHERE user_id=$1 AND title=ANY($2::text[]) ORDER BY earned_at DESC NULLS LAST,id DESC LIMIT $3`,
      [review.member_id, titles.map(achievementTitle), evidenceLimit]),
    ]);
    return { enabled: true, review: {
      id: review.id, title: review.title, courseTitle: review.courseTitle, memberName: review.memberName,
      score: review.score, submittedAt: review.submittedAt, sourceTitle: source?.title ?? null,
      attempts: attempts.rows, creditCandidates: credits.rows, achievementCandidates: achievements.rows,
    } };
  }, pilotEnabled));
}
