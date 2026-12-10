export const creditNote = 'LMS Sınav Başarısı';
const withSuffix = (title, suffix) => Array.from(title).slice(0, 255 - suffix.length).join('') + suffix;
export const creditTitle = title => withSuffix(title, ' Sınavı Tamamlandı');
export const achievementTitle = title => withSuffix(title, ' Başarısı');

async function writeLegacyCredit(client, userId, title) {
  const achievement = await client.query(`INSERT INTO user_achievements (user_id,title,description,icon,earned_at)
    VALUES($1,$2,'Sınavı başarıyla tamamladınız.','Award',NOW())
    ON CONFLICT (user_id,title) DO NOTHING RETURNING id`, [userId, achievementTitle(title)]);
  if (!achievement.rowCount) return null;
  const { rows: [education] } = await client.query(`INSERT INTO education (user_id,title,hours,completed_date,type,notes)
    VALUES($1,$2,1.0,NOW(),'WEBINAR',$3) RETURNING id`, [userId, creditTitle(title), creditNote]);
  return education.id;
}

export async function grantExamCredit(client, { sourceExamId, userId, title, legacyAttemptId = null }) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['lms-ceu:' + sourceExamId + ':' + userId]);
  const { rows: [{ granted, oldEvidence }] } = await client.query(`SELECT
    EXISTS(SELECT 1 FROM membership_headless_lms_ceu_grants WHERE source_exam_id=$1 AND member_id=$2) AS granted,
    (EXISTS(SELECT 1 FROM exam_attempts WHERE exam_id=$1 AND user_id=$2 AND passed=true AND id IS DISTINCT FROM $3::uuid)
      OR EXISTS(SELECT 1 FROM education WHERE user_id=$2 AND title=$4 AND notes=$5)) AS "oldEvidence"`,
  [sourceExamId, userId, legacyAttemptId, creditTitle(title), creditNote]);
  if (granted) return 'recorded';
  // Older credits contain no source exam ID. Keep their eligibility for manual review.
  if (oldEvidence) return 'review';

  const educationId = await writeLegacyCredit(client, userId, title);
  if (!educationId) return 'review';
  await client.query(`INSERT INTO membership_headless_lms_ceu_grants (source_exam_id,member_id,education_id)
    VALUES($1,$2,$3)`, [sourceExamId, userId, educationId]);
  return 'earned';
}

export async function grantLegacyExamCredit(client, userId, exam, attemptId) {
  const { rows: [{ ledgerExists }] } = await client.query(`SELECT
    to_regclass('public.membership_headless_lms_ceu_grants') IS NOT NULL AS "ledgerExists"`);
  if (!ledgerExists) return Boolean(await writeLegacyCredit(client, userId, exam.title));
  return (await grantExamCredit(client, { sourceExamId: exam.id, userId, title: exam.title, legacyAttemptId: attemptId })) === 'earned';
}
