import { groupError, isUuid } from './group-capacity.js';
import { authoringEnabled, catalogueReader, headlessAdminRoute, publishedCourse } from './headless-lms-course.js';
import { memberCatalogue } from './headless-lms-assignments.js';
import { draftOnly, withCourseWrite } from './headless-lms-authoring.js';
import { courseAccess, requireCourseAccess } from './headless-lms-lessons.js';
import { gradeLmsExam } from './lms-exam-grading.js';
import { grantExamCredit } from './lms-exam-credit.js';
import { calculateMemberScore } from './utils/scoring.js';

const unavailable = () => groupError('HEADLESS_EXAM_UNAVAILABLE', 'Sınav erişime açık değil.', 404);
const invalid = () => groupError('HEADLESS_EXAM_INPUT', 'Sınav ve cevap bilgilerini kontrol edin.', 400);

async function readLegacyExams(db, courseId, examId = null) {
  if (!isUuid(courseId) || (examId !== null && !isUuid(examId))) throw invalid();
  const { rows } = await db.query(`SELECT e.id,e.title,e.pass_score,e.duration_minutes,
    ARRAY(SELECT to_jsonb(q) - 'exam_id' FROM questions q WHERE q.exam_id=e.id ORDER BY q.id) AS questions
    FROM exams e WHERE e.course_id=$1 AND ($2::uuid IS NULL OR e.id=$2)
    ORDER BY e.created_at,e.id`, [courseId, examId]);
  return rows;
}

function copyableExam(exam) {
  return Boolean(exam.title?.trim()) && Number.isInteger(exam.pass_score) && exam.pass_score >= 1 && exam.pass_score <= 100
    && exam.questions.length > 0 && exam.questions.every(question => {
      const { options, correct_answers: correct } = question;
      return ['single', 'multi'].includes(question.type) && Boolean(question.question_text?.trim())
        && Number.isInteger(question.score) && question.score > 0
        && Array.isArray(options) && options.length >= 2
        && options.every(option => typeof option === 'string' && option.trim())
        && new Set(options.map(option => option.trim())).size === options.length
        && Array.isArray(correct) && correct.length > 0
        && correct.every(answer => typeof answer === 'string' && options.some(option => option.trim() === answer.trim()))
        && new Set(correct.map(answer => answer.trim())).size === correct.length;
    });
}

export async function legacyExamChoices(db, courseId) {
  const rows = await readLegacyExams(db, courseId);
  return rows.map(exam => ({
    id: exam.id, title: exam.title, questionCount: exam.questions.length, canCopy: copyableExam(exam),
    multiQuestionCount: exam.questions.filter(question => Array.isArray(question.correct_answers) && question.correct_answers.length > 1).length,
  }));
}

async function openExam(pool, memberId, courseId, examId) {
  if (!isUuid(examId)) throw unavailable();
  const { params, openedAt } = await requireCourseAccess(pool, memberId, courseId);
  if (!await publishedCourse(catalogueReader(), courseId)) throw unavailable();
  const { rows: [exam] } = await pool.query(
    'SELECT id,title,source_exam_id,pass_score,duration_minutes,ceu_enabled,questions FROM membership_headless_lms_exams WHERE course_id=$1 AND id=$2',
    [courseId, examId]);
  if (!exam) throw unavailable();
  return { exam, params, receivedAt: openedAt };
}

const examEnded = () => groupError('HEADLESS_EXAM_TIME_EXPIRED', 'Sınav süresi doldu. Yeni bir deneme başlatın.', 409);
const startRequired = () => groupError('HEADLESS_EXAM_START_REQUIRED', 'Sınavı açıp geçerli denemeyi başlatın.', 409);

async function examSession(db, examId, memberId, at = null) {
  const { rows: [session] } = await db.query(`SELECT attempt_id, submitted_at IS NOT NULL AS submitted,
    expires_at <= COALESCE($3::timestamptz,statement_timestamp()) AS expired,
    greatest(0, extract(epoch FROM expires_at - statement_timestamp()) * 1000)::float8 AS remaining_ms
    FROM membership_headless_lms_exam_sessions WHERE exam_id=$1 AND member_id=$2`, [examId, memberId, at]);
  return session ?? null;
}

async function withExamSession(pool, params, examId, run) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['headless-exam:' + examId + ':' + params[0]]);
    const { rows: [{ allowed }] } = await client.query(`SELECT ${courseAccess} AS allowed`, params);
    if (!allowed) throw unavailable();
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (rollbackError) { releaseError = rollbackError; }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

