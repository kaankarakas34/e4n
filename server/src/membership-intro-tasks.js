import { membershipPilotEnabled } from './membership-pilot.js';
import { beginGroupMutation, groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { calculateMemberScore } from './utils/scoring.js';
import { groupCoordinatorScope, introAssigneeJoins, introAssigneeRole } from './membership-intro-assignment.js';
import { completedOrientationPartnersSql, latestOrientationProgramFromSql } from './membership-orientation.js';

const taskPageSize = 25;
const taskStatuses = new Set(['TO_PLAN', 'SCHEDULED', 'TO_RECORD', 'COMPLETED']);

const taskSource = `FROM membership_intro_tasks t JOIN membership_offers o ON o.id=t.offer_id
  JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
  JOIN users member ON member.id=o.user_id AND member.account_status='ACTIVE'
  JOIN group_members membership ON membership.user_id=member.id AND membership.group_id=g.id AND membership.status='ACTIVE'
  JOIN users actor ON actor.id=$1 AND actor.account_status='ACTIVE'
  LEFT JOIN group_members actor_membership ON actor_membership.user_id=actor.id
    AND actor_membership.group_id=g.id AND actor_membership.status='ACTIVE'
  LEFT JOIN one_to_ones meeting ON meeting.id=t.meeting_id
  ${introAssigneeJoins}`;

const actorScope = `WHERE o.activation_status='NEW_MEMBER' AND (
    actor.role='ADMIN' OR actor_membership.role='PRESIDENT' OR
      (${groupCoordinatorScope('actor', 'actor_membership')} AND t.assignee_id=actor.id)
  )`;

const query = taskSource + '\n' + actorScope;

const fields = `t.offer_id AS id,t.assignee_id,g.id AS group_id,g.name AS group_name,
  assignee.name AS assignee_name,${introAssigneeRole} AS assignee_role,
  member.name AS member_name,meeting.meeting_date AS scheduled_for,t.completed_at,t.training_contributor_id`;
const pendingFollowUps = `SELECT count(*)::int FROM membership_intro_followups f
  WHERE f.offer_id=t.offer_id AND f.completed_at IS NULL AND f.meeting_id IS NOT NULL`;

async function readTask(client, actorId, taskId, lock = false) {
  const result = await client.query(`SELECT ${fields},(${pendingFollowUps}) AS pending_followups,t.meeting_id,member.id AS member_id,member.email,
    EXISTS(SELECT 1 FROM membership_orientation_approvals a WHERE a.offer_id=t.offer_id) AS orientation_closed,
    member.phone,member.company,member.city,member.profession,to_jsonb(member)->'business_profile' AS business_profile
    ${query} AND t.offer_id=$2 ${lock ? 'FOR UPDATE OF t' : ''}`, [actorId, taskId]);
  if (!result.rowCount) throw groupError('INTRO_TASK_UNAVAILABLE', 'Birebir görevi bulunamadı.', 404);
  return result.rows[0];
}

async function groupTransaction(pool, work) {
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

function scheduleInput(req) {
  const { hostId, startAt, phoneConfirmed } = req.body ?? {};
  const timestamp = typeof startAt === 'string' ? Date.parse(startAt) : NaN;
  if (!isUuid(req.params.id) || !isUuid(hostId) || !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== startAt ||
    phoneConfirmed !== true) throw groupError('INTRO_SCHEDULE_INVALID', 'Katılımcıyı, tarihi ve telefon teyidini girin.', 400);
  return { hostId: hostId.toLowerCase(), startAt, timestamp };
}

async function createMeeting(client, task, { hostId, startAt }, first) {
  const conflict = await client.query(`SELECT 1 FROM one_to_ones WHERE meeting_date=$1
    AND status IN ('ACCEPTED','COMPLETED') AND (requester_id=ANY($2::uuid[]) OR partner_id=ANY($2::uuid[])) LIMIT 1`,
  [startAt, [task.member_id, hostId]]);
  if (conflict.rowCount) throw groupError('INTRO_TIME_CONFLICT', 'Katılımcılardan birinin aynı saatte kayıtlı birebiri var.');

  const notes = first ? 'Yeni üye ile ilk birebir · Telefonla teyit edildi' : 'Yeni üye takip birebiri · Telefonla teyit edildi';
  const title = first ? 'İlk birebiriniz planlandı' : 'Birebiriniz planlandı';
  const { rows: [meeting] } = await client.query(`INSERT INTO one_to_ones(requester_id,partner_id,meeting_date,notes,status)
    VALUES($1,$2,$3,$4,'ACCEPTED') RETURNING id`, [task.member_id, hostId, startAt, notes]);
  const calendarUrl = '/activities?' + new URLSearchParams({ meeting: meeting.id, at: startAt });
  await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
    SELECT id,'SYSTEM',$2,'Görüşme ayrıntılarını takviminizde görebilirsiniz.',$3
    FROM users WHERE id=ANY($1::uuid[])`, [[task.member_id, hostId], title, calendarUrl]);
  return meeting.id;
}

async function recordMeetingCompletion(client, task, meetingId) {
  await client.query('SELECT 1 FROM users WHERE id=$1 FOR NO KEY UPDATE', [task.member_id]);
  const { rows: [meeting] } = await client.query(`SELECT requester_id,partner_id,status,meeting_date<=now() AS already_started
    FROM one_to_ones WHERE id=$1 FOR UPDATE`, [meetingId]);
  if (!meeting || meeting.requester_id !== task.member_id || meeting.status !== 'ACCEPTED') {
    throw groupError('INTRO_MEETING_REQUIRED', 'Önce birebiri planlayın.');
  }
  if (!meeting.already_started) throw groupError('INTRO_MEETING_IN_FUTURE', 'Planlanan tarih ve saat henüz gelmedi.');
  await client.query("UPDATE one_to_ones SET status='COMPLETED',updated_at=now() WHERE id=$1", [meetingId]);
  return meeting.partner_id;
}

async function participants(client, task) {
  const users = (await client.query(`SELECT u.id,u.name
    FROM group_members gm JOIN users u ON u.id=gm.user_id AND u.account_status='ACTIVE'
    WHERE gm.group_id=$1 AND gm.status='ACTIVE' AND u.id<>$2
    ORDER BY (u.id IS NOT DISTINCT FROM $3) DESC,u.name,u.id`, [task.group_id, task.member_id, task.assignee_id])).rows;
  const coordinatorId = task.assignee_role === 'COORDINATOR' && users.some(user => user.id === task.assignee_id)
    ? task.assignee_id : null;
  return { coordinatorId, hosts: users };
}

export function installMembershipIntroTasks(app, { pool, authenticateToken }) {
  const route = run => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) {
      return res.status(404).json({ code: 'OFFER_CHECKOUT_DISABLED' });
    }
    try {
      res.json(await run(req));
    } catch (error) {
      sendGroupMutationError(res, error);
    }
  };

  app.get('/api/membership/intro-tasks', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) return res.json({ enabled: false, tasks: [], hasMemberCards: false });
    return route(async () => {
      const groupId = req.query.groupId ?? null;
      const after = req.query.after ?? null;
      const status = req.query.status ?? null;
      if (groupId && !isUuid(groupId)) throw groupError('INTRO_GROUP_INVALID', 'Grup kimliği geçersiz.', 400);
      if (status !== null && !taskStatuses.has(status)) {
        throw groupError('INTRO_TASK_STATUS_INVALID', 'Geçerli bir birebir görev durumu seçin.', 400);
      }
      const [afterId = null, cursorVersion = '', extraPart] = typeof after === 'string' ? after.split(':') : [];
      if (after !== null && (!isUuid(afterId) || !/^[a-f0-9]{32}$/.test(cursorVersion) || extraPart !== undefined)) {
        throw groupError('INTRO_TASK_CURSOR_INVALID', 'Görev listesini baştan açın.', 400);
      }
      const { rows } = await pool.query(`WITH scoped AS (
          SELECT ${fields},followups.pending_followups,followups.next_followup,t.created_at,
            CASE WHEN t.completed_at IS NOT NULL AND approval.offer_id IS NULL
              AND COALESCE(program.minimum_birebirs, fallback.minimum_birebirs) IS NOT NULL
            THEN GREATEST(0,
              COALESCE(program.minimum_birebirs, fallback.minimum_birebirs)
              - (SELECT count(*)::int FROM (${completedOrientationPartnersSql('member')}) partners))
            ELSE 0 END AS remaining_required_birebirs
          ${taskSource}
          LEFT JOIN LATERAL (
            SELECT count(*)::int AS pending_followups,min(followup_meeting.meeting_date) AS next_followup
            FROM membership_intro_followups f
            JOIN one_to_ones followup_meeting ON followup_meeting.id=f.meeting_id
            WHERE f.offer_id=t.offer_id AND f.completed_at IS NULL
          ) followups ON true
          LEFT JOIN membership_orientation_approvals approval ON approval.offer_id=t.offer_id
          LEFT JOIN membership_orientation_records orientation ON orientation.offer_id=t.offer_id
          LEFT JOIN membership_orientation_programs program ON program.id=orientation.program_id
          LEFT JOIN (SELECT minimum_birebirs ${latestOrientationProgramFromSql}) fallback ON orientation.program_id IS NULL
          ${actorScope} AND ($2::uuid IS NULL OR g.id=$2)
        ), classified AS (
          SELECT scoped.*,CASE
            WHEN (completed_at IS NULL AND scheduled_for<=now()) OR next_followup<=now() THEN 'TO_RECORD'
            WHEN (completed_at IS NULL AND scheduled_for IS NOT NULL) OR pending_followups>0 THEN 'SCHEDULED'
            WHEN completed_at IS NULL OR remaining_required_birebirs>0 THEN 'TO_PLAN'
            ELSE 'COMPLETED'
          END AS task_status
          FROM scoped
        ), ordered AS (
          SELECT classified.*, ROW_NUMBER() OVER (
            ORDER BY (completed_at IS NOT NULL AND pending_followups=0 AND remaining_required_birebirs=0),
              (scheduled_for IS NOT NULL), CASE WHEN completed_at IS NULL THEN created_at END,
              completed_at DESC,id
          ) AS position,
          md5(ROW(scheduled_for IS NOT NULL,created_at,completed_at,pending_followups,remaining_required_birebirs,$7::text)::text) AS cursor_version
          FROM classified
          WHERE ($7::text IS NULL OR task_status=$7)
        ), anchor AS (
          SELECT position FROM ordered WHERE id=$4::uuid AND cursor_version=$5
        ), page AS (
          SELECT * FROM ordered
          WHERE ($3::boolean OR task_status<>'COMPLETED')
            AND ($4::uuid IS NULL OR position>(SELECT position FROM anchor))
          ORDER BY position LIMIT $6
        )
        SELECT page.*,anchor_state.cursor_valid
        FROM (SELECT $4::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor) AS cursor_valid) anchor_state
        LEFT JOIN page ON true
        ORDER BY page.position`,
      [req.user.id, groupId, req.query.includeCompleted === 'true' || status === 'COMPLETED', afterId, cursorVersion, taskPageSize + 1, status]);
      if (!rows[0].cursor_valid) throw groupError('INTRO_TASK_CURSOR_INVALID', 'Görev listesini baştan açın.', 400);
      const page = rows.filter(row => row.id).slice(0, taskPageSize);
      const last = page.at(-1);
      const next = rows.length > taskPageSize ? last.id + ':' + last.cursor_version : null;
      const tasks = page.map(({ cursor_valid, cursor_version, position, next_followup, ...task }) => task);
      const hasMemberCards = tasks.length > 0 || (await pool.query(
        `SELECT 1 ${query} AND ($2::uuid IS NULL OR g.id=$2) LIMIT 1`, [req.user.id, groupId])).rowCount > 0;
      const canCoordinate = (await pool.query(`SELECT 1 FROM group_members gm
        JOIN users actor ON actor.id=gm.user_id AND actor.account_status='ACTIVE'
        JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
        WHERE gm.user_id=$1 AND gm.status='ACTIVE' AND ($2::uuid IS NULL OR gm.group_id=$2)
          AND ${groupCoordinatorScope('actor', 'gm')}
        LIMIT 1`, [req.user.id, groupId])).rowCount > 0;
      return { enabled: true, tasks, hasMemberCards, canCoordinate, next };
    })(req, res);
  });

  app.get('/api/membership/intro-tasks/:id', authenticateToken, route(async req => {
    if (!isUuid(req.params.id)) throw groupError('INTRO_TASK_UNAVAILABLE', 'Birebir görevi bulunamadı.', 404);
    const task = await readTask(pool, req.user.id, req.params.id);
    const [{ rows: meetings }, availableHosts] = await Promise.all([
      pool.query(`WITH recorded AS (
        SELECT meeting_id,scheduled_by,completed_at,completed_by,training_contributor_id
        FROM membership_intro_tasks WHERE offer_id=$1
        UNION ALL
        SELECT meeting_id,scheduled_by,completed_at,completed_by,NULL
        FROM membership_intro_followups WHERE offer_id=$1
      )
      SELECT meeting.id,host.name AS host_name,meeting.meeting_date AS scheduled_for,r.completed_at,
        planner.name AS scheduled_by_name,recorder.name AS completed_by_name,trainer.name AS training_contributor_name
      FROM recorded r JOIN one_to_ones meeting ON meeting.id=r.meeting_id
      LEFT JOIN users host ON host.id=meeting.partner_id
      LEFT JOIN users planner ON planner.id=r.scheduled_by
      LEFT JOIN users recorder ON recorder.id=r.completed_by
      LEFT JOIN users trainer ON trainer.id=r.training_contributor_id
      ORDER BY (r.completed_at IS NOT NULL),meeting.meeting_date,meeting.id`, [task.id]),
      participants(pool, task),
    ]);
    return {
      task,
      firstMeeting: meetings.find(meeting => meeting.id === task.meeting_id) ?? null,
      followUps: meetings.filter(meeting => meeting.id !== task.meeting_id),
      ...availableHosts,
    };
  }));

  app.post('/api/membership/intro-tasks/:id/schedule', authenticateToken, route(async req => {
    const { id } = req.params;
    const input = scheduleInput(req);
    const { hostId, startAt, timestamp } = input;
    return groupTransaction(pool, async client => {
      const task = await readTask(client, req.user.id, id, true);
      if (task.completed_at) throw groupError('INTRO_TASK_COMPLETE', 'Birebir görevi tamamlanmış.');
      if (task.meeting_id) {
        const meeting = (await client.query('SELECT partner_id,meeting_date FROM one_to_ones WHERE id=$1', [task.meeting_id])).rows[0];
        if (meeting?.partner_id !== hostId || +meeting.meeting_date !== timestamp) {
          throw groupError('INTRO_ALREADY_SCHEDULED', 'İlk birebir daha önce planlandı.');
        }
        return { meetingId: task.meeting_id, startAt };
      }
      if (timestamp <= Date.now()) throw groupError('INTRO_DATE_PAST', 'İleri bir tarih seçin.', 400);
      const { coordinatorId, hosts } = await participants(client, task);
      if (!hosts.some(host => host.id === hostId) || (coordinatorId && coordinatorId !== hostId)) {
        throw groupError('INTRO_HOST_UNAVAILABLE', 'Bu üye ilk birebirin katılımcısı olarak seçilemez.');
      }
      const meetingId = await createMeeting(client, task, input, true);
      await client.query('UPDATE membership_intro_tasks SET meeting_id=$2,scheduled_by=$3 WHERE offer_id=$1',
        [id, meetingId, req.user.id]);
      return { meetingId, startAt };
    });
  }));

  app.post('/api/membership/intro-tasks/:id/complete', authenticateToken, route(async req => {
    const { id } = req.params;
    const trainingDelivered = req.body?.trainingDelivered;
    if (!isUuid(id) || typeof trainingDelivered !== 'boolean') {
      throw groupError('INTRO_COMPLETION_INVALID', 'Geçerli görev ve eğitim katkısı bilgisi gerekli.', 400);
    }
    return groupTransaction(pool, async client => {
      const task = await readTask(client, req.user.id, id, true);
      if (task.completed_at) {
        if (trainingDelivered !== Boolean(task.training_contributor_id)) {
          throw groupError('INTRO_ALREADY_COMPLETED', 'Görüşme için daha önce gerçekleşme kaydı girilmiş.');
        }
        return { completedAt: task.completed_at, trainingContributorId: task.training_contributor_id };
      }
      const hostId = await recordMeetingCompletion(client, task, task.meeting_id);
      const completion = (await client.query(`UPDATE membership_intro_tasks
        SET completed_at=now(),completed_by=$2,training_contributor_id=$3 WHERE offer_id=$1
        RETURNING completed_at,training_contributor_id`,
      [id, req.user.id, trainingDelivered ? hostId : null])).rows[0];
      await calculateMemberScore(task.member_id, client);
      return { completedAt: completion.completed_at, trainingContributorId: completion.training_contributor_id };
    });
  }));

  app.post('/api/membership/intro-tasks/:id/follow-ups', authenticateToken, route(async req => {
    const { id } = req.params;
    const input = scheduleInput(req);
    const { hostId, startAt, timestamp } = input;
    return groupTransaction(pool, async client => {
      const task = await readTask(client, req.user.id, id, true);
      const { rows: [existing] } = await client.query(`SELECT meeting.id FROM membership_intro_followups f
        JOIN one_to_ones meeting ON meeting.id=f.meeting_id
        WHERE f.offer_id=$1 AND meeting.partner_id=$2 AND meeting.meeting_date=$3`, [id, hostId, startAt]);
      if (existing) return { meetingId: existing.id, startAt };
      if (task.orientation_closed) throw groupError('INTRO_ORIENTATION_CLOSED', 'Üyenin giriş adımları tamamlanmış.');
      if (!task.scheduled_for || timestamp <= +task.scheduled_for) {
        throw groupError('INTRO_FIRST_MEETING_REQUIRED', 'Takip görüşmesi için ilk birebirden sonraki bir zaman seçin.');
      }
      if (timestamp <= Date.now()) throw groupError('INTRO_DATE_PAST', 'İleri bir tarih seçin.', 400);
      const { hosts } = await participants(client, task);
      if (!hosts.some(host => host.id === hostId)) {
        throw groupError('INTRO_HOST_UNAVAILABLE', 'Görüşmeyi yapacak kişi bu grubun aktif bir üyesi olmalı.');
      }
      const meetingId = await createMeeting(client, task, input, false);
      await client.query(`INSERT INTO membership_intro_followups(offer_id,meeting_id,scheduled_by)
        VALUES($1,$2,$3)`, [id, meetingId, req.user.id]);
      return { meetingId, startAt };
    });
  }));

  app.post('/api/membership/intro-tasks/:id/follow-ups/:meetingId/complete', authenticateToken, route(async req => {
    const { id, meetingId } = req.params;
    if (!isUuid(id) || !isUuid(meetingId)) throw groupError('INTRO_MEETING_UNAVAILABLE', 'Takip görüşmesi bulunamadı.', 404);
    return groupTransaction(pool, async client => {
      const task = await readTask(client, req.user.id, id, true);
      const { rows: [followUp] } = await client.query(`SELECT id,completed_at FROM membership_intro_followups
        WHERE offer_id=$1 AND meeting_id=$2 FOR UPDATE`, [id, meetingId]);
      if (!followUp) throw groupError('INTRO_MEETING_UNAVAILABLE', 'Takip görüşmesi bulunamadı.', 404);
      if (followUp.completed_at) return { completedAt: followUp.completed_at };
      await recordMeetingCompletion(client, task, meetingId);
      const { rows: [completion] } = await client.query(`UPDATE membership_intro_followups
        SET completed_at=now(),completed_by=$2 WHERE id=$1 RETURNING completed_at`, [followUp.id, req.user.id]);
      await calculateMemberScore(task.member_id, client);
      return { completedAt: completion.completed_at };
    });
  }));
}
