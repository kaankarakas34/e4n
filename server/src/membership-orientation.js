import { isOrientationVideoUrl, membershipPilotEnabled } from './membership-pilot.js';
import { createHash } from 'node:crypto';
import { beginGroupMutation, groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { introAssigneeJoins, introAssigneeRole } from './membership-intro-assignment.js';
import { grantedDegrees } from './membership-degree-review.js';
import { trainingContributionSql } from './membership-training-contribution.js';
import { headlessLmsEnabled, listHeadlessOrientationVideos } from './headless-lms-course.js';

const enabled = () => membershipPilotEnabled();
const reviewPageSize = 25;
export const latestOrientationProgramFromSql = 'FROM membership_orientation_programs ORDER BY published_at DESC,id DESC LIMIT 1';
const activeVideos = `SELECT m.id,m.title,m.url,c.title AS course_title,l.title AS lesson_title
  FROM materials m JOIN lessons l ON l.id=m.lesson_id JOIN courses c ON c.id=l.course_id
  WHERE m.type='video' AND c.status='ACTIVE' AND c.group_id IS NULL`;
const unavailable = () => groupError('ORIENTATION_UNAVAILABLE', 'Yeni Üye başlangıç kaydı bulunamadı.', 404);
const activeOrientation = `FROM membership_offers o JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE'
  JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
  JOIN group_members gm ON gm.group_id=g.id AND gm.user_id=u.id AND gm.status='ACTIVE'
  LEFT JOIN membership_intro_tasks t ON t.offer_id=o.id
  LEFT JOIN membership_orientation_approvals a ON a.offer_id=o.id`;
const chairScope = `EXISTS(SELECT 1 FROM group_members chair
  JOIN users actor ON actor.id=chair.user_id AND actor.account_status='ACTIVE'
  WHERE chair.group_id=g.id AND chair.user_id=$1 AND chair.status='ACTIVE' AND chair.role='PRESIDENT')`;
export const completedOrientationPartnersSql = memberAlias => `SELECT partner.id,partner.name,max(meeting.meeting_date) AS completed_at
  FROM one_to_ones meeting JOIN group_members gm ON gm.group_id=o.group_id AND gm.status='ACTIVE'
    AND gm.user_id=CASE WHEN meeting.requester_id=${memberAlias}.id THEN meeting.partner_id ELSE meeting.requester_id END
  JOIN users partner ON partner.id=gm.user_id
  WHERE (meeting.requester_id=${memberAlias}.id OR meeting.partner_id=${memberAlias}.id) AND meeting.status='COMPLETED'
    AND meeting.meeting_date BETWEEN o.activated_at AND now()
  GROUP BY partner.id,partner.name`;

async function requireProgramAdmin(client, id, lock = false) {
  const { rows } = await client.query(
    "SELECT id FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'" + (lock ? ' FOR UPDATE' : ''), [id],
  );
  if (!rows.length) throw groupError('FORBIDDEN', 'Aktif yönetici yetkisi gerekiyor.', 403);
}

async function selectedLocalVideos(client, ids) {
  const { rows } = await client.query(activeVideos + ' AND m.id=ANY($1::uuid[])', [ids]);
  return rows;
}

async function transaction(pool, work) {
  const client = await pool.connect();
  try {
    await beginGroupMutation(client);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function orientationState(client, actorId, { offerId = null, lock = false } = {}) {
  const scope = offerId ? `o.id=$2 AND ${chairScope}` : "u.id=$1 AND u.role IS DISTINCT FROM 'ADMIN'";
  const membership = (await client.query(`SELECT o.id AS offer_id,g.id AS group_id,g.name AS group_name,u.id AS member_id,u.name AS member_name,
    to_jsonb(u)->'business_profile'->>'status' AS profile_status,
    ${offerId ? "encode(sha256(convert_to((to_jsonb(u)->'business_profile')::text,'UTF8')),'hex') AS profile_revision," : ''}
    assignee.name AS assigned_name,${introAssigneeRole} AS assigned_role,
    meeting.id AS first_birebir_id,meeting.meeting_date AS scheduled_for,t.completed_at AS first_completed_at,
    first_host.name AS first_birebir_host,
    meeting.meeting_date<=now() AND t.completed_at IS NULL AS first_birebir_awaiting_record,
    a.approved_at,a.evidence AS approved_evidence,partners.entries AS partners,g.meeting_dates,g.meeting_time::text,
    to_char(now() AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD HH24:MI:SS') AS local_now
    ${activeOrientation}
    ${introAssigneeJoins}
    LEFT JOIN one_to_ones meeting ON meeting.id=t.meeting_id AND meeting.requester_id=u.id
      AND meeting.status IN ('ACCEPTED','COMPLETED')
    LEFT JOIN users first_host ON first_host.id=meeting.partner_id
    CROSS JOIN LATERAL (SELECT coalesce(jsonb_agg(p ORDER BY p.completed_at,p.id),'[]'::jsonb) AS entries
      FROM (${completedOrientationPartnersSql('u')}) p) partners
    WHERE ${scope} AND o.activation_status='NEW_MEMBER'
    ORDER BY o.activated_at DESC,o.id DESC LIMIT 1 ${lock ? 'FOR UPDATE OF o,u' : ''}`, offerId ? [actorId, offerId] : [actorId])).rows[0];
  if (!membership) return null;

  const pinned = (await client.query(`SELECT p.*,r.rules_accepted_at,r.review_notified_at FROM membership_orientation_records r
    JOIN membership_orientation_programs p ON p.id=r.program_id WHERE r.offer_id=$1`, [membership.offer_id])).rows[0];
  const program = pinned ?? (await client.query(`SELECT * ${latestOrientationProgramFromSql}`)).rows[0];
  const nextDay = membership.meeting_time && Array.isArray(membership.meeting_dates)
    ? membership.meeting_dates.filter(date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      && (date + ' ' + membership.meeting_time) > membership.local_now).sort()[0] ?? null
    : null;
  const completedBirebirs = membership.partners.length;
  const canStudy = !!(program && membership.first_completed_at && completedBirebirs >= program.minimum_birebirs);
  const watchedRows = pinned ? (await client.query(
    'SELECT video_id,declared_watched_at FROM membership_orientation_video_completions WHERE offer_id=$1',
    [membership.offer_id])).rows : [];
  const watched = new Map(watchedRows.map(row => [row.video_id, row.declared_watched_at]));
  return { membership, program, pinned, canStudy, completedBirebirs, nextDay, nextTime: nextDay ? membership.meeting_time : null, watched };
}

function closingEvidence(state) {
  const { membership, pinned, program, watched, canStudy } = state;
  const profileStatus = ['draft', 'completed'].includes(membership.profile_status) ? membership.profile_status : 'not_started';
  const evidence = {
    firstBirebirCompletedAt: membership.first_completed_at,
    partners: membership.partners,
    profileCompleted: profileStatus === 'completed',
    profileStatus,
    version: pinned?.version ?? null,
    minimumBirebirs: program?.minimum_birebirs ?? null,
    videos: program?.videos.map(({ id, title }) => ({ id, title, declaredWatchedAt: watched.get(id) ?? null })) ?? [],
    rulesAcceptedAt: pinned?.rules_accepted_at ?? null,
    rulesText: pinned?.rules_accepted_at ? pinned.rules_text : null,
  };
  return { ...evidence, ready: !!(canStudy && evidence.profileCompleted && evidence.rulesAcceptedAt
    && evidence.videos.every(video => video.declaredWatchedAt)) };
}

function orientationReviewRevision(state, evidence) {
  const { offer_id, profile_revision } = state.membership;
  return createHash('sha256').update(JSON.stringify([offer_id, profile_revision, evidence])).digest('hex');
}

async function notifyOrientationReview(client, state) {
  if (!state || state.membership.approved_at || state.pinned?.review_notified_at || !closingEvidence(state).ready) return;
  const { offer_id: offerId, group_id: groupId, member_name: memberName } = state.membership;
  const path = '/group-management?' + new URLSearchParams({ tab: 'orientation-review', group: groupId, review: offerId });
  await client.query(`WITH recipients AS (
    SELECT actor.id FROM group_members chair
    JOIN users actor ON actor.id=chair.user_id AND actor.account_status='ACTIVE'
    WHERE chair.group_id=$2 AND chair.status='ACTIVE' AND chair.role='PRESIDENT'
  ), claimed AS (
    UPDATE membership_orientation_records SET review_notified_at=now()
    WHERE offer_id=$1 AND review_notified_at IS NULL AND EXISTS(SELECT 1 FROM recipients)
    RETURNING offer_id
  )
  INSERT INTO notifications(user_id,type,title,message,action_url)
  SELECT recipients.id,'SYSTEM','Yeni Üye değerlendirmesi hazır',$3,$4 FROM claimed CROSS JOIN recipients`,
  [offerId, groupId, memberName + ' giriş adımlarını tamamladı. Üyeliği değerlendirebilirsiniz.', path]);
}

export async function notifyOrientationReviewAfterProfile(client, userId) {
  if (enabled()) await notifyOrientationReview(client, await orientationState(client, userId));
}

function requireProgram(state, expectedVersion) {
  if (!state) throw unavailable();
  if (state.membership.approved_at) throw groupError('ORIENTATION_CLOSED', 'Giriş adımları tamamlanmış.');
  if (!state.program || state.program.version !== expectedVersion) {
    throw groupError('ORIENTATION_PROGRAM_CHANGED', 'Giriş eğitiminin güncel sürümünü yeniden açın.');
  }
  if (!state.canStudy) throw groupError('ORIENTATION_MEETINGS_REQUIRED', 'Önce gerekli ilk birebirleri tamamlayın.');
}

export async function assignCurrentOrientationProgram(client, offerId) {
  await client.query(`INSERT INTO membership_orientation_records(offer_id,program_id)
    SELECT $1,id FROM membership_orientation_programs ORDER BY published_at DESC,id DESC LIMIT 1
    ON CONFLICT(offer_id) DO NOTHING`, [offerId]);
}

export function installMembershipOrientation(app, { pool, authenticateToken }) {
  const route = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.status(404).json({ code: 'OFFER_CHECKOUT_DISABLED' });
    try {
      res.json(await run(req));
    } catch (error) {
      sendGroupMutationError(res, error);
    }
  };
  app.get('/api/membership/orientation', authenticateToken, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false, orientation: null });
    return route(async () => {
      const state = await orientationState(pool, req.user.id);
      if (!state) return { enabled: true, orientation: null };
      const { membership, program, pinned, watched, canStudy } = state;
      const [{ rows: [trainingContribution] }, { rows: [nextBirebir] }, { rows: badges }] = await Promise.all([
        pool.query(trainingContributionSql('$1'), [membership.member_id]),
        membership.approved_at ? { rows: [] } : pool.query(`SELECT meeting.id, meeting.meeting_date AS "startsAt", host.name AS "hostName"
          FROM membership_intro_followups followup
          JOIN one_to_ones meeting ON meeting.id=followup.meeting_id AND meeting.requester_id=$2
          JOIN users host ON host.id=meeting.partner_id
          WHERE followup.offer_id=$1 AND followup.completed_at IS NULL AND meeting.status='ACCEPTED'
            AND meeting.meeting_date>now()
          ORDER BY meeting.meeting_date,meeting.id LIMIT 1`, [membership.offer_id, membership.member_id]),
        pool.query(`SELECT badge.id,coalesce(nullif(btrim(badge.title),''),nullif(btrim(catalog.title),'')) AS title,
            CASE WHEN isfinite(badge.earned_at) THEN badge.earned_at END AS "earnedAt"
          FROM user_achievements badge LEFT JOIN achievements catalog ON catalog.id=badge.achievement_id
          WHERE badge.user_id=$1
          ORDER BY "earnedAt" DESC NULLS LAST,badge.id DESC`, [membership.member_id]),
      ]);
      return { enabled: true, orientation: {
        status: membership.approved_at ? 'MEMBER' : 'NEW_MEMBER',
        degree: membership.approved_at ? (await grantedDegrees(pool, [membership.member_id])).get(membership.member_id) ?? 'I' : null,
        approvedAt: membership.approved_at,
        groupName: membership.group_name,
        assignedName: membership.assigned_role ? membership.assigned_name : null,
        assignedRole: membership.assigned_role,
        firstBirebirId: membership.first_birebir_id,
        firstBirebirAt: membership.scheduled_for,
        firstBirebirHostName: membership.first_birebir_host,
        firstBirebirAwaitingRecord: membership.first_birebir_awaiting_record === true,
        firstBirebirCompletedAt: membership.first_completed_at,
        nextBirebir: nextBirebir ?? null,
        completedBirebirs: state.completedBirebirs,
        profileCompleted: membership.profile_status === 'completed',
        profileStatus: ['draft', 'completed'].includes(membership.profile_status) ? membership.profile_status : 'not_started',
        nextGroupDate: state.nextDay,
        nextGroupTime: state.nextTime,
        trainingContribution,
        badges: badges.filter(badge => badge.title),
        program: program ? {
          version: program.version,
          minimumBirebirs: program.minimum_birebirs,
          canStudy,
          videos: program.videos.map(video => ({
            id: video.id, title: video.title, lessonTitle: video.lesson_title, courseTitle: video.course_title,
            url: canStudy ? video.url : null, declaredWatchedAt: watched.get(video.id) ?? null,
            ...(canStudy && video.playback ? { playback: video.playback } : {}),
          })),
          rulesText: pinned?.rules_accepted_at || (canStudy && program.videos.every(video => watched.has(video.id)))
            ? program.rules_text : null,
          rulesAcceptedAt: pinned?.rules_accepted_at ?? null,
        } : null,
      } };
    })(req, res);
  });

  app.get('/api/membership/orientation-reviews', authenticateToken, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false, reviews: [], next: null });
    return route(async () => {
      const { groupId = null, after = null } = req.query;
      if (groupId !== null && !isUuid(groupId)) throw unavailable();
      const badCursor = () => groupError('ORIENTATION_REVIEW_CURSOR_INVALID', 'Değerlendirme listesini baştan açın.', 400);
      if (after !== null && !isUuid(after)) throw badCursor();
      const { rows: [result] } = await pool.query(`WITH anchor AS (
          SELECT r.rules_accepted_at,o.id FROM membership_orientation_records r
          JOIN membership_offers o ON o.id=r.offer_id
          JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
          WHERE o.id=$3::uuid AND r.rules_accepted_at IS NOT NULL
            AND ($2::uuid IS NULL OR g.id=$2) AND ${chairScope}
        ), page AS (
          SELECT o.id,g.id AS group_id,g.name AS group_name,u.name AS member_name,r.rules_accepted_at
          ${activeOrientation}
          JOIN membership_orientation_records r ON r.offer_id=o.id AND r.rules_accepted_at IS NOT NULL
          JOIN membership_orientation_programs p ON p.id=r.program_id
          WHERE ${chairScope} AND ($2::uuid IS NULL OR g.id=$2) AND o.activation_status='NEW_MEMBER'
            AND a.offer_id IS NULL AND t.completed_at IS NOT NULL AND u.business_profile->>'status'='completed'
            AND ($3::uuid IS NULL OR (r.rules_accepted_at,o.id)>(SELECT rules_accepted_at,id FROM anchor))
            AND (SELECT count(*) FROM (${completedOrientationPartnersSql('u')}) matches)>=p.minimum_birebirs
          ORDER BY r.rules_accepted_at,o.id LIMIT $4
        )
        SELECT ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS cursor_valid,
          coalesce((SELECT jsonb_agg(to_jsonb(page)-'rules_accepted_at' ORDER BY rules_accepted_at,id) FROM page),'[]'::jsonb) AS reviews`,
      [req.user.id, groupId, after, reviewPageSize + 1]);
      if (!result.cursor_valid) throw badCursor();
      const reviews = result.reviews.slice(0, reviewPageSize);
      return { enabled: true, reviews, next: result.reviews.length > reviewPageSize ? reviews.at(-1).id : null };
    })(req, res);
  });

  app.get('/api/membership/orientation-reviews/:offerId', authenticateToken, route(async req => {
    const { offerId } = req.params;
    if (!isUuid(offerId)) throw unavailable();
    const state = await orientationState(pool, req.user.id, { offerId });
    if (!state) throw unavailable();
    const evidence = state.membership.approved_evidence ?? closingEvidence(state);
    // Older approvals omitted the rules text. Use only the version tied to that approval.
    const rulesText = evidence.rulesAcceptedAt && state.pinned?.version === evidence.version
      ? state.pinned.rules_text : null;
    const feedbackContacts = !state.membership.approved_at && evidence.partners.length > 0
      ? (await pool.query(`SELECT partner.id,nullif(btrim(partner.email),'') AS email,nullif(btrim(partner.phone),'') AS phone
          FROM groups g
          JOIN group_members participant ON participant.group_id=g.id AND participant.status='ACTIVE'
          JOIN users partner ON partner.id=participant.user_id AND partner.account_status='ACTIVE'
          WHERE g.id=$2 AND g.status='ACTIVE' AND ${chairScope}
            AND partner.id=ANY($3::uuid[]) AND partner.id<>$1
            AND (nullif(btrim(partner.email),'') IS NOT NULL OR nullif(btrim(partner.phone),'') IS NOT NULL)
          ORDER BY partner.id`, [req.user.id, state.membership.group_id, evidence.partners.map(partner => partner.id)])).rows
      : [];
    return {
      memberName: state.membership.member_name,
      groupId: state.membership.group_id,
      groupName: state.membership.group_name,
      approvedAt: state.membership.approved_at,
      reviewRevision: state.membership.approved_at ? null : orientationReviewRevision(state, evidence),
      feedbackContacts,
      evidence: { ...evidence, rulesText: evidence.rulesText ?? rulesText },
    };
  }));

  app.post('/api/membership/orientation-reviews/:offerId/approve', authenticateToken, route(async req => {
    const { offerId } = req.params;
    if (!isUuid(offerId)) throw unavailable();
    if (req.body?.feedbackReviewed !== true) {
      throw groupError('ORIENTATION_FEEDBACK_REQUIRED', 'Görüşen üyelerden geri bildirim aldığınızı onaylayın.', 400);
    }
    return transaction(pool, async client => {
      const state = await orientationState(client, req.user.id, { offerId, lock: true });
      if (!state) throw unavailable();
      if (state.membership.approved_at) return { approvedAt: state.membership.approved_at };
      const evidence = closingEvidence(state);
      if (!evidence.ready) {
        throw groupError('ORIENTATION_REQUIREMENTS_INCOMPLETE', 'İlk birebirler, İş Profili, giriş videoları ve kural kabulünü kontrol edin.');
      }
      const revision = req.body?.reviewRevision;
      if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) {
        throw groupError('ORIENTATION_REVIEW_REQUIRED', 'Onaydan önce güncel değerlendirmeyi inceleyin.');
      }
      if (revision !== orientationReviewRevision(state, evidence)) {
        throw groupError('ORIENTATION_REVIEW_CHANGED', 'Değerlendirme bilgileri değişti. Güncel kaydı inceleyip tekrar teyit edin.');
      }
      const { rows: [approval] } = await client.query(`INSERT INTO membership_orientation_approvals(offer_id,approved_by,evidence)
        VALUES($1,$2,$3) RETURNING approved_at`, [offerId, req.user.id, JSON.stringify({ ...evidence, feedbackReviewed: true })]);
      await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
        VALUES($1,'SYSTEM','Derece I üyeliğiniz onaylandı','Giriş adımlarınız tamamlandı. Üyelik derecenizi ana sayfanızda görebilirsiniz.','/dashboard')`,
      [state.membership.member_id]);
      return { approvedAt: approval.approved_at };
    });
  }));

  app.get('/api/admin/membership/orientation-program', authenticateToken, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!enabled()) return res.json({ enabled: false });
    return route(async () => {
      await requireProgramAdmin(pool, req.user.id);
      const [programs, materials, remote] = await Promise.all([
        pool.query(`SELECT * ${latestOrientationProgramFromSql}`), pool.query(activeVideos + ' ORDER BY c.title,l.order_index,m.title,m.id'),
        listHeadlessOrientationVideos(pool)
          .then(videos => ({ videos, unavailable: false }))
          .catch(() => ({ videos: [], unavailable: true })),
      ]);
      return {
        enabled: true,
        program: programs.rows[0] ?? null,
        materials: [...materials.rows.filter(row => isOrientationVideoUrl(row.url)), ...remote.videos],
        ...(remote.unavailable ? { headlessUnavailable: true } : {}),
      };
    })(req, res);
  });

  app.post('/api/admin/membership/orientation-program', authenticateToken, route(async req => {
    const { version, rulesText, minimumBirebirs, videoIds } = req.body ?? {};
    if (typeof version !== 'string' || !version.trim() || version.length > 80 ||
      typeof rulesText !== 'string' || !rulesText.trim() || rulesText.length > 30000 ||
      !Number.isInteger(minimumBirebirs) || minimumBirebirs < 1 || minimumBirebirs > 100 ||
      !Array.isArray(videoIds) || videoIds.length < 1 || videoIds.length > 100 ||
      !videoIds.every(isUuid) || new Set(videoIds.map(id => id.toLowerCase())).size !== videoIds.length) {
      throw groupError('ORIENTATION_PROGRAM_INVALID', 'Sürümü, kuralları, birebir sayısını ve en az bir LMS videosunu seçin.', 400);
    }
    const orderedIds = videoIds.map(id => id.toLowerCase());
    let remoteById = new Map();
    if (headlessLmsEnabled()) {
      // Resolve remote sources before taking the orientation transaction lock.
      await requireProgramAdmin(pool, req.user.id);
      const local = await selectedLocalVideos(pool, orderedIds);
      if (local.length !== orderedIds.length) {
        remoteById = new Map((await listHeadlessOrientationVideos(pool)).map(video => [video.id, video]));
      }
    }
    return transaction(pool, async client => {
      await requireProgramAdmin(client, req.user.id, true);
      const localById = new Map((await selectedLocalVideos(client, orderedIds)).map(video => [video.id, video]));
      const selected = orderedIds.map(id => localById.get(id) ?? remoteById.get(id));
      if (selected.some(video => !video || !isOrientationVideoUrl(video.url))) {
        throw groupError('ORIENTATION_VIDEO_INVALID', 'Yayındaki ve giriş eğitimine açık videoları seçin.', 400);
      }
      const inserted = (await client.query(`INSERT INTO membership_orientation_programs
        (version,rules_text,minimum_birebirs,videos,published_by) VALUES($1,$2,$3,$4::jsonb,$5)
        ON CONFLICT(version) DO NOTHING RETURNING id,version`,
      [version.trim(), rulesText.trim(), minimumBirebirs, JSON.stringify(selected), req.user.id])).rows[0];
      if (!inserted) throw groupError('ORIENTATION_VERSION_EXISTS', 'Bu eğitim sürümü yayımlanmış. Yeni sürüm adı seçin.');
      return inserted;
    });
  }));

  app.post('/api/membership/orientation/videos/:videoId/watched', authenticateToken, route(async req => {
    const { videoId } = req.params;
    if (!isUuid(videoId) || req.body?.watched !== true) {
      throw groupError('ORIENTATION_VIDEO_CONFIRMATION_REQUIRED', 'Videoyu izlediğinizi onaylayın.', 400);
    }
    return transaction(pool, async client => {
      const state = await orientationState(client, req.user.id, { lock: true });
      requireProgram(state, req.body?.version);
      if (!state.program.videos.some(video => video.id === videoId.toLowerCase())) {
        throw groupError('ORIENTATION_VIDEO_UNAVAILABLE', 'Bu video giriş eğitiminde bulunmuyor.', 404);
      }
      await client.query(`INSERT INTO membership_orientation_records(offer_id,program_id)
        VALUES($1,$2) ON CONFLICT(offer_id) DO NOTHING`, [state.membership.offer_id, state.program.id]);
      await client.query(`INSERT INTO membership_orientation_video_completions(offer_id,video_id)
        VALUES($1,$2) ON CONFLICT(offer_id,video_id) DO NOTHING`, [state.membership.offer_id, videoId]);
      return { watched: true };
    });
  }));

  app.post('/api/membership/orientation/rules/accept', authenticateToken, route(async req => {
    if (req.body?.accepted !== true) throw groupError('ORIENTATION_RULES_CONFIRMATION_REQUIRED', 'Kuralları kabul ettiğinizi onaylayın.', 400);
    return transaction(pool, async client => {
      const state = await orientationState(client, req.user.id, { lock: true });
      requireProgram(state, req.body?.version);
      if (!state.pinned || !state.program.videos.every(video => state.watched.has(video.id))) {
        throw groupError('ORIENTATION_VIDEOS_REQUIRED', 'Önce zorunlu giriş videolarını tamamlayın.');
      }
      const record = (await client.query(`UPDATE membership_orientation_records
        SET rules_accepted_at=coalesce(rules_accepted_at,now()) WHERE offer_id=$1 RETURNING rules_accepted_at`,
      [state.membership.offer_id])).rows[0];
      await notifyOrientationReview(client, {
        ...state,
        pinned: { ...state.pinned, rules_accepted_at: record.rules_accepted_at },
      });
      return { acceptedAt: record.rules_accepted_at };
    });
  }));
}