function learnerExam(exam, session = null) {
  const active = session && !session.expired && !session.submitted;
  return { enabled: true, exam: {
    id: exam.id, title: exam.title, pass_score: exam.pass_score,
    durationMinutes: exam.duration_minutes,
    ceuEnabled: exam.ceu_enabled,
    expired: Boolean(session?.expired && !session.submitted),
    attempt: active ? { id: session.attempt_id, remainingMs: session.remaining_ms } : null,
    questions: exam.duration_minutes === null || active
      ? exam.questions.map(({ id, question_text, options, answer_mode }) => ({
        id, question_text, options, ...(answer_mode === 'all' ? { multiple: true } : {}),
      })) : [],
  } };
}

async function recordAttempt(db, params, exam, requestId, answers) {
  const questions = new Map(exam.questions.map(question => [question.id, question]));
  if (Object.entries(answers).some(([id, answer]) => {
    const question = questions.get(id);
    if (!question) return true;
    if (question.answer_mode !== 'all') return typeof answer !== 'string' || !question.options.includes(answer);
    return !Array.isArray(answer) || !answer.length || answer.length > question.options.length
      || new Set(answer).size !== answer.length || !answer.every(option => question.options.includes(option));
  })) {
    throw invalid();
  }
  const { score, passed } = gradeLmsExam(exam.questions, answers, exam.pass_score);
  const { rows: [result] } = await db.query(`INSERT INTO membership_headless_lms_exam_attempts
    (exam_id,member_id,request_id,score,passed)
    SELECT $4,$1,$5,$6,$7 WHERE ${courseAccess}
    ON CONFLICT (exam_id,member_id,request_id) DO UPDATE SET request_id=excluded.request_id
    RETURNING score,passed,ceu_status`, [...params, exam.id, requestId, score, passed]);
  if (!result) throw unavailable();
  return result;
}

