import { membershipPilotEnabled } from './membership-pilot.js';
import { groupCoordinatorScope } from './membership-intro-assignment.js';
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// Secondary titles live on the account. Only attribute them when the active group is unambiguous.
export const groupResponsibilitySql = `CASE
  WHEN gm.status IS DISTINCT FROM 'ACTIVE' OR u.account_status IS DISTINCT FROM 'ACTIVE' THEN NULL
  WHEN gm.role='PRESIDENT' THEN 'PRESIDENT'
  WHEN (to_jsonb(u)->>'group_title') IN
    ('MEMBERSHIP_PRESIDENT','VISITOR_PRESIDENT','ONE_TO_ONE_COORD','EDUCATION_COORD','EVENT_COORDINATOR')
    AND NOT EXISTS (SELECT 1 FROM group_members other WHERE other.user_id=gm.user_id
      AND other.group_id<>gm.group_id AND other.status='ACTIVE')
  THEN to_jsonb(u)->>'group_title'
END`;

const pilotMemberAccessSql = `(gm.role='PRESIDENT' OR (${groupCoordinatorScope('actor', 'gm')}) OR EXISTS (
  SELECT 1 FROM membership_offers o WHERE o.user_id=actor.id AND o.group_id=g.id AND o.activation_status='NEW_MEMBER'
))`;

export function groupSettingsAccessSql() {
  return `EXISTS (
    SELECT 1 FROM users actor
    WHERE actor.id=$1 AND actor.account_status='ACTIVE' AND (actor.role='ADMIN' OR EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id=g.id AND gm.user_id=actor.id AND gm.status='ACTIVE'
      ${membershipPilotEnabled() ? `AND g.status='ACTIVE' AND ${pilotMemberAccessSql}` : ''}
    ))
  )`;
}

export function groupSettingsResponse(row) {
  const {settings_allowed, ...group} = row;
  if (!settings_allowed) {
    group.meeting_link = null;
    group.visitor_email_subject = null;
    group.visitor_email_template = null;
  }
  return group;
}

export async function hasPilotGroupAccess(pool, actorId, groupId = null) {
  const { rowCount } = await pool.query(`SELECT 1 FROM users actor WHERE actor.id=$1 AND actor.account_status='ACTIVE'
    AND (actor.role='ADMIN' OR EXISTS (
      SELECT 1 FROM group_members gm JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
      WHERE ($2::uuid IS NULL OR gm.group_id=$2) AND gm.user_id=actor.id AND gm.status='ACTIVE'
        AND ${pilotMemberAccessSql}
    ))`, [actorId, groupId]);
  return rowCount > 0;
}
export function installWebGroups(app, { pool, authenticateToken }) {
  app.get('/api/me/web-groups', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (Object.keys(req.query).length) return res.status(400).json({ error: 'Unexpected group query' });
    if (!uuid(req.user.id)) return res.status(401).json({ error: 'Invalid owner' });
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { rows: [owner] } = await client.query('SELECT id,role FROM users WHERE id=$1', [req.user.id]);
      if (!owner) { await client.query('ROLLBACK'); return res.status(401).json({ error: 'Owner missing' }); }
      const pilotAccess = membershipPilotEnabled() && owner.role !== 'ADMIN' ? `
        AND EXISTS (
          SELECT 1 FROM membership_offers o JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE'
          WHERE o.group_id=g.id AND o.user_id=$1 AND o.activation_status='NEW_MEMBER'
        )` : '';
      const groups = await client.query(`SELECT g.id,g.name,g.meeting_dates,(to_jsonb(g)->>'meeting_time') AS meeting_time,
        COALESCE((to_jsonb(g)->>'meeting_link') <> '',false) AS is_online
        FROM groups g WHERE g.status='ACTIVE' AND EXISTS (
          SELECT 1 FROM group_members gm WHERE gm.group_id=g.id AND gm.user_id=$1 AND gm.status='ACTIVE')
        ${pilotAccess}
        ORDER BY g.name,g.id LIMIT 101`, [req.user.id]);
      if (groups.rows.length > 100) { await client.query('ROLLBACK'); return res.status(503).json({ error: 'Too many groups' }); }
      const ids = groups.rows.map(g => g.id);
      const members = ids.length ? await client.query(`SELECT gm.group_id,u.id,u.name,u.profession,
        ${groupResponsibilitySql} AS responsibility
        FROM group_members gm JOIN users u ON u.id=gm.user_id
        WHERE gm.group_id=ANY($1::uuid[]) AND gm.status='ACTIVE' ORDER BY u.name,u.id,gm.group_id LIMIT 5001`, [ids]) : { rows: [] };
      if (members.rows.length > 5000) { await client.query('ROLLBACK'); return res.status(503).json({ error: 'Too many members' }); }
      const result = groups.rows.map(g => {
        const dates = g.meeting_dates ?? [];
        if (!Array.isArray(dates) || dates.some(d => typeof d !== 'string' || !Number.isFinite(Date.parse(d)))) throw new Error('Invalid stored meeting dates');
        return { ...g, meeting_dates: dates, members: members.rows.filter(m => m.group_id === g.id).map(({ group_id, ...m }) => m) };
      });
      await client.query('COMMIT'); res.json({ ownerId: req.user.id, groups: result });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Web groups read failed:', error.message); res.status(500).json({ error: 'Groups unavailable' });
    } finally { client?.release(); }
  });
}