export function installHeadlessLmsExams(app, { pool, authenticateToken }) {
  app.post('/api/admin/membership/headless-migration/courses/:courseId/exams', authenticateToken, headlessAdminRoute(pool, async req => {
    if (!authoringEnabled()) throw groupError('HEADLESS_EXAM_COPY_DISABLED', 'Kurs içeriği yazma bağlantısı kapalı.', 404);
    const { draftId, examId, grading = 'legacy' } = req.body ?? {};
    if (!isUuid(examId) || !isUuid(req.params.courseId) || !['legacy', 'all'].includes(grading)) throw invalid();
    return withCourseWrite(pool, draftId, async (draft, _read, client) => {
      draftOnly(draft);
      const { rows: [existing] } = await client.query(`SELECT id,title,
        CASE WHEN questions @> '[{"answer_mode":"all"}]'::jsonb THEN 'all'
             WHEN questions @> '[{"answer_mode":"legacy"}]'::jsonb THEN 'legacy' END AS grading
        FROM membership_headless_lms_exams WHERE course_id=$1 AND source_exam_id=$2`, [draft.id, examId]);
      if (existing) {
        // Verify the requested legacy course still owns this source before returning its snapshot.
        const { rows: [source] } = await client.query('SELECT id FROM exams WHERE course_id=$1 AND id=$2', [req.params.courseId, examId]);
        if (!source) throw unavailable();
        if (existing.grading && existing.grading !== grading) {
          throw groupError('HEADLESS_EXAM_GRADING_CONFLICT', 'Bu taslakta sınav farklı bir puanlama kuralıyla kayıtlı. Diğer kural için farklı bir taslak seçin.', 409);
        }
        return { exam: { id: existing.id, title: existing.title } };
      }
      const [source] = await readLegacyExams(client, req.params.courseId, examId);
      if (!source) throw unavailable();
      if (!copyableExam(source)) {
        throw groupError('HEADLESS_EXAM_FORMAT_UNSUPPORTED', 'Bu sınavın soruları aktarım öncesi incelenmeli.', 409);
      }
      const questions = source.questions.map(question => question.correct_answers.length > 1
        ? { ...question, answer_mode: grading } : question);
      const { rows: [exam] } = await client.query(`INSERT INTO membership_headless_lms_exams
        (course_id,course_title,source_exam_id,title,pass_score,questions,duration_minutes,created_by)
        SELECT $1,$2,$3,$4,$5,$6::jsonb,$7,u.id FROM users u WHERE u.id=$8 AND u.role='ADMIN' AND u.account_status='ACTIVE'
        RETURNING id,title`, [draft.id, draft.title, source.id, source.title, source.pass_score, JSON.stringify(questions),
        source.duration_minutes > 0 ? source.duration_minutes : null, req.user.id]);
      if (!exam) throw groupError('FORBIDDEN', 'Aktif yönetici yetkisi gerekiyor.', 403);
      return { exam };
    });
  }));

  app.get('/api/membership/headless-courses/:courseId/exams/:examId', authenticateToken, memberCatalogue(async req => {
    const { courseId, examId } = req.params;
    const { exam } = await openExam(pool, req.user.id, courseId, examId);
    const session = exam.duration_minutes === null ? null : await examSession(pool, exam.id, req.user.id);
    return learnerExam(exam, session);
  }));

  app.post('/api/membership/headless-courses/:courseId/exams/:examId/start', authenticateToken, memberCatalogue(async req => {
    const { courseId, examId } = req.params;
    const { exam, params } = await openExam(pool, req.user.id, courseId, examId);
    if (exam.duration_minutes === null) return learnerExam(exam);
    return withExamSession(pool, params, exam.id, async client => {
      const current = await examSession(client, exam.id, req.user.id);
      if (current && !current.expired && !current.submitted) return learnerExam(exam, current);
      const { rowCount } = await client.query(`INSERT INTO membership_headless_lms_exam_sessions
        (exam_id,member_id,attempt_id,started_at,expires_at)
        SELECT $4,$1,gen_random_uuid(),statement_timestamp(),statement_timestamp()+make_interval(mins=>$5)
        WHERE ${courseAccess}
        ON CONFLICT (exam_id,member_id) DO UPDATE SET attempt_id=excluded.attempt_id,
          started_at=excluded.started_at, expires_at=excluded.expires_at, submitted_at=NULL`, [...params, exam.id, exam.duration_minutes]);
      if (!rowCount) throw unavailable();
      return learnerExam(exam, await examSession(client, exam.id, req.user.id));
    });
  }));

  app.post('/api/membership/headless-courses/:courseId/exams/:examId/attempts', authenticateToken, memberCatalogue(async req => {
    const { courseId, examId } = req.params;
    const { requestId, answers } = req.body ?? {};
    if (!isUuid(requestId) || !answers || typeof answers !== 'object' || Array.isArray(answers)) throw invalid();
    const { exam, params, receivedAt } = await openExam(pool, req.user.id, courseId, examId);
    const timed = exam.duration_minutes !== null;
    const result = !timed && !exam.ceu_enabled ? await recordAttempt(pool, params, exam, requestId, answers)
      : await withExamSession(pool, params, exam.id, async client => {
        const { rows: [existing] } = await client.query(`SELECT score,passed,ceu_status FROM membership_headless_lms_exam_attempts
          WHERE exam_id=$1 AND member_id=$2 AND request_id=$3`, [exam.id, req.user.id, requestId]);
        if (existing) return existing;
        if (timed) {
          const current = await examSession(client, exam.id, req.user.id, receivedAt);
          if (!current || current.attempt_id !== requestId || current.submitted) throw startRequired();
          if (current.expired) throw examEnded();
        }
        const stored = await recordAttempt(client, params, exam, requestId, answers);
        if (timed) {
          await client.query(`UPDATE membership_headless_lms_exam_sessions SET submitted_at=statement_timestamp()
            WHERE exam_id=$1 AND member_id=$2`, [exam.id, req.user.id]);
        }
        if (stored.passed && exam.ceu_enabled) {
          stored.ceu_status = await grantExamCredit(client, { sourceExamId: exam.source_exam_id, userId: req.user.id, title: exam.title });
          await client.query(`UPDATE membership_headless_lms_exam_attempts SET ceu_status=$4
            WHERE exam_id=$1 AND member_id=$2 AND request_id=$3`, [exam.id, req.user.id, requestId, stored.ceu_status]);
          stored.newCredit = stored.ceu_status === 'earned';
        }
        return stored;
      });
    if (result.newCredit) {
      try { await calculateMemberScore(req.user.id); }
      catch (error) { console.error('Member score recalculation error:', error.code || 'UNKNOWN'); }
    }
    return { enabled: true, result: {
      score: result.score, passed: result.passed, pass_score: exam.pass_score,
      ...(result.ceu_status ? { creditStatus: result.ceu_status } : {}),
    } };
  }));
}
